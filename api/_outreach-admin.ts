// op "outreach" for /api/admin: the CMS Outreach tab's whole server side.
// Editors and admins only. Nothing here sends unless an editor clicked Send.
//
// Logic sits behind OutreachStore so the rules (suppression, cap, allowed
// status changes) are tested without a database (api/_outreach-admin.test.ts);
// supabaseStore() is the real implementation.
//
//   { op:"outreach", action:"list", status?, q? }        → { rows, counts, sentToday, settings }
//   { action:"add", row }                                → { row }
//   { action:"update", id, patch }                       → { row }
//   { action:"suppress", email }                         → { ok }
//   { action:"import", source:"clean-cities" }           → { imported, skipped, nextOffset }
//   { action:"import", source:"page", url, org, state }  → { imported, skipped, nextOffset }
//   { action:"preview", ids, step, facts, news? }        → { send, excluded, sample, remainingToday }
//   { action:"send",    ids, step, facts, news? }        → { sent, failed, excluded }   (news: up to 3 articles for {news})
//   { action:"check", sinceDays? }                       → { checked, bounced, complained }
//   { action:"test-send", template, contact, facts, news?, to? } → { sent, failed }  (to: up to 5 addresses; blank = the editor)

import { normalizeEmail, planBatch, sendBatch, startOfDayNY } from "./_outreach.js";
import { renderOutreachEmail, mergeTemplates, templateErrors, templatesFrom, defaultTemplateFor, customValuesFrom, cleanNews } from "./_outreach-email.js";
import { searchContacts, findInboxes, SEARCH_SOURCES, type SearchSource } from "./_outreach-search.js";
import { SOURCES, dedupeInputs, extractProgramContact, parseCleanCities } from "./_outreach-sources.js";
import type { GhlContact, GhlPush } from "./_outreach-ghl.js";
import type { ContactInput, ContactRow, ListingFacts, OrgKind, OutreachSettings, RenderedEmail } from "./_outreach-types.js";

export type { ContactRow };

export interface OutreachStore {
  list(f: ListFilter): Promise<ContactRow[]>;
  counts(): Promise<Record<string, number>>;
  byIds(ids: string[]): Promise<ContactRow[]>;
  existingEmails(emails: string[]): Promise<Set<string>>;
  /** Contacts with these (normalized) addresses. */
  byEmails(emails: string[]): Promise<ContactRow[]>;
  suppressed(emails: string[]): Promise<Set<string>>;
  isSuppressed(email: string): Promise<boolean>;
  insertContacts(rows: ContactInput[]): Promise<number>;
  insertContact(row: ContactInput): Promise<ContactRow>;
  updateContact(id: string, patch: Record<string, unknown>): Promise<ContactRow | null>;
  /** Approves the given contacts that are "new" or "rejected"; returns how many changed. */
  approve(ids: string[]): Promise<number>;
  suppress(email: string, reason: "unsubscribed" | "bounced" | "complaint" | "manual"): Promise<void>;
  sentSince(at: Date): Promise<number>;
  logSend(row: { contact_id: string; step: number; sent_by: string; resend_id: string | null; subject: string; result: "sent" | "failed"; error: string | null }): Promise<void>;
  advance(id: string, step: number, at: Date): Promise<void>;
  settings(): Promise<OutreachSettings>;
  clicks(ids: string[]): Promise<Record<string, string>>;
  setClicked(id: string, at: string): Promise<void>;
  recentSends(since: Date): Promise<{ id: string; contact_id: string; resend_id: string; email: string }[]>;
  markSend(id: string, result: "bounced" | "complained"): Promise<void>;
}

export interface OutreachDeps {
  store: OutreachStore;
  /** RESEND_OUTREACH_FROM. Empty → sending is refused (never falls back to the main domain). */
  from: string;
  resendSend(e: RenderedEmail & { to: string; from: string; replyTo: string; idempotencyKey: string }): Promise<{ id?: string; error?: string }>;
  resendGet(id: string): Promise<{ last_event?: string }>;
  fetchPage(url: string): Promise<string>;
  /** JSON APIs for "search" (NREL, Nominatim, Overpass). */
  fetchJson(url: string): Promise<unknown>;
  /** NREL_API_KEY, for the utilities and chargers searches. */
  nrelKey: string;
  sleep(ms: number): Promise<void>;
  now(): Date;
  /** Upserts saved contacts into GoHighLevel. Null/absent when GHL isn't configured. */
  ghlPush?: GhlPush | null;
}

export interface OutreachResult {
  status: number;
  body: unknown;
  /** For the activity log: what changed, if anything. */
  activity?: { target: string; summary: string };
}

