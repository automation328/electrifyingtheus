import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  parseNrelUtilities, parseStations, parseOverpassDealers, findInboxes, searchContacts, type SearchDeps,
} from "./_outreach-search";

const cleanCitiesHtml = readFileSync(resolve(process.cwd(), "api/__fixtures__/outreach/clean-cities-contacts.html"), "utf8");

describe("parseNrelUtilities", () => {
  it("lists each utility serving the address", () => {
    const r = parseNrelUtilities({ outputs: { utility_name: "Evergy Kansas Central|City of Wichita" } }, "Wichita", "KS");
    expect(r.map((x) => x.org)).toEqual(["Evergy Kansas Central", "City of Wichita"]);
    expect(r[0]).toMatchObject({ source: "utilities", org_kind: "utility", email: null, city: "Wichita", state: "KS" });
    expect(r[0].source_url).toMatch(/^https:\/\//);
  });

  it("returns nothing for an empty or error answer", () => {
    expect(parseNrelUtilities({ outputs: { utility_name: "no data" } }, "X", "KS")).toEqual([]);
    expect(parseNrelUtilities({ errors: ["bad"] }, "X", "KS")).toEqual([]);
  });
});

describe("parseStations", () => {
  const st = (id: number, name: string, over: Record<string, unknown> = {}) =>
    ({ id, station_name: name, city: "Wichita", state: "KS", station_phone: "316-555-0100", ev_network: "ChargePoint Network", ...over });

  it("groups stations by host name and counts them", () => {
    const r = parseStations({ fuel_stations: [st(1, "Wichita Art Museum"), st(2, "wichita art museum"), st(3, "Hyatt Regency")] }, "KS");
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ source: "chargers", org: "Wichita Art Museum", phone: "316-555-0100", email: null, city: "Wichita" });
    expect(r[0].note).toBe("2 stations · ChargePoint Network");
    expect(r[0].source_url).toBe("https://afdc.energy.gov/stations#/station/1");
  });
});

describe("parseOverpassDealers", () => {
  it("labels a dealer with its own state when the radius crosses a state line", () => {
    const r = parseOverpassDealers({ elements: [
      { type: "node", id: 9, tags: { shop: "car", name: "KCK Motors", "addr:state": "ks" } },
      { type: "node", id: 10, tags: { shop: "car", name: "KCMO Motors", "addr:state": "Missouri" } },
    ] }, "Kansas City", "MO");
    expect(r.map((x) => [x.org, x.state])).toEqual([["KCK Motors", "KS"], ["KCMO Motors", "MO"]]);
  });

  it("keeps named car dealers, with EV brands first", () => {
    const r = parseOverpassDealers({
      elements: [
        { type: "node", id: 1, tags: { shop: "car", name: "Joe's Ford", website: "https://joesford.example", phone: "+1 316 555 0101" } },
        { type: "way", id: 2, tags: { shop: "car", name: "Tesla Wichita", brand: "Tesla", "contact:email": "Wichita@Tesla.example" } },
        { type: "node", id: 3, tags: { shop: "car" } },
      ],
    }, "Wichita", "KS");
    expect(r.map((x) => x.org)).toEqual(["Tesla Wichita", "Joe's Ford"]);
    expect(r[0]).toMatchObject({ source: "dealers", org_kind: "dealer", email: "wichita@tesla.example", note: "EV brand" });
    expect(r[1]).toMatchObject({ website: "https://joesford.example/", phone: "+1 316 555 0101", email: null });
    expect(r[1].source_url).toBe("https://www.openstreetmap.org/node/1");
  });
});

describe("findInboxes", () => {
  it("collects mailto addresses and the site's contact page", () => {
    const html = `<a href="mailto:Info@Ex.com?subject=hi">x</a> <a href="mailto:info@ex.com">y</a>
      <a href="/about">About</a> <a href="/contact-us">Contact us</a> <a href="https://other.com/contact">elsewhere</a>`;
    expect(findInboxes(html, "https://ex.com/")).toEqual({ emails: ["info@ex.com"], contactUrl: "https://ex.com/contact-us" });
  });

  it("finds no contact page on another site", () => {
    expect(findInboxes(`<a href="https://other.com/contact">c</a>`, "https://ex.com/").contactUrl).toBeNull();
  });
});

