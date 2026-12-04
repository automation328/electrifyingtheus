// Where outreach contacts come from. Public pages only, robots.txt respected,
// every contact keeps the URL it was found on, and no address is ever guessed:
// a row without a published email is dropped.
//
// Sources:
//  - "clean-cities": DOE's Clean Cities coordinator directory (server-rendered,
//    names + emails public, no robots.txt restriction).
//  - "page": one public page an editor pastes (a utility's EV program page);
//    only EV / transportation / program inboxes on it are kept.
// NASEO's state energy office directory was considered and dropped: its staff
// emails sit behind a member login.

import { normalizeEmail } from "./_outreach.js";
import type { ContactInput } from "./_outreach-types.js";

export type SourceId = "clean-cities";
export const SOURCES: Record<SourceId, { label: string; listUrl: string }> = {
  "clean-cities": { label: "Clean Cities coordinators (DOE)", listUrl: "https://cleancities.energy.gov/coalitions/contacts/" },
};

export const USER_AGENT = "ElectrifyingTheUS-Outreach/1.0 (+https://electrifyingtheus.com)";

const STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
  louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
  "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND",
  ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "puerto rico": "PR",
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const textOf = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
/** decodeURIComponent that returns the input on a malformed escape ("50%off@x.com") instead of throwing. */
export const safeDecode = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };
const mailtoAddress = (href: string) => normalizeEmail(safeDecode(href.replace(/^mailto:/i, "").split("?")[0]));

/** DOE Clean Cities contacts page → one row per coordinator (first listed state). */
export function parseCleanCities(html: string, pageUrl: string): ContactInput[] {
  const rows: ContactInput[] = [];
  for (const block of html.split(/<div class="contact\b/).slice(1)) {
    const person = /<a href="(mailto:[^"]+)">([\s\S]*?)<\/a>/i.exec(block);
    const coalition = /<h5>\s*<a [^>]*>([\s\S]*?)<\/a>\s*<\/h5>/i.exec(block);
    const states = /<em>State:<\/em>([\s\S]*?)<br/i.exec(block);
    if (!person || !coalition || !states) continue;
    const email = mailtoAddress(person[1]);
    const firstState = textOf(states[1]).split(",")[0].trim().toLowerCase();
    const state = STATE_CODES[firstState];
    if (!EMAIL.test(email) || !state) continue;
    // "Melisa Gonzales-Rosas (acting)" → keep the name, drop the note.
    const name = textOf(person[2]).replace(/\s*\([^)]*\)\s*$/, "");
    rows.push({
      name, role: "Clean Cities coordinator", org: textOf(coalition[1]), org_kind: "clean_cities",
      email, state, source: "clean-cities", source_url: pageUrl,
    });
  }
  return rows;
}

const PROGRAM_HINT = /\bev\b|ev[-_.]?program|electric[-\s]?vehicle|transportation|electrif|charg|program/i;

/** A utility's EV page → its published EV / transportation / program inboxes. */
export function extractProgramContact(html: string, pageUrl: string, org: string, state: string): ContactInput[] {
  const seen = new Set<string>();
  const rows: ContactInput[] = [];
  for (const m of html.matchAll(/<a [^>]*href="(mailto:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const email = mailtoAddress(m[1]);
    const label = textOf(m[2]);
    if (!EMAIL.test(email) || seen.has(email)) continue;
    if (!PROGRAM_HINT.test(email.split("@")[0]) && !PROGRAM_HINT.test(label)) continue;
    seen.add(email);
    rows.push({ name: "", role: label.slice(0, 120), org, org_kind: "utility", email, state, source: "page", source_url: pageUrl });
  }
  return rows;
}

/** Drop suppressed and already-known addresses, and case duplicates within the batch. */
export function dedupeInputs(rows: ContactInput[], existing: Set<string>, suppressed: Set<string>): { fresh: ContactInput[]; skipped: number } {
  const taken = new Set<string>();
  const fresh: ContactInput[] = [];
  let skipped = 0;
  for (const r of rows) {
    const email = normalizeEmail(r.email);
    if (suppressed.has(email) || existing.has(email) || taken.has(email)) { skipped++; continue; }
    taken.add(email);
    fresh.push({ ...r, email });
  }
  return { fresh, skipped };
}

/** Minimal robots.txt check: the "User-agent: *" group's Disallow prefixes. */
export function robotsAllows(robots: string, path: string): boolean {
  let inStar = false;
  let sawRule = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [, key, value] = m;
    if (key.toLowerCase() === "user-agent") {
      if (sawRule) { inStar = false; sawRule = false; }
      if (value.trim() === "*") inStar = true;
      continue;
    }
    sawRule = true;
    if (inStar && key.toLowerCase() === "disallow" && value && path.startsWith(value.trim())) return false;
  }
  return true;
}

/** Fetch a public page as our named bot, refusing paths robots.txt disallows. */
export async function fetchSourcePage(url: string): Promise<string> {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad_url");
  const get = (target: string) => fetch(target, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
  const robots = await get(`${u.origin}/robots.txt`).then((r) => (r.ok ? r.text() : ""), () => "");
  if (!robotsAllows(robots, u.pathname)) throw new Error("robots_disallowed");
  const r = await get(url);
  if (!r.ok) throw new Error(`http_${r.status}`);
  return r.text();
}

/** JSON from a public API (NREL, Nominatim, Overpass). Identifies us per their usage policies. */
export async function fetchSourceJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(45_000) }); // Overpass can take ~40s when busy
  if (!r.ok) throw new Error(`http_${r.status}`);
  return r.json();
}