export const OUTREACH_SETTINGS_DEFAULTS: OutreachSettings = { dailyCap: 30, mailingAddress: "", senderName: "Electrifying the US", replyTo: "" };
const UTILITY_KEYS = new Set(["pge", "sce", "sdge", "ladwp", "smud"]);
const ORG_KINDS = new Set<OrgKind>(["utility", "clean_cities", "state_office", "dealer", "other"]);
export type SortKey = "contact" | "state" | "status" | "last_sent" | "clicked";
const LIST_LIMIT = 500;
const SORT_COLUMN: Record<SortKey, string> = { contact: "org", state: "state", status: "status", last_sent: "last_sent_at", clicked: "clicked_at" };
export interface ListFilter {
  status?: string; q?: string; state?: string; org_kind?: OrgKind;
  neverSent?: boolean; sentAfter?: string; sentBefore?: string; clicked?: "yes" | "no";
  sort?: SortKey; asc?: boolean;
}
const EDITABLE_STATUS = new Set(["new", "approved", "rejected", "replied"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const STATE = /^[A-Z]{2}$/;
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
// Optional fields: "" means none (null); anything else must be a real web address / phone number.
const sourceUrlOf = (v: unknown): string | null | "invalid" => {
  const u = str(v, 500);
  return !u ? null : /^https?:\/\/[^\s]+$/i.test(u) ? u : "invalid";
};
const phoneOf = (v: unknown): string | null | "invalid" => {
  const p = str(v, 40);
  if (!p) return null;
  return /^\+?[\d\s().-]{7,25}(\s*(x|ext\.?)\s*\d{1,6})?$/i.test(p) && (p.match(/\d/g) ?? []).length >= 7 ? p : "invalid";
};
// Every saved contact also goes to GHL; best-effort, so a CRM outage never fails a save.
async function toGhl(d: OutreachDeps, rows: GhlContact[]): Promise<{ synced: number; failed: number } | null> {
  if (!d.ghlPush || !rows.length) return null;
  try { return await d.ghlPush(rows); } catch (e) { console.error("[outreach] GHL sync failed", e); return { synced: 0, failed: rows.length }; }
}
const ghlNote = (g: { synced: number; failed: number } | null) => (g ? `, GHL ${g.synced} synced${g.failed ? ` ${g.failed} failed` : ""}` : "");
const ok = (body: unknown, activity?: OutreachResult["activity"]): OutreachResult => ({ status: 200, body, activity });
const bad = (status: number, error: string, detail?: string): OutreachResult => ({ status, body: { error, ...(detail ? { detail } : {}) } });

/** Listing facts come from the editor's browser; keep them to the shape and size the email expects. */
function cleanFacts(v: unknown): Record<string, ListingFacts> {
  const out: Record<string, ListingFacts> = {};
  if (!v || typeof v !== "object") return out;
  for (const [id, f] of Object.entries(v as Record<string, unknown>)) {
    if (!f || typeof f !== "object") continue;
    const x = f as Record<string, unknown>;
    const kind = x.kind === "utility" ? "utility" : x.kind === "state" ? "state" : null;
    const count = Number(x.count);
    if (!kind || !Number.isFinite(count) || count < 0) continue;
    out[id] = {
      kind,
      stateName: str(x.stateName, 40),
      programs: (Array.isArray(x.programs) ? x.programs : []).map((p) => str(p, 120)).filter(Boolean).slice(0, 3),
      count: Math.floor(count),
    };
  }
  return out;
}

// Utilities the site lists by name (src/data/utility-territory.ts UtilityKey). Matched on import so
// a listed utility is told about its own programs, not that it's missing.
const LISTED_UTILITIES: [RegExp, string, string][] = [
  [/pacific gas|\bpg&e\b/i, "pge", "CA"], [/southern california edison|\bsce\b(?!\s*&)/i, "sce", "CA"],
  [/san diego gas|\bsdg&e\b/i, "sdge", "CA"], [/los angeles (dept\.?|department) of water|\bladwp\b/i, "ladwp", "CA"],
  [/sacramento municipal|\bsmud\b/i, "smud", "CA"],
];
export const utilityKeyFor = (org: string, state: string | null) =>
  LISTED_UTILITIES.find(([re, , st]) => re.test(org) && (!state || state === st))?.[1] ?? null;

// lenient: for scraped rows, a messy phone ("888-4-EVGO", two numbers) is dropped, not the whole contact.
function cleanInput(v: unknown, lenient = false): ContactInput | string {
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const email = normalizeEmail(str(r.email, 160));
  const org = str(r.org, 160);
  const source_url = sourceUrlOf(r.source_url);
  const phone = phoneOf(r.phone);
  const state = str(r.state, 2).toUpperCase();
  const org_kind = (ORG_KINDS.has(r.org_kind as OrgKind) ? r.org_kind : "other") as OrgKind;
  if (!EMAIL.test(email)) return "invalid_email";
  if (!org) return "missing_org";
  // Source page is optional (owner, 2026-12-04: people met in person have none), but if given it must be a web address.
  if (source_url === "invalid") return "invalid_source_url";
  if (phone === "invalid" && !lenient) return "invalid_phone";
  if (state && !STATE.test(state)) return "invalid_state";
  return { name: str(r.name, 120), role: str(r.role, 120), org, org_kind, email, phone: phone === "invalid" ? null : phone, state: state || null, source: "manual", source_url,
    utility_key: org_kind === "utility" ? utilityKeyFor(org, state || null) : null };
}

export async function handleOutreach(b: Record<string, unknown>, role: string, actor: string, d: OutreachDeps): Promise<OutreachResult> {
  if (role !== "admin" && role !== "editor") return bad(403, "forbidden", "Only editors and admins can use Outreach.");
  const { store } = d;
  // After a status change: push the stored rows again so their GHL tags catch up (best-effort, like toGhl).
  const syncIds = async (ids: string[]) => { if (d.ghlPush && ids.length) await toGhl(d, await store.byIds(ids)); };
  const action = String(b.action ?? "list");

  if (action === "list") {
    const st = str(b.state, 2).toUpperCase();
    const kind = ORG_KINDS.has(b.org_kind as OrgKind) ? (b.org_kind as OrgKind) : undefined;
    const f: ListFilter = { status: str(b.status, 20) || undefined, q: str(b.q, 80) || undefined, state: STATE.test(st) ? st : undefined, org_kind: kind };
    const daysAgo = (n: number) => new Date(d.now().getTime() - n * 86_400_000).toISOString();
    if (b.sent === "never") f.neverSent = true;
    else if (b.sent === "7d") f.sentAfter = daysAgo(7);
    else if (b.sent === "30d") f.sentAfter = daysAgo(30);
    else if (b.sent === "older") f.sentBefore = daysAgo(30);
    const clicked = b.clicked === "yes" || b.clicked === "no" ? b.clicked : undefined;
    f.clicked = clicked;
    if (typeof b.sort === "string" && Object.prototype.hasOwnProperty.call(SORT_COLUMN, b.sort)) { f.sort = b.sort as SortKey; f.asc = b.dir === "asc"; }
    let rows = await store.list(f);
    // At the limit, older matches may be missing (and the clicked filter below only sees these rows).
    const truncated = rows.length >= LIST_LIMIT;
    // Fill in first clicks we haven't recorded yet (UTM landings in site_analytics).
    const unclicked = rows.filter((r) => !r.clicked_at && r.step > 0).map((r) => r.id);
    if (unclicked.length) {
      const clicks = await store.clicks(unclicked);
      for (const r of rows) {
        const at = clicks[r.id];
        if (at && !r.clicked_at) { r.clicked_at = at; await store.setClicked(r.id, at); }
      }
      await toGhl(d, rows.filter((r) => unclicked.includes(r.id) && r.clicked_at));
    }
    // Clicks are only known after the fill above, so "clicked" is decided here (the query only narrows it).
    if (clicked) rows = rows.filter((r) => (clicked === "yes") === !!r.clicked_at);
    const [counts, sentToday, settings] = await Promise.all([store.counts(), store.sentSince(startOfDayNY(d.now())), store.settings()]);
    return ok({ rows, counts, sentToday, settings, templates: mergeTemplates(settings.templates ?? []), truncated });
  }

  if (action === "add") {
    const input = cleanInput(b.row);
    if (typeof input === "string") return bad(400, input);
    if ((await store.suppressed([input.email])).size) return bad(409, "suppressed");
    if ((await store.existingEmails([input.email])).size) return bad(409, "duplicate");
    const row = await store.insertContact(input);
    const ghl = await toGhl(d, [input]);
    return ok({ row, ghl }, { target: input.email, summary: `added contact${ghlNote(ghl)}` });
  }

  if (action === "update") {
    const id = str(b.id, 60);
    const p = (b.patch && typeof b.patch === "object" ? b.patch : {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (p.status !== undefined) {
      // Unsubscribed / bounced only ever come from the recipient or the mail server.
      if (!EDITABLE_STATUS.has(String(p.status))) return bad(400, "status_not_editable");
      patch.status = p.status;
    }
    for (const k of ["name", "role", "org", "notes"] as const) if (typeof p[k] === "string") patch[k] = str(p[k], k === "notes" ? 2000 : 160);
    if (patch.org === "") return bad(400, "missing_org");
    if (p.org_kind !== undefined) {
      if (!ORG_KINDS.has(p.org_kind as OrgKind)) return bad(400, "invalid_org_kind");
      patch.org_kind = p.org_kind;
    }
    if (p.phone !== undefined) {
      const ph = phoneOf(p.phone);
      if (ph === "invalid") return bad(400, "invalid_phone");
      patch.phone = ph;
    }
    if (p.source_url !== undefined) {
      const u = sourceUrlOf(p.source_url);
      if (u === "invalid") return bad(400, "invalid_source_url");
      patch.source_url = u;
    }
    if (p.email !== undefined) {
      if (!id) return bad(400, "nothing_to_update");
      const email = normalizeEmail(str(p.email, 160));
      if (!EMAIL.test(email)) return bad(400, "invalid_email");
      const [current] = await store.byIds([id]);
      if (!current) return bad(404, "not_found");
      if (email !== normalizeEmail(current.email)) {
        // A new address gets the same checks as a new contact: never one that unsubscribed or bounced.
        if ((await store.suppressed([email])).has(email)) return bad(409, "suppressed");
        if ((await store.existingEmails([email])).has(email)) return bad(409, "duplicate");
        // A new address hasn't had any email yet: start the sequence again, so it never gets a
        // "following up" for a message it didn't receive. Bounced/unsubscribed rows keep their status.
        if (current.status === "emailed" || current.step > 0) {
          patch.step = 0;
          if (current.status === "emailed" || current.status === "replied") patch.status = "approved";
        }
      }
      patch.email = email;
    }
    if (p.state !== undefined) {
      const s = str(p.state, 2).toUpperCase();
      if (s && !STATE.test(s)) return bad(400, "invalid_state");
      patch.state = s || null;
    }
    if (p.utility_key !== undefined) {
      const k = p.utility_key === null ? null : str(p.utility_key, 10);
      if (k !== null && k !== "" && !UTILITY_KEYS.has(k)) return bad(400, "invalid_utility_key");
      patch.utility_key = k || null;
    }
    if (!id || !Object.keys(patch).length) return bad(400, "nothing_to_update");
    const row = await store.updateContact(id, patch);
    if (!row) return bad(404, "not_found");
    await toGhl(d, [row]);
    return ok({ row }, { target: row.email, summary: `updated ${Object.keys(patch).join(", ")}` });
  }

  if (action === "mark-replied") {
    // Replies land in the reply-to inbox, not here. The editor pastes who replied (any text with
    // addresses in it), so those contacts leave "emailed" and get no follow-up.
    const text = typeof b.text === "string" ? b.text.slice(0, 50_000) : "";
    // Local part: anything but separators, so o'brien@ or éa@ are read whole (a cut-off address
    // could match someone else at the same domain). Quotes around an address are trimmed.
    const emails = [...new Set((text.match(/[^\s@<>"(),;:[\]]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])
      .map((e) => normalizeEmail(e.replace(/^['`]+/, ""))))].slice(0, 500);
    if (!emails.length) return bad(400, "no_emails");
    const rows = await store.byEmails(emails);
    const found = new Set(rows.map((r) => normalizeEmail(r.email)));
    const replied: string[] = [];
    for (const r of rows) if (r.status === "emailed") { await store.updateContact(r.id, { status: "replied" }); replied.push(r.id); }
    const marked = replied.length;
    await syncIds(replied);
    return ok({ marked, skipped: rows.length - marked, notFound: emails.filter((e) => !found.has(e)) },
      { target: `${emails.length} addresses`, summary: `marked ${marked} replied` });
  }

  if (action === "approve") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 200);
    if (!ids.length) return bad(400, "no_contacts");
    const approved = await store.approve(ids);
    if (approved) await syncIds(ids);
    return ok({ approved }, { target: `${ids.length} contacts`, summary: `approved ${approved}` });
  }

  if (action === "suppress") {
    const email = normalizeEmail(str(b.email, 160));
    if (!EMAIL.test(email)) return bad(400, "invalid_email");
    await store.suppress(email, "manual");
    await toGhl(d, await store.byEmails([email]));
    return ok({ ok: true }, { target: email, summary: "suppressed" });
  }

  if (action === "import") {
    const source = str(b.source, 30);
    let found: ContactInput[];
    try {
      if (source === "clean-cities") {
        const url = SOURCES["clean-cities"].listUrl;
        const only = str(b.state, 2).toUpperCase();
        found = parseCleanCities(await d.fetchPage(url), url).filter((c) => !STATE.test(only) || c.state === only);
      } else if (source === "page") {
        const url = str(b.url, 500);
        const org = str(b.org, 160);
        const state = str(b.state, 2).toUpperCase();
        if (!/^https:\/\//i.test(url) || !org || !STATE.test(state)) return bad(400, "page_needs_url_org_state");
        found = extractProgramContact(await d.fetchPage(url), url, org, state);
      } else return bad(400, "unknown_source");
    } catch (e) {
      return bad(400, "fetch_failed", e instanceof Error ? e.message : String(e));
    }
    const emails = found.map((r) => normalizeEmail(r.email));
    const { fresh, skipped } = dedupeInputs(found, await store.existingEmails(emails), await store.suppressed(emails));
    const imported = fresh.length ? await store.insertContacts(fresh) : 0;
    const ghl = await toGhl(d, fresh);
    return ok({ imported, skipped, nextOffset: null, ghl }, { target: source, summary: `imported ${imported}, skipped ${skipped}${ghlNote(ghl)}` });
  }

  if (action === "search") {
    const state = str(b.state, 10).toUpperCase(); // not sliced to 2: "Kansas" must fail, not become "KA"
    const city = str(b.city, 80);
    const sources = (Array.isArray(b.sources) ? b.sources : []).filter((x): x is SearchSource => SEARCH_SOURCES.includes(x as SearchSource));
    const radius = Number(b.radius) || 15;
    if (!STATE.test(state)) return bad(400, "invalid_state", "Pick a state (two letters).");
    if (!sources.length) return bad(400, "no_sources", "Pick at least one source.");
    const r = await searchContacts({ state, city, sources, radius }, { nrelKey: d.nrelKey, fetchPage: d.fetchPage, fetchJson: d.fetchJson });
    const emails = r.results.map((x) => x.email).filter((e): e is string => !!e);
    const [known, suppressed] = await Promise.all([store.existingEmails(emails), store.suppressed(emails)]);
    const results = r.results.map((x) => ({
      ...x, status: x.email && suppressed.has(x.email) ? "suppressed" : x.email && known.has(x.email) ? "contact" : null,
    }));
    return ok({ results, errors: r.errors });
  }

  if (action === "find-inbox") {
    const url = str(b.url, 500);
    if (!/^https?:\/\//i.test(url)) return bad(400, "invalid_url");
    const checked: string[] = [];
    const emails = new Set<string>();
    // The page that actually showed the address: stored as the contact's source_url so it stays traceable.
    let foundOn: string | null = null;
    try {
      checked.push(url);
      const first = findInboxes(await d.fetchPage(url), url);
      first.emails.forEach((e) => emails.add(e));
      if (emails.size) foundOn = url;
      else if (first.contactUrl) {
        checked.push(first.contactUrl);
        findInboxes(await d.fetchPage(first.contactUrl), first.contactUrl).emails.forEach((e) => emails.add(e));
        if (emails.size) foundOn = first.contactUrl;
      }
    } catch (e) {
      return bad(400, "fetch_failed", e instanceof Error ? e.message : String(e));
    }
    return ok({ emails: [...emails].slice(0, 5), checked, foundOn });
  }

  if (action === "import-rows") {
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 500);
    const valid: ContactInput[] = [];
    let invalid = 0;
    for (const raw of rows) {
      const c = cleanInput(raw, true);
      if (typeof c === "string") { invalid++; continue; }
      const src = str((raw as Record<string, unknown>)?.source, 30);
      valid.push({ ...c, source: SEARCH_SOURCES.includes(src as SearchSource) ? `search:${src}` : "manual" });
    }
    const emails = valid.map((r) => r.email);
    const { fresh, skipped } = dedupeInputs(valid, await store.existingEmails(emails), await store.suppressed(emails));
    const imported = fresh.length ? await store.insertContacts(fresh) : 0;
    const ghl = await toGhl(d, fresh);
    return ok({ imported, skipped, invalid, ghl }, { target: "search", summary: `imported ${imported}, skipped ${skipped}${ghlNote(ghl)}` });
  }

  if (action === "preview" || action === "send") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 200);
    const step = Number(b.step);
    if (!ids.length) return bad(400, "no_contacts");
    if (step !== 1 && step !== 2 && step !== 3) return bad(400, "invalid_step");
    const facts = cleanFacts(b.facts);
    const news = cleanNews(b.news);
    const now = d.now();
    const [contacts, settings, sentToday] = await Promise.all([store.byIds(ids), store.settings(), store.sentSince(startOfDayNY(now))]);
    const suppressed = await store.suppressed(contacts.map((c) => normalizeEmail(c.email)));
    const plan = planBatch({ contacts, step, suppressed, sentToday, cap: settings.dailyCap, facts, now });
    const hasAddress = !!settings.mailingAddress.trim();
    // Replies are how people correct listings or ask to be removed: they must reach the team.
    const hasReplyTo = !!settings.replyTo.trim();

    // The template: saved (built-in or custom), plus this batch's one-off edit if any.
    const templateId = str(b.templateId, 40) || defaultTemplateFor(step).id;
    const saved = mergeTemplates(settings.templates ?? []).find((t) => t.id === templateId);
    if (!saved) return bad(400, "unknown_template", `No template "${templateId}".`);
    if ((step === 1) !== (saved.kind === "first")) {
      return bad(400, "template_kind", step === 1 ? "Email 1 needs a first-email template." : "Emails 2 and 3 need a follow-up template.");
    }
    const o = (b.override && typeof b.override === "object" ? b.override : {}) as Record<string, unknown>;
    const template = {
      id: saved.id, name: saved.name, kind: saved.kind, cta: saved.cta, ctaLabel: saved.ctaLabel, format: saved.format, preheader: saved.preheader,
      subject: typeof o.subject === "string" ? o.subject.slice(0, 300) : saved.subject,
      body: typeof o.body === "string" ? o.body.slice(0, 21000) : saved.body,
    };
    const tErrs = templateErrors(template, (settings.customValues ?? []).map((v) => v.key));
    if (tErrs.length) return bad(400, "template_invalid", tErrs.join("; "));

    if (action === "preview") {
      const first = plan.send[0];
      const sample = first && hasAddress ? renderOutreachEmail(first, step, facts[first.id], settings, template, news) : null;
      return ok({
        send: plan.send.map((c) => c.id),
        excluded: plan.excluded,
        sample,
        remainingToday: Math.max(0, settings.dailyCap - sentToday),
        ...(!hasAddress ? { warning: "no_mailing_address" } : !hasReplyTo ? { warning: "no_reply_to" } : {}),
      });
    }

    if (!d.from) return bad(500, "not_configured", "RESEND_OUTREACH_FROM is not set.");
    if (!hasAddress) return bad(400, "no_mailing_address");
    if (!hasReplyTo) return bad(400, "no_reply_to", "Set a reply-to inbox in the Outreach settings first.");
    const r = await sendBatch({
      plan: plan.send, step, facts, settings, from: d.from, actor, now, template, news,
      deps: {
        resend: d.resendSend,
        log: (row) => store.logSend(row),
        advance: (id, s, at) => store.advance(id, s, at),
        isSuppressed: (e) => store.isSuppressed(e),
        sleep: d.sleep,
      },
    });
    await syncIds(plan.send.map((c) => c.id));
    return ok({ ...r, excluded: plan.excluded }, { target: `step ${step}`, summary: `sent ${r.sent}, failed ${r.failed.length}` });
  }

  if (action === "test-send") {
    // The email as the previewed contact would get it, sent to the editor's own inbox(es).
    if (!d.from) return bad(500, "not_configured", "RESEND_OUTREACH_FROM is not set.");
    const typed = str(b.to, 600);
    const to = [...new Set((typed ? typed.split(/[\s,;]+/) : [actor]).map((e) => normalizeEmail(e)).filter(Boolean))];
    if (!to.length || to.length > 5 || to.some((e) => !EMAIL.test(e))) return bad(400, "invalid_email", "Enter up to 5 valid email addresses.");
    const raw = (b.template && typeof b.template === "object" ? b.template : {}) as Record<string, unknown>;
    const [template] = templatesFrom([{ ...raw, id: "test", name: str(raw.name, 120) || "Test" }]);
    if (!template) return bad(400, "template_invalid", "The template is incomplete.");
    const settings = await store.settings();
    const tErrs = templateErrors(template, (settings.customValues ?? []).map((v) => v.key));
    if (tErrs.length) return bad(400, "template_invalid", tErrs.join("; "));
    const fx = cleanFacts({ test: b.facts }).test;
    if (!fx) return bad(400, "no_facts", "Pick a contact to preview as.");
    const c = (b.contact && typeof b.contact === "object" ? b.contact : {}) as Record<string, unknown>;
    const kind = ORG_KINDS.has(c.org_kind as OrgKind) ? (c.org_kind as OrgKind) : "other";
    // A made-up id and unsubscribe token: a click or unsubscribe in a test never touches a real contact.
    const contact = { id: "test", name: str(c.name, 120), role: "", org: str(c.org, 160) || "Your organization", org_kind: kind,
      email: to[0], state: STATE.test(str(c.state, 2)) ? str(c.state, 2) : null, utility_key: null, status: "approved", step: 0,
      last_sent_at: null, unsub_token: "0".repeat(36) };
    // Like the preview, a test may go out before the mailing address is set.
    const s = { ...settings, mailingAddress: settings.mailingAddress.trim() || "[Your mailing address]" };
    const email = renderOutreachEmail(contact, template.kind === "first" ? 1 : 2, fx, s, template, cleanNews(b.news));
    const failed: { to: string; error: string }[] = [];
    for (const [i, addr] of to.entries()) {
      if (i) await d.sleep(600); // Resend allows ~2 requests/second
      const r = await d.resendSend({ ...email, subject: `[Test] ${email.subject}`, to: addr, from: d.from, replyTo: settings.replyTo,
        idempotencyKey: `outreach-test-${addr}-${d.now().getTime()}` }).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
      if (r.error || !("id" in r && r.id)) failed.push({ to: addr, error: r.error ?? "No id returned" });
    }
    return ok({ sent: to.length - failed.length, failed }, { target: to.join(", "), summary: `test email "${template.name}" sent ${to.length - failed.length}/${to.length}` });
  }

  if (action === "check") {
    const days = Math.min(Math.max(Number(b.sinceDays ?? 14) || 14, 1), 60);
    const sends = await store.recentSends(new Date(d.now().getTime() - days * 86_400_000));
    let bounced = 0, complained = 0, unknown = 0;
    const hit: string[] = [];
    for (const [i, s] of sends.entries()) {
      if (i) await d.sleep(600); // Resend allows ~2 requests/second; a 429 would hide a bounce.
      const ev = (await d.resendGet(s.resend_id).catch(() => ({} as { last_event?: string }))).last_event;
      if (!ev) { unknown++; continue; }
      if (ev !== "bounced" && ev !== "complained") continue;
      await store.suppress(normalizeEmail(s.email), ev === "bounced" ? "bounced" : "complaint");
      await store.updateContact(s.contact_id, { status: "bounced" });
      await store.markSend(s.id, ev);
      hit.push(s.contact_id);
      if (ev === "bounced") bounced++; else complained++;
    }
    await syncIds(hit);
    return ok({ checked: sends.length, bounced, complained, unknown }, bounced || complained ? { target: "deliveries", summary: `bounced ${bounced}, complained ${complained}` } : undefined);
  }

  return bad(400, "unknown_action");
}

// ── Real implementations ────────────────────────────────────────────────────

const RESEND = "https://api.resend.com/emails";

export function resendDeps(apiKey: string | undefined): Pick<OutreachDeps, "resendSend" | "resendGet"> {
  const auth = { Authorization: `Bearer ${apiKey ?? ""}` };
  return {
    async resendSend(e) {
      if (!apiKey) return { error: "RESEND_API_KEY is not set" };
      const r = await fetch(RESEND, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json", "Idempotency-Key": e.idempotencyKey },
        body: JSON.stringify({
          from: e.from, to: [e.to], subject: e.subject, html: e.html, text: e.text,
          ...(e.replyTo ? { reply_to: e.replyTo } : {}), headers: e.headers,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string };
      return r.ok && j.id ? { id: j.id } : { error: `${r.status} ${j.message ?? ""}`.trim() };
    },
    async resendGet(id) {
      const r = await fetch(`${RESEND}/${encodeURIComponent(id)}`, { headers: auth });
      return r.ok ? ((await r.json()) as { last_event?: string }) : {};
    },
  };
}

const CONTACT_COLS = "id,created_at,name,role,org,org_kind,email,phone,state,utility_key,source,source_url,status,step,last_sent_at,clicked_at,notes,unsub_token";
const STATUS_FOR: Record<string, string> = { unsubscribed: "unsubscribed", bounced: "bounced", complaint: "bounced" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function supabaseStore(db: any): OutreachStore {
  const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    async list({ status, q, state, org_kind, neverSent, sentAfter, sentBefore, clicked, sort, asc }) {
      let query = db.from("outreach_contacts").select(CONTACT_COLS);
      // Sorted and filtered in the database, so the limit keeps the right rows (except clicks not yet recorded).
      if (sort) {
        query = query.order(SORT_COLUMN[sort], { ascending: !!asc, nullsFirst: false });
        if (sort === "contact") query = query.order("name", { ascending: !!asc, nullsFirst: false });
      }
      query = query.order("created_at", { ascending: false }).limit(LIST_LIMIT);
      if (neverSent) query = query.is("last_sent_at", null);
      if (sentAfter) query = query.gte("last_sent_at", sentAfter);
      if (sentBefore) query = query.lt("last_sent_at", sentBefore);
      // "yes" needs an email sent (a click can be unrecorded yet); "no" can't have a recorded click.
      if (clicked === "yes") query = query.gt("step", 0);
      if (clicked === "no") query = query.is("clicked_at", null);
      if (status) query = query.eq("status", status);
      if (state) query = query.eq("state", state);
      if (org_kind) query = query.eq("org_kind", org_kind);
      // Strip LIKE / or() grammar characters before interpolating (see handleSubmissions in admin.ts).
      const safe = (q ?? "").replace(/[%_,()]/g, "").slice(0, 80);
      if (safe) query = query.or(`name.ilike.%${safe}%,org.ilike.%${safe}%,email.ilike.%${safe}%`);
      return must(await query) ?? [];
    },
    async counts() {
      const rows = must(await db.from("outreach_contacts").select("status")) as { status: string }[] | null;
      const c: Record<string, number> = {};
      for (const r of rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
      return c;
    },
    async byIds(ids) {
      return must(await db.from("outreach_contacts").select(CONTACT_COLS).in("id", ids)) ?? [];
    },
    async byEmails(emails) {
      if (!emails.length) return [];
      return must(await db.from("outreach_contacts").select(CONTACT_COLS).in("email", emails)) ?? [];
    },
    async existingEmails(emails) {
      if (!emails.length) return new Set();
      const rows = must(await db.from("outreach_contacts").select("email").in("email", emails)) as { email: string }[] | null;
      return new Set((rows ?? []).map((r) => normalizeEmail(r.email)));
    },
    async suppressed(emails) {
      if (!emails.length) return new Set();
      const rows = must(await db.from("outreach_suppressions").select("email").in("email", emails)) as { email: string }[] | null;
      return new Set((rows ?? []).map((r) => r.email));
    },
    async isSuppressed(email) {
      // Fail closed: if the lookup errors, treat the address as suppressed rather than email it.
      const { data, error } = await db.from("outreach_suppressions").select("email").eq("email", email).maybeSingle();
      if (error) return true;
      return !!data;
    },
    async insertContacts(rows) {
      const data = must(await db.from("outreach_contacts").insert(rows).select("id")) as unknown[] | null;
      return data?.length ?? 0;
    },
    async insertContact(row) {
      return must(await db.from("outreach_contacts").insert(row).select(CONTACT_COLS).single());
    },
    async updateContact(id, patch) {
      return must(await db.from("outreach_contacts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select(CONTACT_COLS).maybeSingle());
    },
    async approve(ids) {
      const rows = must(await db.from("outreach_contacts").update({ status: "approved", updated_at: new Date().toISOString() })
        .in("id", ids).in("status", ["new", "rejected"]).select("id")) as { id: string }[] | null;
      return rows?.length ?? 0;
    },
    async suppress(email, reason) {
      must(await db.from("outreach_suppressions").upsert({ email, reason }, { onConflict: "email", ignoreDuplicates: true }));
      const status = STATUS_FOR[reason];
      if (status) must(await db.from("outreach_contacts").update({ status, updated_at: new Date().toISOString() }).eq("email", email));
    },
    async sentSince(at) {
      // Bounces and complaints still count: they are the sends the cap most protects against.
      const { count, error } = await db.from("outreach_sends").select("id", { count: "exact", head: true }).in("result", ["sent", "bounced", "complained"]).gte("sent_at", at.toISOString());
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    async logSend(row) {
      must(await db.from("outreach_sends").insert(row));
    },
    async advance(id, step, at) {
      must(await db.from("outreach_contacts").update({ step, status: "emailed", last_sent_at: at.toISOString(), updated_at: at.toISOString() }).eq("id", id));
    },
    async settings() {
      const { data } = await db.from("site_settings").select("value").eq("key", "outreach").maybeSingle();
      const v = (data?.value ?? {}) as Partial<OutreachSettings>;
      const cap = Number(v.dailyCap);
      return {
        dailyCap: Number.isFinite(cap) && cap > 0 ? Math.min(Math.floor(cap), 500) : OUTREACH_SETTINGS_DEFAULTS.dailyCap,
        mailingAddress: typeof v.mailingAddress === "string" ? v.mailingAddress : "",
        senderName: typeof v.senderName === "string" && v.senderName.trim() ? v.senderName : OUTREACH_SETTINGS_DEFAULTS.senderName,
        replyTo: typeof v.replyTo === "string" ? v.replyTo : "",
        templates: templatesFrom(v.templates),
        customValues: customValuesFrom(v.customValues),
      };
    },
    async clicks(ids) {
      const rows = must(await db.from("site_analytics").select("path,created_at").ilike("path", "%utm_campaign=verify-listing%").order("created_at", { ascending: true }).limit(5000)) as { path: string; created_at: string }[] | null;
      const want = new Set(ids);
      const out: Record<string, string> = {};
      for (const r of rows ?? []) {
        const m = /[?&]utm_content=([^&#]+)/.exec(r.path);
        const id = m ? decodeURIComponent(m[1]) : "";
        if (want.has(id) && !out[id]) out[id] = r.created_at;
      }
      return out;
    },
    async setClicked(id, at) {
      must(await db.from("outreach_contacts").update({ clicked_at: at }).eq("id", id).is("clicked_at", null));
    },
    async recentSends(since) {
      const rows = must(await db.from("outreach_sends").select("id,contact_id,resend_id,outreach_contacts(email)").eq("result", "sent").not("resend_id", "is", null).gte("sent_at", since.toISOString()).limit(500)) as
        { id: string; contact_id: string; resend_id: string; outreach_contacts: { email: string } | null }[] | null;
      return (rows ?? []).filter((r) => r.outreach_contacts?.email).map((r) => ({ id: r.id, contact_id: r.contact_id, resend_id: r.resend_id, email: r.outreach_contacts!.email }));
    },
    async markSend(id, result) {
      must(await db.from("outreach_sends").update({ result }).eq("id", id));
    },
  };
}
