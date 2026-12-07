import { describe, it, expect } from "vitest";
import { unsubscribeByToken, markCorrected, isUnsubToken } from "./_outreach-public";

/** Just enough of supabase-js for these two helpers, recording every write. */
function fakeDb(contacts: { id: string; email: string; unsub_token: string; status: string }[]) {
  const writes: { table: string; op: string; row: Record<string, unknown> }[] = [];
  const db = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq(col: string, v: unknown) { filters[col] = v; return q; },
        async maybeSingle() {
          const c = contacts.find((x) => Object.entries(filters).every(([k, v]) => (x as Record<string, unknown>)[k] === v));
          return { data: c ?? null, error: null };
        },
        upsert(row: Record<string, unknown>) { writes.push({ table, op: "upsert", row }); return Promise.resolve({ error: null }); },
        update(row: Record<string, unknown>) {
          return { eq: async (col: string, v: unknown) => {
            writes.push({ table, op: "update", row: { ...row, [col]: v } });
            for (const c of contacts) if ((c as Record<string, unknown>)[col] === v) Object.assign(c, row);
            return { error: null };
          } };
        },
      };
      return q;
    },
  };
  return { db, writes };
}

const TOKEN = "ab".repeat(18);

describe("isUnsubToken", () => {
  it("accepts exactly 36 lower-case hex characters", () => {
    expect(isUnsubToken(TOKEN)).toBe(true);
    expect(isUnsubToken("AB".repeat(18))).toBe(false);
    expect(isUnsubToken("ab".repeat(17))).toBe(false);
    expect(isUnsubToken(undefined)).toBe(false);
  });
});

describe("unsubscribeByToken", () => {
  it("suppresses the address and marks the contact unsubscribed", async () => {
    const { db, writes } = fakeDb([{ id: "c1", email: "Jane@X.org", unsub_token: TOKEN, status: "emailed" }]);
    await unsubscribeByToken(db, TOKEN);
    expect(writes).toContainEqual({ table: "outreach_suppressions", op: "upsert", row: { email: "jane@x.org", reason: "unsubscribed" } });
    expect(writes.find((w) => w.table === "outreach_contacts")?.row).toMatchObject({ status: "unsubscribed", id: "c1" });
  });

  it("does nothing for an unknown token, without throwing", async () => {
    const { db, writes } = fakeDb([]);
    await expect(unsubscribeByToken(db, TOKEN)).resolves.toBe(null);
    expect(writes).toEqual([]);
  });

  it("is safe to repeat", async () => {
    const { db } = fakeDb([{ id: "c1", email: "a@x.org", unsub_token: TOKEN, status: "emailed" }]);
    await unsubscribeByToken(db, TOKEN);
    await expect(unsubscribeByToken(db, TOKEN)).resolves.toMatch(/@/);
  });
});

describe("unsubscribeByToken on a database error", () => {
  it("throws instead of reporting success", async () => {
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "timeout" } }) }) }) }) };
    await expect(unsubscribeByToken(db, TOKEN)).rejects.toThrow("timeout");
  });

  it("throws when the suppression write fails", async () => {
    const { db } = fakeDb([{ id: "c1", email: "a@x.org", unsub_token: TOKEN, status: "emailed" }]);
    const from = db.from.bind(db);
    db.from = (t: string) => (t === "outreach_suppressions" ? { upsert: async () => ({ error: { message: "denied" } }) } : from(t)) as ReturnType<typeof from>;
    await expect(unsubscribeByToken(db, TOKEN)).rejects.toThrow("denied");
  });
});

describe("markCorrected", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  it("marks the contact corrected when the submitted email is theirs", async () => {
    const { db, writes } = fakeDb([{ id, email: "jane@x.org", unsub_token: TOKEN, status: "emailed" }]);
    expect(await markCorrected(db, id, "JANE@x.org")).toBe(true);
    expect(writes[0]?.row).toMatchObject({ status: "corrected", id });
  });

  it("leaves the contact alone when the email doesn't match", async () => {
    const { db, writes } = fakeDb([{ id, email: "jane@x.org", unsub_token: TOKEN, status: "emailed" }]);
    expect(await markCorrected(db, id, "someone@else.org")).toBe(false);
    expect(writes).toEqual([]);
  });

  it("ignores a contact id that isn't a uuid", async () => {
    const { db } = fakeDb([]);
    expect(await markCorrected(db, "not-a-uuid", "a@x.org")).toBe(false);
  });

  it("does not overwrite an unsubscribed contact", async () => {
    const { db, writes } = fakeDb([{ id, email: "jane@x.org", unsub_token: TOKEN, status: "unsubscribed" }]);
    expect(await markCorrected(db, id, "jane@x.org")).toBe(false);
    expect(writes).toEqual([]);
  });
});
