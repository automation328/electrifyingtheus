// Find outreach contacts by city and state, from four public sources.
// Spec: docs/superpowers/specs/2026-12-03-outreach-design.md (addendum "find contacts").
//
//   clean-cities  DOE coordinator directory, filtered to the state (has emails)
//   utilities     NREL Utility Rates API: who serves "City, ST" (no emails)
//   chargers      NREL Alt Fuel Stations API, grouped by host (no emails)
//   dealers       OpenStreetMap: Nominatim geocodes the city, Overpass lists shop=car
//
// Results are only suggestions: one becomes a contact when an editor imports it
// (with an email) — see handleOutreach "search" / "find-inbox" / "import-rows".
// Parsers are pure and unit-tested (api/_outreach-search.test.ts).

import type { OrgKind } from "./_outreach-types.js";
import { normalizeEmail } from "./_outreach.js";
import { SOURCES, parseCleanCities, safeDecode } from "./_outreach-sources.js";

/** An http(s) URL or null. Bare hosts get https://; javascript:, data: etc. are dropped (OSM is publicly editable). */
export const cleanUrl = (v: unknown): string | null => {
  const x = String(v ?? "").trim();
  if (!x) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(x) ? x : `https://${x}`);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
};

export type SearchSource = "clean-cities" | "utilities" | "chargers" | "dealers";
export const SEARCH_SOURCES: SearchSource[] = ["clean-cities", "utilities", "chargers", "dealers"];

export interface SearchResult {
  source: SearchSource;
  org: string;
  org_kind: OrgKind;
  name: string;
  role: string;
  email: string | null;
  website: string | null;
  phone: string | null;
  city: string | null;
  state: string;
  /** The public page or record the result came from. */
  source_url: string;
  note?: string;
}

export interface SearchDeps {
  nrelKey: string;
  /** Robots-aware HTML fetch (fetchSourcePage). */
  fetchPage(url: string): Promise<string>;
  /** JSON API fetch. */
  fetchJson(url: string): Promise<unknown>;
}

const MAX = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const cleanEmail = (v: unknown) => {
  const e = typeof v === "string" ? normalizeEmail(v) : "";
  return EMAIL.test(e) ? e : null;
};
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const result = (r: Omit<SearchResult, "name" | "role"> & Partial<Pick<SearchResult, "name" | "role">>): SearchResult =>
  ({ name: "", role: "", ...r });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export function parseNrelUtilities(json: Json, city: string, state: string): SearchResult[] {
  const names = s(json?.outputs?.utility_name);
  if (!names || /^no data$/i.test(names)) return [];
  return names.split("|").map((n) => n.trim()).filter(Boolean).slice(0, MAX).map((org) => result({
    source: "utilities", org, org_kind: "utility", email: null, website: null, phone: null, city, state,
    source_url: "https://developer.nlr.gov/docs/electricity/utility-rates-v3/",
  }));
}

export function parseStations(json: Json, state: string): SearchResult[] {
  const groups = new Map<string, { first: Json; n: number }>();
  for (const st of Array.isArray(json?.fuel_stations) ? json.fuel_stations : []) {
    const name = s(st?.station_name);
    if (!name) continue;
    const key = `${s(st?.state).toUpperCase()}|${name.toLowerCase()}`;
    const g = groups.get(key);
    if (g) g.n++; else groups.set(key, { first: st, n: 1 });
  }
  return [...groups.values()].slice(0, MAX).map(({ first, n }) => result({
    source: "chargers", org: s(first.station_name), org_kind: "other", email: null, website: null,
    // A city search's radius can cross a state line: use the station's own state.
    phone: s(first.station_phone) || null, city: s(first.city) || null,
    state: /^[A-Z]{2}$/.test(s(first.state).toUpperCase()) ? s(first.state).toUpperCase() : state,
    source_url: `https://afdc.energy.gov/stations#/station/${encodeURIComponent(String(first.id))}`,
    note: [`${n} station${n === 1 ? "" : "s"}`, s(first.ev_network)].filter(Boolean).join(" · "),
  }));
}

const EV_BRANDS = /\b(tesla|rivian|lucid|polestar|fisker|vinfast|scout)\b/i;
export function parseOverpassDealers(json: Json, city: string, state: string): SearchResult[] {
  const out: SearchResult[] = [];
  for (const el of Array.isArray(json?.elements) ? json.elements : []) {
    const t = el?.tags ?? {};
    const org = s(t.name);
    if (!org) continue;
    const ev = EV_BRANDS.test(`${s(t.brand)} ${org}`);
    out.push(result({
      source: "dealers", org, org_kind: "dealer",
      email: cleanEmail(t.email ?? t["contact:email"]),
      website: cleanUrl(t.website ?? t["contact:website"]),
      phone: s(t.phone ?? t["contact:phone"]) || null,
      // A radius can cross a state line: trust the dealer's own 2-letter state when it has one.
      city: s(t["addr:city"]) || city, state: /^[A-Za-z]{2}$/.test(s(t["addr:state"])) ? s(t["addr:state"]).toUpperCase() : state,
      source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      ...(ev ? { note: "EV brand" } : {}),
    }));
  }
  return out.sort((a, b) => Number(!!b.note) - Number(!!a.note)).slice(0, MAX);
}

