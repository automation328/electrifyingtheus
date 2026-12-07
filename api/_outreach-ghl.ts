// Every outreach contact we save (scraped, imported or added by hand) is also
// upserted into GoHighLevel, so the CRM holds everyone we might email, and is
// pushed again whenever it changes (edit, approve, send, reply, click, bounce,
// unsubscribe, correction), so GHL tags show how far each contact has got.
//
// Best-effort: the contact is already in outreach_contacts by the time this runs,
// so a GHL failure is counted and logged, never turned into a failed import.
//
// Tags go through POST /contacts/:id/tags, never in the upsert body: the upsert
// replaces a contact's tags, which would wipe a site lead's form tags (see api/lead.ts).

import { buildCustomFields, customFieldIds } from "./_ghl-fields.js";
import type { ContactInput } from "./_outreach-types.js";

const GHL_BASE = "https://services.leadconnectorhq.com";
const GHL_VERSION = "2021-07-28";
// GHL allows 100 requests / 10 s per location; each contact is 2 requests.
const BATCH = 4;
const BATCH_MIN_MS = 1000;

/** A contact as saved, or a stored row with its outreach progress. */
export type GhlContact = ContactInput & { status?: string; step?: number; clicked_at?: string | null };
export type GhlPush = (rows: GhlContact[]) => Promise<{ synced: number; failed: number }>;

/** The GHL upsert body for one outreach contact. Empty values are left out so they never blank GHL data. */
export function ghlContactBody(c: ContactInput, locationId: string): Record<string, unknown> {
  const out: Record<string, unknown> = { locationId, source: `Outreach (${c.source})` };
  const put = (k: string, v: string | null | undefined) => { if (v && v.trim()) out[k] = v.trim(); };
  const [first, ...rest] = (c.name ?? "").trim().split(/\s+/);
  put("name", c.name); put("firstName", first); put("lastName", rest.join(" "));
  put("email", c.email); put("phone", c.phone); put("companyName", c.org); put("state", c.state);
  return out;
}

/**
 * Tags only ever get added (GHL keeps old ones), so they read as milestones a GHL workflow can trigger on:
 * outreach-approved, outreach-email-1 (…2, 3), outreach-clicked, outreach-replied, outreach-corrected,
 * outreach-unsubscribed, outreach-bounced, outreach-rejected. "emailed" is covered by the email-N tags.
 */
export function ghlTagsFor(c: GhlContact): string[] {
  const tags = ["outreach", `outreach-${c.org_kind.replace(/_/g, "-")}`];
  if (c.status && c.status !== "new" && c.status !== "emailed") tags.push(`outreach-${c.status}`);
  for (let n = 1; n <= (c.step ?? 0); n++) tags.push(`outreach-email-${n}`);
  if (c.clicked_at) tags.push("outreach-clicked");
  return tags;
}

/** Adds tags to the GHL contact with this email (creating it if missing). For callers that only know the address. */
export async function ghlTagEmail(apiKey: string | undefined, locationId: string | undefined, email: string, tags: string[]): Promise<void> {
  if (!apiKey || !locationId) return;
  const headers = { Authorization: `Bearer ${apiKey}`, Version: GHL_VERSION, "Content-Type": "application/json", Accept: "application/json" };
  try {
    const r = await fetch(`${GHL_BASE}/contacts/upsert`, { method: "POST", headers, body: JSON.stringify({ locationId, email }) });
    const j = (await r.json().catch(() => ({}))) as { contact?: { id?: string } };
    if (!r.ok || !j.contact?.id) { console.error("[outreach] GHL upsert failed", r.status, email); return; }
    const t = await fetch(`${GHL_BASE}/contacts/${j.contact.id}/tags`, { method: "POST", headers, body: JSON.stringify({ tags }) });
    if (!t.ok) console.error("[outreach] GHL tags failed", t.status, email);
  } catch (e) {
    console.error("[outreach] GHL tag failed", e);
  }
}

/** Null when GHL isn't configured: callers then skip the sync. */
export function ghlPushFor(apiKey: string | undefined, locationId: string | undefined, sleep: (ms: number) => Promise<void>): GhlPush | null {
  if (!apiKey || !locationId) return null;
  const ghl = (path: string, init: Record<string, unknown>) =>
    fetch(`${GHL_BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${apiKey}`, Version: GHL_VERSION, "Content-Type": "application/json", Accept: "application/json" },
    });

  const one = async (c: GhlContact, cf: ReturnType<typeof buildCustomFields>): Promise<boolean> => {
    const body = ghlContactBody(c, locationId);
    if (cf.length) body.customFields = cf;
    const r = await ghl("/contacts/upsert", { method: "POST", body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { contact?: { id?: string }; id?: string };
    if (!r.ok) { console.error("[outreach] GHL upsert failed", r.status, c.email); return false; }
    const id = j.contact?.id ?? j.id;
    if (id) {
      const t = await ghl(`/contacts/${id}/tags`, { method: "POST", body: JSON.stringify({ tags: ghlTagsFor(c) }) });
      if (!t.ok) console.error("[outreach] GHL tags failed", t.status, c.email);
    }
    return true;
  };

  return async (rows) => {
    const ids = await customFieldIds(ghl, locationId);
    let synced = 0, failed = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
      const started = Date.now();
      const results = await Promise.allSettled(rows.slice(i, i + BATCH).map((c) => one(c, buildCustomFields(ids, { title: c.role }))));
      for (const r of results) r.status === "fulfilled" && r.value ? synced++ : failed++;
      const wait = BATCH_MIN_MS - (Date.now() - started);
      if (i + BATCH < rows.length && wait > 0) await sleep(wait);
    }
    return { synced, failed };
  };
}
