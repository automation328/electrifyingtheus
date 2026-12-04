import { describe, it, expect, vi } from "vitest";
import { normalizeEmail, planBatch, sendBatch, startOfDayNY, type SendDeps } from "./_outreach";
import type { ListingFacts, OutreachContact, OutreachSettings } from "./_outreach-types";

const NOW = new Date("2026-12-03T15:00:00Z");
const DAY = 86_400_000;
let n = 0;
const contact = (over: Partial<OutreachContact> = {}): OutreachContact => ({
  id: `id-${++n}`, name: "", role: "", org: "Org", org_kind: "utility",
  email: `c${n}@x.org`, state: "OH", utility_key: null,
  status: "approved", step: 0, last_sent_at: null, unsub_token: "f".repeat(36),
  ...over,
});
const facts: ListingFacts = { kind: "state", stateName: "Ohio", programs: [], count: 3 };
const factsFor = (cs: OutreachContact[]) => Object.fromEntries(cs.map((c) => [c.id, facts]));
const plan = (contacts: OutreachContact[], over: Partial<Parameters<typeof planBatch>[0]> = {}) =>
  planBatch({ contacts, step: 1, suppressed: new Set(), sentToday: 0, cap: 30, facts: factsFor(contacts), now: NOW, ...over });

describe("normalizeEmail", () => {
  it("normalizes email case", () => {
    expect(normalizeEmail(" Jane@X.Org ")).toBe("jane@x.org");
  });
});

describe("planBatch", () => {
  it("excludes suppressed addresses whatever their case", () => {
    const c = contact({ email: "Jane@x.org" });
    const r = plan([c], { suppressed: new Set(["jane@x.org"]) });
    expect(r.send).toEqual([]);
    expect(r.excluded).toEqual([{ id: c.id, reason: "suppressed" }]);
  });

  it("stops at the daily cap", () => {
    const cs = [contact(), contact(), contact(), contact(), contact()];
    const r = plan(cs, { sentToday: 28, cap: 30 });
    expect(r.send.length).toBe(2);
    expect(r.excluded.filter((e) => e.reason === "cap").length).toBe(3);
  });

  it("follow-up waits 4 days", () => {
    const early = contact({ status: "emailed", step: 1, last_sent_at: new Date(NOW.getTime() - 3 * DAY).toISOString() });
    const ready = contact({ status: "emailed", step: 1, last_sent_at: new Date(NOW.getTime() - 4 * DAY).toISOString() });
    const r = plan([early, ready], { step: 2 });
    expect(r.send.map((c) => c.id)).toEqual([ready.id]);
    expect(r.excluded).toEqual([{ id: early.id, reason: "too_soon" }]);
  });

  it("step 1 only for approved, unsent contacts", () => {
    const fresh = contact({ status: "new" });
    const done = contact({ status: "emailed", step: 1 });
    const r = plan([fresh, done]);
    expect(r.excluded).toEqual([{ id: fresh.id, reason: "not_approved" }, { id: done.id, reason: "done" }]);
  });

  it("excludes contacts with no listing facts", () => {
    const c = contact();
    expect(plan([c], { facts: {} }).excluded).toEqual([{ id: c.id, reason: "no_facts" }]);
  });
});

describe("startOfDayNY", () => {
  it("is midnight in New York, as a UTC instant", () => {
    expect(startOfDayNY(new Date("2026-12-03T03:00:00Z")).toISOString()).toBe("2026-12-02T05:00:00.000Z");
    expect(startOfDayNY(new Date("2026-07-03T12:00:00Z")).toISOString()).toBe("2026-07-03T04:00:00.000Z");
  });
});

describe("sendBatch", () => {
  const settings: OutreachSettings = { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org" };
  const deps = (over: Partial<SendDeps> = {}): SendDeps => ({
    resend: vi.fn(async () => ({ id: "rs_1" })),
    log: vi.fn(async () => {}),
    advance: vi.fn(async () => {}),
    isSuppressed: vi.fn(async () => false),
    sleep: vi.fn(async () => {}),
    ...over,
  });
  const run = (cs: OutreachContact[], d: SendDeps) =>
    sendBatch({ plan: cs, step: 1, facts: factsFor(cs), settings, from: "ETU <go@x.org>", actor: "ed@x.org", deps: d, now: NOW });

  it("keeps going and reports it when a sent email can't be recorded", async () => {
    const [a, b] = [contact(), contact()];
    const d = deps({ advance: vi.fn(async (id: string) => { if (id === a.id) throw new Error("db down"); }) });
    const r = await run([a, b], d);
    expect(r.sent).toBe(2);
    expect(r.failed).toEqual([{ id: a.id, error: "sent but not recorded: db down" }]);
    expect(d.resend).toHaveBeenCalledTimes(2);
  });

  it("logs a failed send without advancing step", async () => {
    const [a, b] = [contact(), contact()];
    const d = deps({ resend: vi.fn(async (e) => (e.to === a.email ? { error: "429" } : { id: "rs_b" })) });
    const r = await run([a, b], d);
    expect(r).toEqual({ sent: 1, failed: [{ id: a.id, error: "429" }] });
    expect(d.log).toHaveBeenCalledWith(expect.objectContaining({ contact_id: a.id, result: "failed", error: "429" }));
    expect(d.log).toHaveBeenCalledWith(expect.objectContaining({ contact_id: b.id, result: "sent", resend_id: "rs_b" }));
    expect(d.advance).toHaveBeenCalledTimes(1);
    expect(d.advance).toHaveBeenCalledWith(b.id, 1, NOW);
  });

  it("re-checks suppression right before each send", async () => {
    const cs = [contact(), contact(), contact()];
    const d = deps({ isSuppressed: vi.fn(async (e: string) => e === cs[1].email) });
    await run(cs, d);
    expect(d.resend).toHaveBeenCalledTimes(2);
    expect(vi.mocked(d.resend).mock.calls.map(([e]) => e.to)).not.toContain(cs[1].email);
  });

  it("sleeps one second between sends", async () => {
    const d = deps();
    await run([contact(), contact(), contact()], d);
    expect(d.sleep).toHaveBeenCalledTimes(2);
    expect(d.sleep).toHaveBeenCalledWith(1000);
  });

  it("sends from the outreach address with unsubscribe headers", async () => {
    const d = deps();
    const c = contact();
    await run([c], d);
    const e = vi.mocked(d.resend).mock.calls[0][0];
    expect(e.from).toBe("ETU <go@x.org>");
    expect(e.replyTo).toBe("r@x.org");
    expect(e.headers["List-Unsubscribe"]).toContain(c.unsub_token);
  });

  it("gives Resend an idempotency key per contact and step, so a retry never double-sends", async () => {
    const c = contact({ step: 1 });
    const d = deps();
    await sendBatch({ plan: [c], step: 2, facts: factsFor([c]), settings, from: "x@y.org", actor: "e", deps: d, now: NOW });
    expect(d.resend).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `outreach-${c.id}-2` }));
  });
});
