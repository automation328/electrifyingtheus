// The two public outreach actions, called from api/lead.ts:
//  - unsubscribe by token (the link in every outreach email);
//  - mark a contact "corrected" when their listing-correction form arrives.
// Both take the service-role client and never reveal whether a token or contact
// exists. unsubscribeByToken throws on a database error, so the caller can say
// "try again" instead of claiming an unsubscribe that wasn't saved.

import { normalizeEmail } from "./_outreach.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 18 random bytes as hex — what migration 0035 generates. */
export const isUnsubToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{36}$/.test(t);

/** Returns the unsubscribed address, or null when no contact matched (the HTTP answer is the same either way). Throws on a DB error. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function unsubscribeByToken(db: any, token: string): Promise<string | null> {
  const must = (r: { error?: { message: string } | null }) => { if (r?.error) throw new Error(r.error.message); };
  const found = await db.from("outreach_contacts").select("id,email").eq("unsub_token", token).maybeSingle();
  must(found);
  if (!found.data) return null;
  // Suppression first: it's what every send checks, and it outlives the contact row.
  must(await db.from("outreach_suppressions").upsert({ email: normalizeEmail(found.data.email), reason: "unsubscribed" }, { onConflict: "email", ignoreDuplicates: true }));
  must(await db.from("outreach_contacts").update({ status: "unsubscribed", updated_at: new Date().toISOString() }).eq("id", found.data.id));
  return normalizeEmail(found.data.email);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function markCorrected(db: any, contactId: unknown, email: string): Promise<boolean> {
  if (typeof contactId !== "string" || !UUID.test(contactId)) return false;
  try {
    const { data } = await db.from("outreach_contacts").select("id,email,status").eq("id", contactId).maybeSingle();
    // Only the person we emailed can move their own row, and never out of unsubscribed/bounced.
    if (!data || normalizeEmail(data.email) !== normalizeEmail(email)) return false;
    if (data.status === "unsubscribed" || data.status === "bounced") return false;
    await db.from("outreach_contacts").update({ status: "corrected", updated_at: new Date().toISOString() }).eq("id", contactId);
    return true;
  } catch (e) {
    console.error("[outreach] markCorrected failed:", e);
    return false;
  }
}
