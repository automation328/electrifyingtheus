import { describe, it, expect } from "vitest";
import { listingFactsFor } from "./outreach-listing";
import { incentivesFor, utilityIncentivesFor, UTILITY_INCENTIVES, type CatKey } from "@/data/incentives";

const CATS: CatKey[] = ["vehicle", "charging", "electricity", "perks"];
const total = (st: string) => CATS.reduce((n, c) => n + incentivesFor(st, c).length, 0) + utilityIncentivesFor(st).length;

describe("listingFactsFor", () => {
  it("names a listed utility's own programs", () => {
    const f = listingFactsFor({ state: "CA", utility_key: "pge", org_kind: "utility" });
    // PG&E programs live in both the utility table and California's state categories.
    const pge = [...(UTILITY_INCENTIVES.CA ?? []), ...(["vehicle", "charging", "electricity", "perks"] as const).flatMap((c) => incentivesFor("CA", c))]
      .filter((i) => i.utility === "pge").map((i) => i.name);
    expect(f?.kind).toBe("utility");
    expect(f?.programs.length).toBeGreaterThan(0);
    expect(f?.programs.length).toBeLessThanOrEqual(3);
    for (const p of f!.programs) expect(pge).toContain(p);
    expect(f?.stateName).toBe("California");
  });

  it("falls back to the state's programs for an unlisted utility", () => {
    const f = listingFactsFor({ state: "OH", utility_key: null, org_kind: "utility" });
    expect(f?.kind).toBe("state");
    expect(f?.count).toBe(total("OH"));
    expect(f?.programs.length).toBeLessThanOrEqual(3);
    expect(f?.stateName).toBe("Ohio");
  });

  it("has nothing to say without a state", () => {
    expect(listingFactsFor({ state: null, utility_key: null, org_kind: "clean_cities" })).toBeNull();
    expect(listingFactsFor({ state: "ZZ", utility_key: null, org_kind: "clean_cities" })).toBeNull();
  });
});

describe("utilities listed only in the state tables", () => {
  it("treats LADWP as listed (its programs sit under California's state categories)", () => {
    const f = listingFactsFor({ state: "CA", utility_key: "ladwp", org_kind: "utility" })!;
    expect(f.kind).toBe("utility");
    expect(f.programs.length).toBeGreaterThan(0);
  });
});
