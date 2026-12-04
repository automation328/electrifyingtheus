import { describe, it, expect } from "vitest";
import { SAMPLE_TEMPLATES } from "./outreach-samples";
import { templateErrors, renderOutreachEmail } from "../../api/_outreach-email";
import type { ListingFacts, OutreachContact } from "../../api/_outreach-types";

const contact = (over: Partial<OutreachContact> = {}): OutreachContact => ({
  id: "11111111-2222-3333-4444-555555555555", name: "Jane Doe", role: "EV lead", org: "Evergy", org_kind: "utility",
  email: "jane@evergy.example", state: "KS", utility_key: null, status: "approved", step: 0, last_sent_at: null, unsub_token: "a".repeat(36), ...over,
});
const settings = { dailyCap: 30, mailingAddress: "123 Example St, Atlanta, GA 30303", senderName: "Electrifying the US", replyTo: "team@example.com" };
const FACTS: [string, OutreachContact, ListingFacts][] = [
  ["listed utility", contact({ org: "Pacific Gas & Electric", utility_key: "pge", state: "CA" }), { kind: "utility", stateName: "California", programs: ["PG&E EV rebate", "PG&E charger program"], count: 2 }],
  ["unlisted utility", contact(), { kind: "state", stateName: "Kansas", programs: ["Kansas EV credit"], count: 3 }],
  ["state with nothing listed", contact({ name: "", org: "Wyoming Energy Office", org_kind: "state_office", state: "WY" }), { kind: "state", stateName: "Wyoming", programs: [], count: 0 }],
];

describe("sample templates", () => {
  it("has 1 visual-builder newsletter, 7 HTML designs and 5 plain-text emails, with unique names", () => {
    expect(SAMPLE_TEMPLATES.filter((t) => t.blocks)).toHaveLength(1);
    expect(SAMPLE_TEMPLATES.filter((t) => t.format === "html" && !t.blocks)).toHaveLength(7);
    expect(SAMPLE_TEMPLATES.filter((t) => t.format !== "html")).toHaveLength(5);
    expect(new Set(SAMPLE_TEMPLATES.map((t) => t.name)).size).toBe(13);
  });

  for (const t of SAMPLE_TEMPLATES) {
    it(`"${t.name}" is valid and renders for every kind of contact`, () => {
      expect(templateErrors(t)).toEqual([]);
      for (const [label, c, f] of FACTS) {
        const e = renderOutreachEmail(c, t.kind === "first" ? 1 : 2, f, settings, t);
        expect(e.subject, label).not.toMatch(/[{}]|undefined/);
        expect(e.text, label).not.toMatch(/[{}<>]|undefined/);
        expect(e.html, label).toContain("Unsubscribe");
        expect(e.html, label).not.toMatch(/\{[a-z_.]+\}|undefined/);
        if (t.format === "html") expect(t.body).not.toMatch(/<style/i); // stripped by the cleaner; inline styles only
        // Copy that reads wrong for some contacts: "0 programs", "1 programs", a colon with nothing after it.
        expect(`${e.subject}\n${e.text}`, label).not.toMatch(/\b[01] programs\b/);
        expect(e.text, label).not.toMatch(/:\n\n(?![•✓])/);
        // Only the adaptive subject may talk about "listing": unlisted contacts have none.
        if (f.kind !== "utility") expect(e.subject, label).not.toMatch(/'s (EV )?listing/i);
      }
    });
  }

  it("keeps table cells apart in the plain-text part", async () => {
    const { htmlToText } = await import("../../api/_outreach-email");
    expect(htmlToText("<table><tr><td>✓</td><td>Program names</td></tr></table>")).toContain("✓ Program names");
  });
});