describe("searchContacts", () => {
  const deps = (over: Partial<SearchDeps> = {}): SearchDeps => ({
    nrelKey: "k",
    fetchPage: vi.fn(async () => cleanCitiesHtml),
    fetchJson: vi.fn(async (url: string) => {
      if (url.includes("utility_rates")) return { outputs: { utility_name: "Evergy" } };
      if (url.includes("alt-fuel-stations")) return { fuel_stations: [{ id: 9, station_name: "City Hall", city: "Kansas City", state: "KS" }] };
      if (url.includes("nominatim")) return [{ lat: "39.1", lon: "-94.6", boundingbox: ["39.0", "39.2", "-94.8", "-94.5"] }];
      if (url.includes("overpass")) return { elements: [{ type: "node", id: 5, tags: { shop: "car", name: "Rivian KC", brand: "Rivian" } }] };
      return {};
    }),
    ...over,
  });

  it("filters Clean Cities to the state and runs every chosen source", async () => {
    const d = deps();
    const r = await searchContacts({ state: "KS", city: "Kansas City", sources: ["clean-cities", "utilities", "chargers", "dealers"] }, d);
    expect(r.errors).toEqual([]);
    expect(r.results.filter((x) => x.source === "clean-cities").every((x) => x.state === "KS")).toBe(true);
    expect(r.results.some((x) => x.email === "drew@metroenergy.org")).toBe(true);
    expect(r.results.map((x) => x.source)).toEqual(expect.arrayContaining(["utilities", "chargers", "dealers"]));
    const urls = vi.mocked(d.fetchJson).mock.calls.map(([u]) => u);
    // alt-fuel-stations ignores "city": search 15 miles around the geocoded city instead.
    expect(urls.find((u) => u.includes("alt-fuel-stations"))).toMatch(/nearest\.json\?.*latitude=39\.1&longitude=-94\.6&radius=15/);
    expect(urls.find((u) => u.includes("overpass"))).toContain(encodeURIComponent("(38.8826,-94.8801,39.3174,-94.3199)"));
    // NREL's utility_rates dropped "address": geocode the city once, reuse it for utilities and dealers.
    expect(urls.find((u) => u.includes("utility_rates"))).toMatch(/lat=39\.1&lon=-94\.6/);
    expect(urls.filter((u) => u.includes("nominatim"))).toHaveLength(1);
  });

  it("searches chargers statewide when no city is given", async () => {
    const d = deps();
    await searchContacts({ state: "KS", city: "", sources: ["chargers"] }, d);
    const [url] = vi.mocked(d.fetchJson).mock.calls.map(([u]) => u);
    expect(url).toMatch(/alt-fuel-stations\/v1\.json\?.*state=KS/);
  });

  it("says which sources need a city instead of guessing", async () => {
    const r = await searchContacts({ state: "KS", city: "", sources: ["utilities", "dealers", "chargers"] }, deps());
    expect(r.errors).toEqual([
      { source: "utilities", error: "Enter a city to find its utility." },
      { source: "dealers", error: "Enter a city to find dealers." },
    ]);
    expect(r.results.every((x) => x.source === "chargers")).toBe(true);
  });

  it("reports a failing source and still returns the others", async () => {
    const d = deps({ fetchJson: vi.fn(async (url: string) => { if (url.includes("utility_rates")) throw new Error("503");
      if (url.includes("nominatim")) return [{ lat: "37.7", lon: "-97.3", boundingbox: ["37", "38", "-98", "-97"] }];
      return { fuel_stations: [] }; }) });
    const r = await searchContacts({ state: "KS", city: "Wichita", sources: ["utilities", "chargers"] }, d);
    expect(r.errors).toEqual([{ source: "utilities", error: "503" }]);
  });

  it("needs the NREL key for utilities and chargers", async () => {
    const r = await searchContacts({ state: "KS", city: "Wichita", sources: ["utilities"] }, deps({ nrelKey: "" }));
    expect(r.errors[0].error).toMatch(/NREL_API_KEY/);
  });
});

describe("review fixes", () => {
  it("keeps only http(s) websites from OSM, adding https:// to bare hosts", () => {
    const r = parseOverpassDealers({ elements: [
      { type: "node", id: 1, tags: { name: "Evil", website: "javascript:alert(1)" } },
      { type: "node", id: 2, tags: { name: "Bare", website: "example.com/shop" } },
      { type: "node", id: 3, tags: { name: "Ok", website: "https://ok.example" } },
    ] }, "Austin", "TX");
    expect(r.map((x) => x.website)).toEqual([null, "https://example.com/shop", "https://ok.example/"]);
  });

  it("survives a malformed %-escape in a mailto", () => {
    const html = '<a href="mailto:50%off@x.com">a</a><a href="mailto:good@example.org">b</a>';
    expect(findInboxes(html, "https://x.example/").emails).toContain("good@example.org");
  });

  it("labels a charger with its own state across a state line", () => {
    const r = parseStations({ fuel_stations: [{ id: 9, station_name: "Border Plaza", city: "Texarkana", state: "AR" }] }, "TX");
    expect(r[0].state).toBe("AR");
  });
});

describe("search radius", () => {
  it("uses the chosen radius for chargers and for the dealer search box", async () => {
    const urls: string[] = [];
    const d: SearchDeps = { nrelKey: "k", fetchPage: vi.fn(async () => ""), fetchJson: vi.fn(async (url: string) => { urls.push(url);
      if (url.includes("nominatim")) return [{ lat: "40", lon: "-100", boundingbox: ["39.99", "40.01", "-100.01", "-99.99"] }];
      if (url.includes("overpass")) return { elements: [] };
      return { fuel_stations: [] }; }) };
    await searchContacts({ state: "KS", city: "Hays", radius: 25, sources: ["chargers", "dealers"] }, d);
    expect(urls.find((u) => u.includes("nearest.json"))).toContain("radius=25");
    // 25 miles is about 0.362° of latitude: the box spans the radius, not just the town's outline.
    const q = decodeURIComponent(urls.find((u) => u.includes("overpass"))!);
    expect(q).toMatch(/\(39\.63\d*,-100\.4\d*,40\.36\d*,-99\.5\d*\)/);
  });
});
