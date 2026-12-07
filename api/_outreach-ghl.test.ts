import { describe, it, expect, vi, afterEach } from "vitest";
import { ghlContactBody, ghlPushFor, ghlTagsFor } from "./_outreach-ghl";
import { resetCustomFieldCache } from "./_ghl-fields";
import type { ContactInput } from "./_outreach-types";

const c = (over: Partial<ContactInput> = {}): ContactInput => ({
  name: "Ana Maria Lopez", role: "EV Program Manager", org: "Evergy", org_kind: "clean_cities", email: "ana@evergy.example",
  state: "KS", source: "search:utilities", source_url: "https://evergy.example/ev", phone: null, ...over,
});

afterEach(() => { vi.unstubAllGlobals(); resetCustomFieldCache(); });

describe("outreach → GHL", () => {
  it("maps a contact without sending blanks or tags in the upsert", () => {
    const body = ghlContactBody(c(), "loc");
    expect(body).toEqual({ locationId: "loc", source: "Outreach (search:utilities)", name: "Ana Maria Lopez", firstName: "Ana", lastName: "Maria Lopez",
      email: "ana@evergy.example", companyName: "Evergy", state: "KS" });
    expect(ghlContactBody(c({ name: "", state: null }), "loc")).not.toHaveProperty("firstName");
    expect(ghlTagsFor(c())).toEqual(["outreach", "outreach-clean-cities"]);
    expect(ghlTagsFor({ ...c(), status: "emailed", step: 2, clicked_at: "2026-12-08T00:00:00Z" }))
      .toEqual(["outreach", "outreach-clean-cities", "outreach-email-1", "outreach-email-2", "outreach-clicked"]);
    expect(ghlTagsFor({ ...c(), status: "unsubscribed", step: 1 })).toContain("outreach-unsubscribed");
  });

  it("is off without a key or location", () => {
    expect(ghlPushFor(undefined, "loc", async () => {})).toBeNull();
    expect(ghlPushFor("k", "", async () => {})).toBeNull();
  });

  it("upserts then tags each contact, counting failures instead of throwing", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body?: string }) => {
      calls.push(url.replace("https://services.leadconnectorhq.com", ""));
      if (url.endsWith("/customFields")) return new Response(JSON.stringify({ customFields: [] }));
      if (url.endsWith("/contacts/upsert")) {
        const email = JSON.parse(init.body ?? "{}").email;
        return email === "bad@x.org" ? new Response("{}", { status: 422 }) : new Response(JSON.stringify({ contact: { id: "g1" } }));
      }
      return new Response("{}");
    }));
    const push = ghlPushFor("k", "loc", async () => {})!;
    expect(await push([c(), c({ email: "bad@x.org" })])).toEqual({ synced: 1, failed: 1 });
    expect(calls.filter((u) => u === "/contacts/g1/tags")).toHaveLength(1);
  });
});