/** Every mailto on a page, plus the first same-site link that looks like a contact page. */
export function findInboxes(html: string, pageUrl: string): { emails: string[]; contactUrl: string | null } {
  const emails = new Set<string>();
  let contactUrl: string | null = null;
  const host = new URL(pageUrl).host;
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].trim();
    if (/^mailto:/i.test(href)) {
      const e = cleanEmail(safeDecode(href.replace(/^mailto:/i, "").split("?")[0]));
      if (e) emails.add(e);
      continue;
    }
    if (contactUrl || !/contact/i.test(`${href} ${m[2]}`)) continue;
    try {
      const u = new URL(href, pageUrl);
      if (u.host === host && /^https?:$/.test(u.protocol)) contactUrl = u.href;
    } catch { /* not a URL */ }
  }
  return { emails: [...emails].slice(0, 5), contactUrl };
}

// NREL retired developer.nrel.gov in 2026; see api/stations.ts.
const NREL = "https://developer.nlr.gov/api";

export async function searchContacts(
  q: { state: string; city: string; sources: SearchSource[]; radius?: number },
  d: SearchDeps,
): Promise<{ results: SearchResult[]; errors: { source: SearchSource; error: string }[] }> {
  const { state, city } = q;
  const radius = Math.min(100, Math.max(1, Math.round(q.radius ?? 15)));
  const enc = encodeURIComponent;
  // One Nominatim lookup per search (their policy: max 1 request/second), shared by utilities and dealers.
  let geo: Promise<{ lat: string; lon: string; bb: string[] }> | null = null;
  const locate = () => (geo ??= (async () => {
    const r = (await d.fetchJson(`https://nominatim.openstreetmap.org/search?format=json&limit=1&country=us&state=${enc(state)}&city=${enc(city)}`)) as Json;
    const hit = Array.isArray(r) ? r[0] : null;
    if (!hit?.lat || !Array.isArray(hit.boundingbox) || hit.boundingbox.length !== 4) throw new Error(`Couldn't find ${city}, ${state} on the map.`);
    return { lat: String(hit.lat), lon: String(hit.lon), bb: hit.boundingbox.map(String) };
  })());
  const run: Record<SearchSource, () => Promise<SearchResult[]>> = {
    "clean-cities": async () => {
      const url = SOURCES["clean-cities"].listUrl;
      return parseCleanCities(await d.fetchPage(url), url).filter((c) => c.state === state).map((c) => result({
        source: "clean-cities", org: c.org, org_kind: c.org_kind, name: c.name, role: c.role, email: c.email,
        website: null, phone: null, city: null, state, source_url: c.source_url,
      }));
    },
    utilities: async () => {
      if (!city) throw new Error("Enter a city to find its utility.");
      if (!d.nrelKey) throw new Error("NREL_API_KEY is not set.");
      const { lat, lon } = await locate(); // utility_rates v3 no longer accepts "address"
      return parseNrelUtilities(await d.fetchJson(`${NREL}/utility_rates/v3.json?api_key=${enc(d.nrelKey)}&lat=${enc(lat)}&lon=${enc(lon)}`), city, state);
    },
    chargers: async () => {
      if (!d.nrelKey) throw new Error("NREL_API_KEY is not set.");
      const base = `${NREL}/alt-fuel-stations/v1`;
      const common = `api_key=${enc(d.nrelKey)}&fuel_type=ELEC&status=E&limit=${MAX}`;
      // The API has no city filter: with a city, search the chosen radius around it.
      const url = city
        ? await locate().then(({ lat, lon }) => `${base}/nearest.json?${common}&latitude=${enc(lat)}&longitude=${enc(lon)}&radius=${radius}`)
        : `${base}.json?${common}&state=${enc(state)}`;
      return parseStations(await d.fetchJson(url), state);
    },
    dealers: async () => {
      if (!city) throw new Error("Enter a city to find dealers.");
      // A box of the chosen radius around the city centre (1° latitude ≈ 69 miles).
      const { lat, lon } = await locate();
      const la = Number(lat), lo = Number(lon);
      const dLat = radius / 69, dLon = radius / (69 * Math.cos((la * Math.PI) / 180));
      const [south, north, west, east] = [la - dLat, la + dLat, lo - dLon, lo + dLon].map((x) => x.toFixed(4));
      const query = `[out:json][timeout:25];nwr["shop"="car"](${south},${west},${north},${east});out center tags ${MAX};`;
      return parseOverpassDealers(await d.fetchJson(`https://overpass-api.de/api/interpreter?data=${enc(query)}`), city, state);
    },
  };

  const results: SearchResult[] = [];
  const errors: { source: SearchSource; error: string }[] = [];
  await Promise.all(q.sources.map(async (src) => {
    try {
      results.push(...(await run[src]()));
    } catch (e) {
      errors.push({ source: src, error: e instanceof Error ? e.message : String(e) });
    }
  }));
  // Stable order: by source as listed, then as each source returned them.
  results.sort((a, b) => SEARCH_SOURCES.indexOf(a.source) - SEARCH_SOURCES.indexOf(b.source));
  errors.sort((a, b) => q.sources.indexOf(a.source) - q.sources.indexOf(b.source));
  return { results, errors };
}
