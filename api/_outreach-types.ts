// Shared outreach types. Type-only, so src/ can import them too.
import type { EmailBlock } from "./_email-blocks.js";
// Spec: docs/superpowers/specs/2026-12-03-outreach-design.md

export type OrgKind = "utility" | "clean_cities" | "state_office" | "dealer" | "other";

export type OutreachStatus =
  | "new" | "approved" | "emailed" | "replied" | "corrected" | "unsubscribed" | "bounced" | "rejected";

export interface OutreachContact {
  id: string;
  name: string;
  role: string;
  org: string;
  org_kind: OrgKind;
  email: string;
  state: string | null;
  utility_key: string | null;
  status: OutreachStatus | string;
  step: number;
  last_sent_at: string | null;
  unsub_token: string;
}

/** A contact row as the CMS sees it. */
export interface ContactRow extends OutreachContact {
  source: string;
  source_url: string | null;
  phone?: string | null;
  clicked_at: string | null;
  notes: string;
}

/** What the site lists for a contact, computed in the browser from src/data/incentives.ts. */
export interface ListingFacts {
  kind: "utility" | "state";
  stateName: string;
  /** Up to 3 program names. */
  programs: string[];
  /** All programs the site lists in the state. */
  count: number;
}

export interface OutreachSettings {
  dailyCap: number;
  mailingAddress: string;
  senderName: string;
  replyTo: string;
  /** Custom and edited templates only; built-ins live in api/_outreach-email.ts. */
  templates?: OutreachTemplate[];
  /** Editor-defined values any template can use as {custom.key}. */
  customValues?: CustomValue[];
}

export interface CustomValue { key: string; value: string }

/** A site article for the {news} section. Links are built from the slug on the server, never taken from a request. */
/** image: the article's picture, a full https URL or a site path ("/assets/x.jpg"). */
export interface NewsItem { slug: string; title: string; summary: string; image?: string }

/** An outreach email an editor can edit or create in the CMS. */
export interface OutreachTemplate {
  id: string;
  name: string;
  /** "first" is sent as step 1; "follow-up" as steps 2–3 (4-day spacing, 3-email limit). */
  kind: "first" | "follow-up";
  subject: string;
  /** Optional preview text: the line inboxes show after the subject. Hidden in the email itself. */
  preheader?: string;
  /** "text" (default): a blank line starts a new paragraph. "html": the body is HTML written in the code editor. */
  format?: "text" | "html";
  body: string;
  /** Visual-builder templates: the blocks the body was compiled from (format "html"). Absent for hand-written HTML. */
  blocks?: EmailBlock[];
  cta: "correction" | "listing" | "none";
  /** Empty = automatic ("Suggest a correction" / "Add your program" / "See the listing"). */
  ctaLabel: string;
}

/** A contact as a source parser or an editor supplies it. */
export interface ContactInput {
  name: string;
  role: string;
  org: string;
  org_kind: OrgKind;
  email: string;
  state: string | null;
  source: string;
  /** The public page the contact came from; null when added by hand without one. */
  source_url: string | null;
  phone?: string | null;
  /** Set when the org is a utility the site lists (pge, sce…), so its email names its own programs. */
  utility_key?: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}
