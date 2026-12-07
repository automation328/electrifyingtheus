import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleOutreach, resendDeps, supabaseStore, type OutreachDeps, type OutreachStore, type ContactRow } from "./_outreach-admin";
import type { ContactInput, ListingFacts, OutreachTemplate } from "./_outreach-types";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const NOW = new Date("2026-12-03T15:00:00Z");
const facts: ListingFacts = { kind: "state", stateName: "Ohio", programs: [], count: 3 };

function memoryStore(rows: ContactRow[], opts: { suppressed?: string[]; sentToday?: number; address?: string; templates?: OutreachTemplate[] } = {}) {
  const suppressed = new Set(opts.suppressed ?? []);
  const sends: unknown[] = [];
  const store: OutreachStore = {
    list: async () => rows,
    counts: async () => ({}),
    byIds: async (ids) => rows.filter((r) => ids.includes(r.id)),
    existingEmails: async (emails) => new Set(rows.map((r) => r.email.toLowerCase()).filter((e) => emails.includes(e))),
    byEmails: async (emails) => rows.filter((r) => emails.includes(r.email.toLowerCase())),
    suppressed: async () => new Set(suppressed),
    isSuppressed: async (e) => suppressed.has(e),
    insertContacts: async (rs: ContactInput[]) => rs.length,
    insertContact: async (r) => ({ ...(r as ContactRow), id: "new" }),
    updateContact: async (id, patch) => { const r = rows.find((x) => x.id === id); return r ? Object.assign(r, patch) : null; },
    approve: async (ids) => rows.filter((r) => ids.includes(r.id) && (r.status === "new" || r.status === "rejected")).map((r) => (r.status = "approved")).length,
    suppress: async (e) => { suppressed.add(e); },
    sentSince: async () => opts.sentToday ?? 0,
    logSend: async (r) => { sends.push(r); },
    advance: async (id, step, at) => { const r = rows.find((x) => x.id === id); if (r) Object.assign(r, { step, status: "emailed", last_sent_at: at.toISOString() }); },
    settings: async () => ({ dailyCap: 30, mailingAddress: opts.address ?? "1 Main St, Atlanta, GA", senderName: "ETU", replyTo: "r@x.org", templates: opts.templates ?? [] }),
    clicks: async () => ({}),
    setClicked: async () => {},
    recentSends: async () => [],
    markSend: async () => {},
  };
  return { store, sends };
}

let n = 0;
const row = (over: Partial<ContactRow> = {}): ContactRow => ({
  id: `c${++n}`, name: "", role: "", org: "Org", org_kind: "utility", email: `c${n}@x.org`, state: "OH",
  utility_key: null, status: "approved", step: 0, last_sent_at: null, unsub_token: "f".repeat(36),
  source: "page", source_url: "https://x", clicked_at: null, notes: "",
  ...over,
});

function deps(store: OutreachStore, over: Partial<OutreachDeps> = {}): OutreachDeps {
  return {
    store,
    from: "ETU <go@x.org>",
    resendSend: vi.fn(async () => ({ id: "rs" })),
    resendGet: vi.fn(async () => ({ last_event: "delivered" })),
    fetchPage: vi.fn(async () => ""),
    fetchJson: vi.fn(async () => ({})),
    nrelKey: "k",
    sleep: async () => {},
    now: () => NOW,
    ...over,
  };
}
const factsFor = (rs: ContactRow[]) => Object.fromEntries(rs.map((r) => [r.id, facts]));

