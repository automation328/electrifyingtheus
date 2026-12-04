// What the site lists for an outreach contact, for the "verify your listing"
// email. Computed in the browser because the server can't import
// src/data/incentives.ts (it uses @/ aliases). CMS overrides are already merged
// into these tables at boot (lib/content-hydrate.ts), so editors' changes count.

import { incentivesFor, utilityIncentivesFor, STATE_NAMES, type CatKey } from "@/data/incentives";
import type { ListingFacts, OutreachContact } from "../../api/_outreach-types";

const CATS: CatKey[] = ["vehicle", "charging", "electricity", "perks"];

export function listingFactsFor(c: Pick<OutreachContact, "state" | "utility_key" | "org_kind">): ListingFacts | null {
  const state = (c.state ?? "").toUpperCase();
  const stateName = STATE_NAMES[state];
  if (!stateName) return null;

  const stateProgs = CATS.flatMap((cat) => incentivesFor(state, cat));
  const utilityProgs = utilityIncentivesFor(state);
  const count = stateProgs.length + utilityProgs.length;

  // Some utilities (LADWP) are listed only inside the state categories, so look in both; dedupe by name.
  const own = c.utility_key
    ? [...new Map([...utilityProgs, ...stateProgs].filter((i) => i.utility === c.utility_key).map((i) => [i.name, i])).values()]
    : [];
  if (own.length) return { kind: "utility", stateName, programs: own.slice(0, 3).map((i) => i.name), count };
  return { kind: "state", stateName, programs: stateProgs.slice(0, 3).map((i) => i.name), count };
}
