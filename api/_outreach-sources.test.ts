import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCleanCities, extractProgramContact, dedupeInputs, robotsAllows, SOURCES } from "./_outreach-sources";
import type { ContactInput } from "./_outreach-types";

const fixture = (f: string) => readFileSync(resolve(process.cwd(), "api/__fixtures__/outreach", f), "utf-8");
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/;

describe("parseCleanCities", () => {
  const url = "https://cleancities.energy.gov/coalitions/contacts/";
  const rows = parseCleanCities(fixture("clean-cities-contacts.html"), url);

  it("finds every coordinator block in the sample", () => {
    expect(rows.length).toBe(4);
  });

  it("gives every row an email, a 2-letter state, its source and the coordinator kind", () => {
    for (const r of rows) {
      expect(r.email).toMatch(EMAIL);
      expect(r.state).toMatch(/^[A-Z]{2}$/);
      expect(r.source_url).toBe(url);
      expect(r.source).toBe("clean-cities");
      expect(r.org_kind).toBe("clean_cities");
      expect(r.org.length).toBeGreaterThan(3);
    }
  });

  it("reads name, coalition and first state of a known coordinator", () => {
    const drew = rows.find((r) => r.email === "drew@metroenergy.org");
    expect(drew).toMatchObject({ name: "Drew Arends", org: "Kansas City Regional Clean Cities Coalition", state: "KS" });
  });

  it("drops the site's technical-support inbox", () => {
    expect(rows.some((r) => r.email.includes("technicalresponse"))).toBe(false);
  });
});

describe("extractProgramContact", () => {
  const html = `<p>Questions? <a href="mailto:EVPrograms@util.com">EV team</a></p>
    <p>Media: <a href="mailto:press@util.com">Press office</a></p>
    <p><a href="mailto:transportation@util.com?subject=Hi">Transportation electrification</a></p>`;

  it("keeps only EV / transportation / program inboxes", () => {
    const rows = extractProgramContact(html, "https://util.com/ev", "Util Co", "OH");
    expect(rows.map((r) => r.email)).toEqual(["evprograms@util.com", "transportation@util.com"]);
    expect(rows[0]).toMatchObject({ org: "Util Co", state: "OH", org_kind: "utility", source: "page", source_url: "https://util.com/ev", name: "" });
  });

  it("finds nothing when the page has no matching address", () => {
    expect(extractProgramContact("<p>no email here</p>", "https://u.com", "U", "OH")).toEqual([]);
  });
});

describe("dedupeInputs", () => {
  const row = (email: string): ContactInput => ({ name: "", role: "", org: "O", org_kind: "other", email, state: "OH", source: "page", source_url: "https://x" });

  it("skips suppressed emails on import", () => {
    const r = dedupeInputs([row("A@x.org")], new Set(), new Set(["a@x.org"]));
    expect(r).toEqual({ fresh: [], skipped: 1 });
  });

  it("skips existing contacts and collapses case-variant duplicates", () => {
    const r = dedupeInputs([row("b@x.org"), row("C@x.org"), row("c@X.org")], new Set(["b@x.org"]), new Set());
    expect(r.skipped).toBe(2);
    expect(r.fresh.map((x) => x.email)).toEqual(["c@x.org"]);
  });
});

describe("robotsAllows", () => {
  const robots = "User-agent: *\nDisallow: /private\n\nUser-agent: Googlebot\nDisallow: /";
  it("applies the * group to our path", () => {
    expect(robotsAllows(robots, "/coalitions/contacts/")).toBe(true);
    expect(robotsAllows(robots, "/private/list")).toBe(false);
  });
  it("allows when there is no robots.txt", () => {
    expect(robotsAllows("", "/anything")).toBe(true);
  });
});

it("lists only sources we may use", () => {
  expect(Object.keys(SOURCES)).toEqual(["clean-cities"]);
});
