// Outreach batch rules: who may be emailed now, and the send loop.
// I/O is injected (SendDeps) so the rules are unit-tested (api/_outreach.test.ts).
//
// Hard rules (spec: docs/superpowers/specs/2026-12-03-outreach-design.md):
//  - a suppressed address is never emailed, checked again right before each send;
//  - the daily cap holds across batches (sentToday comes from outreach_sends);
//  - follow-ups wait 4 days and only go to contacts still in "emailed";
//  - a failed send is logged and does not advance the contact.

import { renderOutreachEmail } from "./_outreach-email.js";
import type { ListingFacts, NewsItem, OutreachContact, OutreachSettings, OutreachTemplate, RenderedEmail } from "./_outreach-types.js";

const DAY_MS = 86_400_000;
export const FOLLOW_UP_DAYS = 4;
export const SEND_GAP_MS = 1000;

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

/** 00:00 in America/New_York on the day `now` falls on there, as a UTC instant. */
export function startOfDayNY(now: Date): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  // Offset = NY wall clock read as UTC, minus the real instant.
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
}

export type Exclusion = "suppressed" | "cap" | "not_approved" | "too_soon" | "done" | "no_facts";

export function planBatch(a: {
  contacts: OutreachContact[];
  step: 1 | 2 | 3;
  suppressed: Set<string>;
  sentToday: number;
  cap: number;
  facts: Record<string, ListingFacts>;
  now: Date;
}): { send: OutreachContact[]; excluded: { id: string; reason: Exclusion }[] } {
  const send: OutreachContact[] = [];
  const excluded: { id: string; reason: Exclusion }[] = [];
  let room = Math.max(0, a.cap - a.sentToday);

  for (const c of a.contacts) {
    const reason = ((): Exclusion | null => {
      if (a.suppressed.has(normalizeEmail(c.email))) return "suppressed";
      if (a.step === 1) {
        if (c.step >= 1) return "done";
        if (c.status !== "approved") return "not_approved";
      } else {
        if (c.step >= a.step) return "done";
        if (c.status !== "emailed" || c.step !== a.step - 1) return "not_approved";
        const last = c.last_sent_at ? Date.parse(c.last_sent_at) : NaN;
        if (!(a.now.getTime() - last >= FOLLOW_UP_DAYS * DAY_MS)) return "too_soon";
      }
      if (!a.facts[c.id]) return "no_facts";
      if (room <= 0) return "cap";
      return null;
    })();
    if (reason) excluded.push({ id: c.id, reason });
    else { send.push(c); room--; }
  }
  return { send, excluded };
}

export interface SendDeps {
  /** idempotencyKey: same contact + step never sends twice, even on a retry after a lost response. */
  resend(e: RenderedEmail & { to: string; from: string; replyTo: string; idempotencyKey: string }): Promise<{ id?: string; error?: string }>;
  log(row: {
    contact_id: string; step: number; sent_by: string; resend_id: string | null;
    subject: string; result: "sent" | "failed"; error: string | null;
  }): Promise<void>;
  advance(id: string, step: number, at: Date): Promise<void>;
  isSuppressed(email: string): Promise<boolean>;
  sleep(ms: number): Promise<void>;
}

export async function sendBatch(a: {
  plan: OutreachContact[];
  step: 1 | 2 | 3;
  facts: Record<string, ListingFacts>;
  settings: OutreachSettings;
  from: string;
  actor: string;
  deps: SendDeps;
  now?: Date;
  /** Defaults to the built-in email for the step. */
  template?: OutreachTemplate;
  /** Articles for {news}; the same for everyone in the batch. */
  news?: NewsItem[];
}): Promise<{ sent: number; failed: { id: string; error: string }[] }> {
  const { deps } = a;
  let sent = 0;
  let attempted = 0;
  const failed: { id: string; error: string }[] = [];

  for (const c of a.plan) {
    // An unsubscribe can land while a batch is running.
    if (await deps.isSuppressed(normalizeEmail(c.email))) continue;
    if (attempted > 0) await deps.sleep(SEND_GAP_MS);
    attempted++;

    const email = renderOutreachEmail(c, a.step, a.facts[c.id], a.settings, a.template, a.news ?? []);
    let r: { id?: string; error?: string };
    try {
      r = await deps.resend({ ...email, to: c.email, from: a.from, replyTo: a.settings.replyTo, idempotencyKey: `outreach-${c.id}-${a.step}` });
    } catch (e) {
      r = { error: e instanceof Error ? e.message : String(e) };
    }
    const ok = !r.error && !!r.id;
    try {
      await deps.log({
        contact_id: c.id, step: a.step, sent_by: a.actor, resend_id: r.id ?? null,
        subject: email.subject, result: ok ? "sent" : "failed", error: ok ? null : (r.error ?? "no id returned").slice(0, 300),
      });
    } catch (e) { console.error("[outreach] send log failed", c.id, e); }
    if (ok) {
      sent++;
      // The email is out: a DB blip must not stop the batch or hide who was emailed.
      try { await deps.advance(c.id, a.step, a.now ?? new Date()); }
      catch (e) { failed.push({ id: c.id, error: `sent but not recorded: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) }); }
    } else failed.push({ id: c.id, error: (r.error ?? "no id returned").slice(0, 300) });
  }
  return { sent, failed };
}