describe("op outreach", () => {
  beforeEach(() => { n = 0; });

  it("is closed to viewers and authors", async () => {
    const { store } = memoryStore([]);
    for (const role of ["viewer", "author"]) {
      expect((await handleOutreach({ action: "list" }, role, "a@x.org", deps(store))).status).toBe(403);
    }
  });

  it("refuses to send without the outreach from-address", async () => {
    const rs = [row()];
    const { store } = memoryStore(rs);
    const d = deps(store, { from: "" });
    const r = await handleOutreach({ action: "send", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", d);
    expect(r).toMatchObject({ status: 500, body: { error: "not_configured" } });
    expect(d.resendSend).not.toHaveBeenCalled();
  });

  it("refuses to send without a mailing address", async () => {
    const rs = [row()];
    const { store } = memoryStore(rs, { address: "" });
    const r = await handleOutreach({ action: "send", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", deps(store));
    expect(r).toMatchObject({ status: 400, body: { error: "no_mailing_address" } });
  });

  it("never emails a suppressed contact, even when approved", async () => {
    const rs = [row({ email: "Gone@x.org" }), row()];
    const { store } = memoryStore(rs, { suppressed: ["gone@x.org"] });
    const d = deps(store);
    const r = await handleOutreach({ action: "send", ids: rs.map((x) => x.id), step: 1, facts: factsFor(rs) }, "editor", "e@x.org", d);
    expect(r.status).toBe(200);
    expect(vi.mocked(d.resendSend).mock.calls.map(([e]) => e.to)).toEqual([rs[1].email]);
    expect(r.body).toMatchObject({ sent: 1, excluded: [{ id: rs[0].id, reason: "suppressed" }] });
  });

  it("respects the daily cap already used today", async () => {
    const rs = [row(), row(), row()];
    const { store } = memoryStore(rs, { sentToday: 29 });
    const d = deps(store);
    const r = await handleOutreach({ action: "send", ids: rs.map((x) => x.id), step: 1, facts: factsFor(rs) }, "editor", "e@x.org", d);
    expect(d.resendSend).toHaveBeenCalledTimes(1);
    expect((r.body as { excluded: { reason: string }[] }).excluded.filter((e) => e.reason === "cap")).toHaveLength(2);
  });

  it("previews without sending", async () => {
    const rs = [row()];
    const { store } = memoryStore(rs);
    const d = deps(store);
    const r = await handleOutreach({ action: "preview", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", d);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ send: [rs[0].id], remainingToday: 30 });
    expect((r.body as { sample: { html: string } }).sample.html).toContain("1 Main St");
    expect(d.resendSend).not.toHaveBeenCalled();
  });

  describe("templates", () => {
    const news: OutreachTemplate = { id: "news", name: "News", kind: "first", subject: "News for {org}", body: "{greeting}\n\nNew map.", cta: "listing", ctaLabel: "" };
    const run = (body: Record<string, unknown>, templates: OutreachTemplate[] = [news]) => {
      const rs = [row()];
      const { store } = memoryStore(rs, { templates });
      const d = deps(store);
      return handleOutreach({ ids: [rs[0].id], step: 1, facts: factsFor(rs), ...body }, "editor", "e@x.org", d).then((r) => ({ r, d }));
    };

    it("lists built-ins and stored templates", async () => {
      const { store } = memoryStore([], { templates: [news] });
      const r = await handleOutreach({ action: "list" }, "editor", "e@x.org", deps(store));
      expect((r.body as { templates: { id: string }[] }).templates.map((t) => t.id)).toEqual(["verify", "follow-up", "last-note", "listing-news", "news"]);
    });

    it("previews and sends the chosen template", async () => {
      const { r } = await run({ action: "preview", templateId: "news" });
      expect((r.body as { sample: { subject: string } }).sample.subject).toBe("News for Org");
      const { d } = await run({ action: "send", templateId: "news" });
      expect(d.resendSend).toHaveBeenCalledWith(expect.objectContaining({ subject: "News for Org" }));
    });

    it("applies a one-off edit without saving it", async () => {
      const { d, r } = await run({ action: "send", templateId: "news", override: { subject: "Just this once, {org}", body: "Hi." } });
      expect(r.status).toBe(200);
      expect(d.resendSend).toHaveBeenCalledWith(expect.objectContaining({ subject: "Just this once, Org" }));
    });

    it("refuses a broken edit, an unknown template, or the wrong kind for the step — and sends nothing", async () => {
      for (const [body, error] of [
        [{ templateId: "news", override: { subject: "{frist_name}", body: "x" } }, "template_invalid"],
        [{ templateId: "nope" }, "unknown_template"],
        [{ templateId: "follow-up" }, "template_kind"],
      ] as const) {
        const { r, d } = await run({ action: "send", ...body });
        expect(r).toMatchObject({ status: 400, body: { error } });
        expect(d.resendSend).not.toHaveBeenCalled();
      }
    });
  });

  describe("find contacts", () => {
    it("searches and marks results that are already contacts or unsubscribed", async () => {
      const { store } = memoryStore([row({ email: "known@x.org" })], { suppressed: ["gone@x.org"] });
      const d = deps(store, {
        fetchJson: vi.fn(async () => ({ elements: [
          { type: "node", id: 1, tags: { shop: "car", name: "A", email: "Known@x.org" } },
          { type: "node", id: 2, tags: { shop: "car", name: "B", email: "gone@x.org" } },
          { type: "node", id: 3, tags: { shop: "car", name: "C", email: "new@x.org" } },
        ] })),
      });
      vi.mocked(d.fetchJson).mockResolvedValueOnce([{ lat: "1.5", lon: "3.5", boundingbox: ["1", "2", "3", "4"] }]);
      const r = await handleOutreach({ action: "search", state: "ks", city: "Wichita", sources: ["dealers", "bogus"] }, "editor", "e@x.org", d);
      expect(r.status).toBe(200);
      const res = (r.body as { results: { org: string; status: string | null }[] }).results;
      expect(res.map((x) => [x.org, x.status])).toEqual([["A", "contact"], ["B", "suppressed"], ["C", null]]);
    });

    it("rejects a search without a valid state or source", async () => {
      const { store } = memoryStore([]);
      expect((await handleOutreach({ action: "search", state: "Kansas", sources: ["dealers"] }, "editor", "e", deps(store))).status).toBe(400);
      expect((await handleOutreach({ action: "search", state: "KS", sources: [] }, "editor", "e", deps(store))).status).toBe(400);
    });

    it("finds an inbox on the page, then on its contact page", async () => {
      const { store } = memoryStore([]);
      const fetchPage = vi.fn(async (u: string) => (u.endsWith("/contact") ? `<a href="mailto:ev@u.com">ev</a>` : `<a href="/contact">Contact</a>`));
      const r = await handleOutreach({ action: "find-inbox", url: "https://u.com/" }, "editor", "e", deps(store, { fetchPage }));
      expect(r.body).toEqual({ emails: ["ev@u.com"], checked: ["https://u.com/", "https://u.com/contact"], foundOn: "https://u.com/contact" });
    });

    it("imports chosen rows with the usual dedupe and suppression rules", async () => {
      const { store } = memoryStore([row({ email: "known@x.org" })], { suppressed: ["gone@x.org"] });
      const insert = vi.spyOn(store, "insertContacts");
      const base = { org: "Org", org_kind: "dealer", state: "KS", source: "dealers", source_url: "https://www.openstreetmap.org/node/1" };
      const r = await handleOutreach({ action: "import-rows", rows: [
        { ...base, email: "new@x.org" }, { ...base, email: "KNOWN@x.org" }, { ...base, email: "gone@x.org" }, { ...base, email: "not-an-email" },
      ] }, "editor", "e", deps(store));
      expect(r.body).toEqual({ imported: 1, skipped: 2, invalid: 1, ghl: null });
      expect(insert.mock.calls[0][0]).toEqual([expect.objectContaining({ email: "new@x.org", source: "search:dealers" })]);
    });

    it("pushes only the newly saved contacts to GHL, and a GHL outage never fails the import", async () => {
      const { store } = memoryStore([row({ email: "known@x.org" })]);
      const base = { org: "Org", org_kind: "dealer", state: "KS", source: "dealers" };
      const rows = [{ ...base, email: "new@x.org" }, { ...base, email: "known@x.org" }];
      const ghlPush = vi.fn(async (rs: ContactInput[]) => ({ synced: rs.length, failed: 0 }));
      const r = await handleOutreach({ action: "import-rows", rows }, "editor", "e", deps(store, { ghlPush }));
      expect(ghlPush.mock.calls[0][0].map((c) => c.email)).toEqual(["new@x.org"]);
      expect(r.body).toMatchObject({ imported: 1, ghl: { synced: 1, failed: 0 } });
      expect(r.activity?.summary).toContain("GHL 1 synced");

      const { store: s2 } = memoryStore([]);
      const down = vi.fn(async () => { throw new Error("GHL down"); });
      const r2 = await handleOutreach({ action: "add", row: { ...base, email: "a@x.org" } }, "editor", "e", deps(s2, { ghlPush: down }));
      expect(r2.status).toBe(200);
      expect(r2.body).toMatchObject({ ghl: { synced: 0, failed: 1 } });
    });
  });

  it("pushes contacts to GHL again after approve, send, edit and mark-replied, so their tags catch up", async () => {
    const rs = [row({ status: "new", email: "a@x.org" })];
    const { store } = memoryStore(rs);
    const ghlPush = vi.fn(async (r: ContactInput[]) => ({ synced: r.length, failed: 0 }));
    const pushed = () => ghlPush.mock.calls.at(-1)![0] as (ContactInput & { status?: string; step?: number })[];
    await handleOutreach({ action: "approve", ids: [rs[0].id] }, "editor", "e@x.org", deps(store, { ghlPush }));
    expect(pushed()[0]).toMatchObject({ email: "a@x.org", status: "approved" });
    await handleOutreach({ action: "send", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", deps(store, { ghlPush }));
    expect(pushed()[0]).toMatchObject({ status: "emailed", step: 1 });
    await handleOutreach({ action: "update", id: rs[0].id, patch: { state: "TN" } }, "editor", "e@x.org", deps(store, { ghlPush }));
    expect(pushed()[0]).toMatchObject({ state: "TN" });
    await handleOutreach({ action: "mark-replied", text: "From: a@x.org" }, "editor", "e@x.org", deps(store, { ghlPush }));
    expect(pushed()[0]).toMatchObject({ status: "replied" });
    expect(ghlPush).toHaveBeenCalledTimes(4);
  });

  it("won't set unsubscribed or bounced through update", async () => {
    const rs = [row()];
    const { store } = memoryStore(rs);
    for (const status of ["unsubscribed", "bounced"]) {
      const r = await handleOutreach({ action: "update", id: rs[0].id, patch: { status } }, "editor", "e@x.org", deps(store));
      expect(r.status).toBe(400);
    }
    const ok = await handleOutreach({ action: "update", id: rs[0].id, patch: { status: "rejected" } }, "editor", "e@x.org", deps(store));
    expect(ok.status).toBe(200);
  });

  it("approves the selected new and rejected contacts, and leaves emailed ones alone", async () => {
    const rs = [row({ status: "new" }), row({ status: "rejected" }), row({ status: "emailed", step: 1 })];
    const { store } = memoryStore(rs);
    const r = await handleOutreach({ action: "approve", ids: rs.map((x) => x.id) }, "editor", "e@x.org", deps(store));
    expect(r).toMatchObject({ status: 200, body: { approved: 2 } });
    expect(rs.map((x) => x.status)).toEqual(["approved", "approved", "emailed"]);
    expect((await handleOutreach({ action: "approve", ids: [] }, "editor", "e@x.org", deps(store))).status).toBe(400);
  });

  it("imports a pasted page, skipping suppressed addresses", async () => {
    const { store } = memoryStore([], { suppressed: ["evteam@u.com"] });
    const d = deps(store, {
      fetchPage: vi.fn(async () => `<a href="mailto:evteam@u.com">EV team</a> <a href="mailto:evrates@u.com">EV rates</a>`),
    });
    const r = await handleOutreach({ action: "import", source: "page", url: "https://u.com/ev", org: "U Co", state: "OH" }, "editor", "e@x.org", d);
    expect(r).toMatchObject({ status: 200, body: { imported: 1, skipped: 1 } });
  });

  it("suppresses bounced and complained sends on a delivery check", async () => {
    const rs = [row({ status: "emailed", step: 1 })];
    const { store } = memoryStore(rs);
    store.recentSends = async () => [{ id: "s1", contact_id: rs[0].id, resend_id: "rs1", email: rs[0].email }];
    const suppress = vi.spyOn(store, "suppress");
    const d = deps(store, { resendGet: vi.fn(async () => ({ last_event: "bounced" })) });
    const r = await handleOutreach({ action: "check" }, "editor", "e@x.org", d);
    expect(r.body).toMatchObject({ checked: 1, bounced: 1, complained: 0 });
    expect(suppress).toHaveBeenCalledWith(rs[0].email, "bounced");
    expect(rs[0].status).toBe("bounced");
  });

  it("paces delivery checks and counts lookups that failed instead of calling them clean", async () => {
    const rs = [row({ status: "emailed", step: 1 }), row({ status: "emailed", step: 1 })];
    const { store } = memoryStore(rs);
    store.recentSends = async () => rs.map((c, i) => ({ id: `s${i}`, contact_id: c.id, resend_id: `rs${i}`, email: c.email }));
    const sleep = vi.fn(async () => {});
    const d = deps(store, { sleep, resendGet: vi.fn(async (id: string) => (id === "rs0" ? {} : { last_event: "delivered" })) });
    const r = await handleOutreach({ action: "check" }, "editor", "e@x.org", d);
    expect(r.body).toMatchObject({ checked: 2, bounced: 0, complained: 0, unknown: 1 });
    expect(sleep).toHaveBeenCalledWith(600);
  });
});

describe("news in a batch", () => {
  it("previews and sends with the picked articles, the same for everyone", async () => {
    const rs = [row(), row()];
    const custom = { id: "news-tpl", name: "News", kind: "first" as const, subject: "Hi", format: "text" as const, body: "{greeting}\n\n{news}", cta: "none" as const, ctaLabel: "" };
    const { store } = memoryStore(rs, { templates: [custom] });
    const resendSend = vi.fn(async (_e: unknown) => ({ id: "rs" }));
    const news = [{ slug: "ohio-rebate", title: "Ohio rebate", summary: "" }, { slug: "x/../y", title: "Bad" }];
    const ids = rs.map((r) => r.id);
    const p = await handleOutreach({ action: "preview", ids, step: 1, facts: factsFor(rs), templateId: "news-tpl", news }, "editor", "e@x.org", deps(store));
    expect((p.body as { sample: { text: string } }).sample.text).toContain("• Ohio rebate");
    await handleOutreach({ action: "send", ids, step: 1, facts: factsFor(rs), templateId: "news-tpl", news }, "editor", "e@x.org", deps(store, { resendSend }));
    expect(resendSend).toHaveBeenCalledTimes(2);
    for (const [e] of resendSend.mock.calls) {
      expect((e as { text: string }).text).toContain("https://electrifyingtheus.com/news/ohio-rebate?");
      expect((e as { text: string }).text).not.toContain("Bad");
    }
  });
});

describe("test-send", () => {
  const template = { name: "Spring", kind: "first", subject: "Hi {org}", body: "{greeting}\n\nNews.", cta: "correction", ctaLabel: "" };
  const contact = { name: "Ann Lee", org: "Evergy", org_kind: "utility", state: "OH" };

  it("sends the previewed email to the typed addresses, marked [Test], with no real contact's links", async () => {
    const { store, sends } = memoryStore([]);
    const resendSend = vi.fn(async (_e: unknown) => ({ id: "rs" }));
    const r = await handleOutreach({ action: "test-send", template, contact, facts, to: "me@x.org, boss@x.org" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect(r.body).toEqual({ sent: 2, failed: [] });
    expect(resendSend.mock.calls.map((c) => (c[0] as { to: string }).to)).toEqual(["me@x.org", "boss@x.org"]);
    const e = resendSend.mock.calls[0][0] as { subject: string; html: string };
    expect(e.subject).toBe("[Test] Hi Evergy");
    expect(e.html).toContain("Hi Ann,");
    expect(e.html).toContain(`t=${"0".repeat(36)}`); // made-up unsubscribe token
    expect(e.html).toContain("utm_content=test");
    expect(sends).toEqual([]); // not logged as an outreach send, so it never counts toward the daily limit
    expect(r.activity?.summary).toMatch(/test email "Spring" sent 2\/2/);
  });

  it("sends to the signed-in editor when no address is typed, and refuses bad addresses", async () => {
    const { store } = memoryStore([]);
    const resendSend = vi.fn(async (_e: unknown) => ({ id: "rs" }));
    await handleOutreach({ action: "test-send", template, contact, facts, to: "" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect((resendSend.mock.calls[0][0] as { to: string }).to).toBe("ed@x.org");
    const bad = await handleOutreach({ action: "test-send", template, contact, facts, to: "nope" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect(bad.status).toBe(400);
    const tooMany = await handleOutreach({ action: "test-send", template, contact, facts, to: "a@x.org,b@x.org,c@x.org,d@x.org,e@x.org,f@x.org" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect(tooMany.status).toBe(400);
    const broken = await handleOutreach({ action: "test-send", template: { ...template, subject: "{oops}" }, contact, facts, to: "" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect(broken.body).toMatchObject({ error: "template_invalid" });
  });

  it("works before the mailing address is set, like the preview", async () => {
    const { store } = memoryStore([], { address: "" });
    const resendSend = vi.fn(async (_e: unknown) => ({ id: "rs" }));
    const r = await handleOutreach({ action: "test-send", template, contact, facts, to: "" }, "editor", "ed@x.org", deps(store, { resendSend }));
    expect(r.status).toBe(200);
    expect((resendSend.mock.calls[0][0] as { html: string }).html).toContain("[Your mailing address]");
  });
});

describe("resendDeps", () => {
  it("sends the idempotency key as a header, not inside the email", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "rs1" }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    await resendDeps("k").resendSend({ subject: "s", html: "h", text: "t", headers: {}, to: "a@x.org", from: "f@x.org", replyTo: "", idempotencyKey: "outreach-1-1" });
    const init = (f.mock.calls[0] as unknown[])[1] as RequestInit;
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("outreach-1-1");
    expect(JSON.parse(String(init.body))).not.toHaveProperty("idempotencyKey");
    vi.unstubAllGlobals();
  });
});

describe("supabaseStore suppression lookup", () => {
  it("fails closed: a database error counts as suppressed, so nobody is emailed blind", async () => {
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq"]) chain[k] = () => chain;
    chain.maybeSingle = async () => ({ data: null, error: { message: "boom" } });
    const store = supabaseStore({ from: () => chain } as never);
    expect(await store.isSuppressed("a@example.org")).toBe(true);
  });
});

describe("find-inbox source", () => {
  it("returns the page the address was found on, so the contact stays traceable", async () => {
    const pages: Record<string, string> = {
      "https://util.example/": '<a href="/contact-us">Contact</a>',
      "https://util.example/contact-us": '<a href="mailto:ev@util.example">EV team</a>',
    };
    const { store } = memoryStore([]);
    const r = await handleOutreach({ action: "find-inbox", url: "https://util.example/" }, "editor", "e@x.org",
      { ...deps(store), fetchPage: async (u: string) => pages[u] ?? "" });
    expect(r.body).toMatchObject({ emails: ["ev@util.example"], foundOn: "https://util.example/contact-us" });
  });
});

describe("filters", () => {
  it("lists contacts in one state", async () => {
    const seen: unknown[] = [];
    const { store } = memoryStore([]);
    store.list = async (f) => { seen.push(f); return []; };
    await handleOutreach({ action: "list", state: "oh" }, "editor", "e@x.org", deps(store));
    expect(seen[0]).toMatchObject({ state: "OH" });
  });

  it("imports Clean Cities coordinators for one state only", async () => {
    const html = readFileSync(resolve(__dirname, "__fixtures__/outreach/clean-cities-contacts.html"), "utf8");
    const { store } = memoryStore([]);
    let inserted: { state: string | null }[] = [];
    store.insertContacts = async (rows) => { inserted = rows as never; return rows.length; };
    const r = await handleOutreach({ action: "import", source: "clean-cities", state: "CA" }, "editor", "e@x.org",
      deps(store, { fetchPage: vi.fn(async () => html) }));
    expect(r.status).toBe(200);
    expect(inserted.length).toBeGreaterThan(0);
    expect(inserted.every((x) => x.state === "CA")).toBe(true);
  });
});

describe("more review fixes", () => {
  it("counts bounced and complained sends toward the daily cap", async () => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ count: 7, error: null }) };
    for (const k of ["select", "eq", "in", "gte"]) chain[k] = (...a: unknown[]) => { calls.push([k, ...a]); return chain; };
    const store = supabaseStore({ from: () => chain } as never);
    expect(await store.sentSince(NOW)).toBe(7);
    expect(calls).toContainEqual(["in", "result", ["sent", "bounced", "complained"]]);
  });

  it("recognises a utility the site lists when importing it", async () => {
    const { store } = memoryStore([]);
    let inserted: Record<string, unknown>[] = [];
    store.insertContacts = async (rows) => { inserted = rows as never; return rows.length; };
    await handleOutreach({ action: "import-rows", rows: [
      { org: "Pacific Gas & Electric Co", org_kind: "utility", email: "ev@pge.example", state: "CA", source: "utilities", source_url: "https://pge.example/ev" },
      { org: "Evergy", org_kind: "utility", email: "ev@evergy.example", state: "KS", source: "utilities", source_url: "https://evergy.example/ev" },
    ] }, "editor", "e@x.org", deps(store));
    expect(inserted.map((r) => r.utility_key)).toEqual(["pge", null]);
  });

  it("won't send without a reply-to address, and the preview says why", async () => {
    const { store } = memoryStore([row({ status: "approved" })]);
    store.settings = async () => ({ dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "", templates: [] });
    const rs = await store.list({});
    const p = await handleOutreach({ action: "preview", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", deps(store));
    expect(p.body).toMatchObject({ warning: "no_reply_to" });
    const s = await handleOutreach({ action: "send", ids: [rs[0].id], step: 1, facts: factsFor(rs) }, "editor", "e@x.org", deps(store));
    expect(s.status).toBe(400);
  });
});

describe("utilityKeyFor", () => {
  it("doesn't take South Carolina's SCE&G for Southern California Edison", async () => {
    const { utilityKeyFor } = await import("./_outreach-admin");
    expect(utilityKeyFor("SCE&G", null)).toBeNull();
    expect(utilityKeyFor("SCE", null)).toBe("sce");
    expect(utilityKeyFor("Scenic Electric", null)).toBeNull();
  });
});

describe("contact details: optional source, phone, full editing", () => {
  const add = (store: OutreachStore, r: Record<string, unknown>) =>
    handleOutreach({ action: "add", row: { org: "Evergy", org_kind: "utility", email: "ev@evergy.example", state: "KS", ...r } }, "editor", "e@x.org", deps(store));

  it("adds a contact without a source URL, and with a phone number", async () => {
    const { store } = memoryStore([]);
    const r = await add(store, { phone: "+1 (316) 555-0101 ext. 12" });
    expect(r.status).toBe(200);
    expect((r.body as { row: ContactRow }).row).toMatchObject({ source_url: null, phone: "+1 (316) 555-0101 ext. 12" });
  });

  it("still refuses a source that isn't a web address, and a phone that isn't one", async () => {
    const { store } = memoryStore([]);
    expect((await add(store, { source_url: "javascript:alert(1)" })).body).toMatchObject({ error: "invalid_source_url" });
    expect((await add(store, { phone: "call me maybe" })).body).toMatchObject({ error: "invalid_phone" });
  });

  it("edits every contact detail", async () => {
    const { store } = memoryStore([row({ id: "a" })]);
    const r = await handleOutreach({ action: "update", id: "a", patch: {
      name: "Ann Lee", role: "EV lead", org: "Evergy", org_kind: "utility", email: " Ann@Evergy.Example ",
      phone: "316-555-0101", source_url: "",
    } }, "editor", "e@x.org", deps(store));
    expect(r.status).toBe(200);
    expect((r.body as { row: ContactRow }).row).toMatchObject({
      name: "Ann Lee", role: "EV lead", org: "Evergy", org_kind: "utility", email: "ann@evergy.example", phone: "316-555-0101", source_url: null,
    });
  });

  it("refuses an edit that would break the contact", async () => {
    const { store } = memoryStore([row({ id: "a", email: "a@x.org" }), row({ id: "b", email: "b@x.org" })], { suppressed: ["gone@x.org"] });
    const up = (patch: Record<string, unknown>) => handleOutreach({ action: "update", id: "a", patch }, "editor", "e@x.org", deps(store));
    expect((await up({ email: "not-an-email" })).body).toMatchObject({ error: "invalid_email" });
    expect((await up({ email: "B@x.org" })).body).toMatchObject({ error: "duplicate" });
    expect((await up({ email: "gone@x.org" })).body).toMatchObject({ error: "suppressed" });
    expect((await up({ org: "  " })).body).toMatchObject({ error: "missing_org" });
    expect((await up({ org_kind: "bank" })).body).toMatchObject({ error: "invalid_org_kind" });
    expect((await up({ source_url: "ftp://x" })).body).toMatchObject({ error: "invalid_source_url" });
    expect((await up({ phone: "abc" })).body).toMatchObject({ error: "invalid_phone" });
    // Keeping its own email is fine.
    expect((await up({ email: "a@x.org", name: "A" })).status).toBe(200);
  });

  it("reads and imports phone numbers", async () => {
    const { store } = memoryStore([]);
    let inserted: Record<string, unknown>[] = [];
    store.insertContacts = async (rows) => { inserted = rows as never; return rows.length; };
    await handleOutreach({ action: "import-rows", rows: [
      { org: "Joe's Ford", org_kind: "dealer", email: "sales@joes.example", state: "KS", source: "dealers", source_url: "https://www.openstreetmap.org/node/1", phone: "+1 316 555 0101" },
    ] }, "editor", "e@x.org", deps(store));
    expect(inserted[0]).toMatchObject({ phone: "+1 316 555 0101" });
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: [], error: null }) };
    for (const k of ["select", "order", "limit", "eq", "or", "in"]) chain[k] = (...a: unknown[]) => { calls.push([k, ...a]); return chain; };
    await supabaseStore({ from: () => chain } as never).list({});
    expect(String(calls.find((c) => c[0] === "select")![1])).toContain("phone");
  });
});

describe("contact editing review fixes", () => {
  it("imports a found contact even when its scraped phone isn't a clean number", async () => {
    const { store } = memoryStore([]);
    let inserted: Record<string, unknown>[] = [];
    store.insertContacts = async (rows) => { inserted = rows as never; return rows.length; };
    const r = await handleOutreach({ action: "import-rows", rows: [
      { org: "EVgo", org_kind: "dealer", email: "hi@evgo.example", state: "KS", source: "chargers", source_url: "https://afdc.energy.gov/x", phone: "888-4-EVGO" },
    ] }, "editor", "e@x.org", deps(store));
    expect(r.body).toMatchObject({ imported: 1, invalid: 0 });
    expect(inserted[0]).toMatchObject({ email: "hi@evgo.example", phone: null });
  });

  it("starts the sequence again when an emailed contact gets a new address", async () => {
    const { store } = memoryStore([row({ id: "a", email: "a@x.org", status: "emailed", step: 1 })]);
    const r = await handleOutreach({ action: "update", id: "a", patch: { email: "new@x.org" } }, "editor", "e@x.org", deps(store));
    expect((r.body as { row: ContactRow }).row).toMatchObject({ email: "new@x.org", step: 0, status: "approved" });
  });

  it("leaves the sequence alone when the email doesn't change", async () => {
    const { store } = memoryStore([row({ id: "a", email: "a@x.org", status: "emailed", step: 1 })]);
    const r = await handleOutreach({ action: "update", id: "a", patch: { email: "A@x.org", name: "A" } }, "editor", "e@x.org", deps(store));
    expect((r.body as { row: ContactRow }).row).toMatchObject({ step: 1, status: "emailed" });
  });

  it("answers a missing id with 400, not a database error", async () => {
    const { store } = memoryStore([]);
    store.byIds = async () => { throw new Error("invalid input syntax for type uuid"); };
    const r = await handleOutreach({ action: "update", id: "", patch: { email: "x@x.org" } }, "editor", "e@x.org", deps(store));
    expect(r.status).toBe(400);
  });
});

describe("list: last-sent and clicked filters, column sorting", () => {
  const listWith = async (b: Record<string, unknown>, rows: ContactRow[] = []) => {
    const seen: Record<string, unknown>[] = [];
    const { store } = memoryStore(rows);
    store.list = async (f) => { seen.push(f as never); return rows; };
    const r = await handleOutreach({ action: "list", ...b }, "editor", "e@x.org", deps(store));
    return { seen: seen[0], rows: (r.body as { rows: ContactRow[] }).rows };
  };

  it("turns the last-sent choice into dates (NOW = 2026-12-03T15:00Z)", async () => {
    expect((await listWith({ sent: "never" })).seen).toMatchObject({ neverSent: true });
    expect((await listWith({ sent: "7d" })).seen).toMatchObject({ sentAfter: "2026-11-26T15:00:00.000Z" });
    expect((await listWith({ sent: "30d" })).seen).toMatchObject({ sentAfter: "2026-11-03T15:00:00.000Z" });
    expect((await listWith({ sent: "older" })).seen).toMatchObject({ sentBefore: "2026-11-03T15:00:00.000Z" });
    const junk = (await listWith({ sent: "yesterday", clicked: "maybe", sort: "email", dir: "sideways" })).seen;
    expect(junk).not.toHaveProperty("sentAfter");
    expect(junk.clicked).toBeUndefined();
    expect(junk.sort).toBeUndefined();
  });

  it("filters on clicks after filling in clicks we hadn't recorded", async () => {
    const rows = [row({ id: "a", step: 1, clicked_at: "2026-12-01T00:00:00Z" }), row({ id: "b", step: 1 }), row({ id: "c", step: 1 })];
    const { store } = memoryStore(rows);
    store.list = async () => rows;
    store.clicks = async () => ({ b: "2026-12-02T00:00:00Z" }); // b clicked; we only learn it at list time
    const yes = await handleOutreach({ action: "list", clicked: "yes" }, "editor", "e@x.org", deps(store));
    expect((yes.body as { rows: ContactRow[] }).rows.map((r) => r.id)).toEqual(["a", "b"]);
    const no = await handleOutreach({ action: "list", clicked: "no" }, "editor", "e@x.org", deps(store));
    expect((no.body as { rows: ContactRow[] }).rows.map((r) => r.id)).toEqual(["c"]);
  });

  it("passes a valid sort through", async () => {
    expect((await listWith({ sort: "last_sent", dir: "desc" })).seen).toMatchObject({ sort: "last_sent", asc: false });
    expect((await listWith({ sort: "contact", dir: "asc" })).seen).toMatchObject({ sort: "contact", asc: true });
  });

  it("queries the database with the filters and sort", async () => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: [], error: null }) };
    for (const k of ["select", "order", "limit", "eq", "or", "in", "is", "gte", "lt", "gt"]) chain[k] = (...a: unknown[]) => { calls.push([k, ...a]); return chain; };
    const store = supabaseStore({ from: () => chain } as never);
    await store.list({ neverSent: true, clicked: "no", sort: "state", asc: true });
    expect(calls).toContainEqual(["is", "last_sent_at", null]);
    expect(calls).toContainEqual(["is", "clicked_at", null]);
    expect(calls).toContainEqual(["order", "state", { ascending: true, nullsFirst: false }]);
    calls.length = 0;
    await store.list({ sentAfter: "2026-11-26T15:00:00.000Z", clicked: "yes", sort: "contact", asc: false });
    expect(calls).toContainEqual(["gte", "last_sent_at", "2026-11-26T15:00:00.000Z"]);
    expect(calls).toContainEqual(["gt", "step", 0]);
    expect(calls).toContainEqual(["order", "org", { ascending: false, nullsFirst: false }]);
    calls.length = 0;
    await store.list({ sentBefore: "2026-11-03T15:00:00.000Z" });
    expect(calls).toContainEqual(["lt", "last_sent_at", "2026-11-03T15:00:00.000Z"]);
    expect(calls).toContainEqual(["order", "created_at", { ascending: false }]);
  });
});

describe("list review fixes", () => {
  it("ignores sort names that are only object built-ins", async () => {
    const seen: Record<string, unknown>[] = [];
    const { store } = memoryStore([]);
    store.list = async (f) => { seen.push(f as never); return []; };
    for (const sort of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
      await handleOutreach({ action: "list", sort }, "editor", "e@x.org", deps(store));
    }
    expect(seen.every((f) => f.sort === undefined)).toBe(true);
  });

  it("says when the list hit its 500-row limit", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => row({ id: `r${i}`, step: 0 }));
    const { store } = memoryStore(rows);
    const full = await handleOutreach({ action: "list" }, "editor", "e@x.org", deps(store));
    expect(full.body).toMatchObject({ truncated: true });
    const { store: small } = memoryStore(rows.slice(0, 3));
    expect((await handleOutreach({ action: "list" }, "editor", "e@x.org", deps(small))).body).toMatchObject({ truncated: false });
  });
});

describe("mark replied from pasted addresses", () => {
  const mark = async (text: unknown, rs: ContactRow[]) => {
    const { store } = memoryStore(rs);
    return handleOutreach({ action: "mark-replied", text }, "editor", "e@x.org", deps(store));
  };

  it("marks emailed contacts whose address appears in the pasted text, and reports the rest", async () => {
    const a = row({ email: "ann@x.org", status: "emailed", step: 1 });
    const b = row({ email: "bob@x.org", status: "approved" });
    const r = await mark("Ann Lee <ANN@x.org>, bob@x.org;\nnobody@y.org ann@x.org", [a, b]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ marked: 1, skipped: 1, notFound: ["nobody@y.org"] });
    expect(a.status).toBe("replied");
    expect(b.status).toBe("approved");
  });

  it("needs at least one address", async () => {
    expect((await mark("no addresses here", [])).status).toBe(400);
    expect((await mark(42, [])).status).toBe(400);
  });

  it("looks at no more than 500 addresses", async () => {
    const { store } = memoryStore([]);
    const asked: string[][] = [];
    store.byEmails = async (es) => { asked.push(es); return []; };
    const text = Array.from({ length: 600 }, (_, i) => `p${i}@x.org`).join(" ");
    await handleOutreach({ action: "mark-replied", text }, "editor", "e@x.org", deps(store));
    expect(asked[0]).toHaveLength(500);
  });
});

describe("preview text reaches the batch preview", () => {
  it("renders a saved template's preview text", async () => {
    const rs = [row()];
    const tpl: OutreachTemplate = { id: "news", name: "News", kind: "first", subject: "News", preheader: "Two minutes, {org}", body: "{greeting}\n\nHi.", cta: "listing", ctaLabel: "" };
    const { store } = memoryStore(rs, { templates: [tpl] });
    const r = await handleOutreach({ action: "preview", ids: [rs[0].id], step: 1, facts: factsFor(rs), templateId: "news" }, "editor", "e@x.org", deps(store));
    expect((r.body as { sample: { html: string } }).sample.html).toContain("Two minutes, Org");
  });
});

describe("mark replied review fixes", () => {
  it("reads addresses with apostrophes or accents whole, so the right person is marked", async () => {
    const asked: string[][] = [];
    const { store } = memoryStore([]);
    store.byEmails = async (es) => { asked.push(es); return []; };
    await handleOutreach({ action: "mark-replied", text: "From: o'brien@city.gov; 'quoted@x.org', éa@x.org <mailto:pat@x.org>." }, "editor", "e@x.org", deps(store));
    expect(asked[0]).toEqual(["o'brien@city.gov", "quoted@x.org", "éa@x.org", "pat@x.org"]);
  });
});
