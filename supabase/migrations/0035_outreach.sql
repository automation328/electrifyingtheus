-- ─────────────────────────────────────────────────────────────────────────────
-- OUTREACH — utility / EV contacts we email about their listing
--
-- Spec: docs/superpowers/specs/2026-12-03-outreach-design.md
--
-- Three tables, all holding personal data (names and work emails of people who
-- never signed up with us). Same shape as site_event_submissions (0025) and
-- site_form_submissions (0015): RLS on and NO policies, so the anon key can't
-- read or write them in either direction. Everything goes through server code
-- with the service role: api/admin.ts (editors, op "outreach") and api/lead.ts
-- (the public unsubscribe link).
--
-- outreach_suppressions is deliberately separate from outreach_contacts: an
-- unsubscribe or bounce must survive the contact row being deleted and the same
-- address being scraped again later. Emails there are always lower-case.
--
-- Apply by running this in the Supabase SQL editor. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto;

create table if not exists public.outreach_contacts (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  name          text not null default '',
  role          text not null default '',
  org           text not null,
  org_kind      text not null default 'other'
                check (org_kind in ('utility', 'clean_cities', 'state_office', 'dealer', 'other')),
  email         text not null,
  state         char(2),
  -- One of the utilities the site lists by name (pge | sce | sdge | ladwp | smud), else null.
  utility_key   text,
  source        text not null,
  source_url    text not null,
  status        text not null default 'new'
                check (status in ('new', 'approved', 'emailed', 'replied', 'corrected', 'unsubscribed', 'bounced', 'rejected')),
  step          int  not null default 0 check (step between 0 and 3),
  last_sent_at  timestamptz,
  clicked_at    timestamptz,
  notes         text not null default '',
  -- 18 random bytes as 36 hex chars; the only thing the unsubscribe link carries.
  unsub_token   text not null unique default encode(gen_random_bytes(18), 'hex')
);

-- One contact per address, whatever its case. (No citext: an expression index
-- does the job without another extension.)
create unique index if not exists outreach_contacts_email_key
  on public.outreach_contacts (lower(email));

create table if not exists public.outreach_sends (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.outreach_contacts(id) on delete cascade,
  step        int  not null,
  sent_at     timestamptz not null default now(),
  sent_by     text not null,
  resend_id   text,
  subject     text not null,
  result      text not null check (result in ('sent', 'failed', 'bounced', 'complained')),
  error       text
);

-- The daily cap counts today's sends.
create index if not exists outreach_sends_sent_at_idx on public.outreach_sends (sent_at);

create table if not exists public.outreach_suppressions (
  email   text primary key,  -- always lower-case
  reason  text not null check (reason in ('unsubscribed', 'bounced', 'complaint', 'manual')),
  at      timestamptz not null default now()
);

alter table public.outreach_contacts     enable row level security;
alter table public.outreach_sends        enable row level security;
alter table public.outreach_suppressions enable row level security;
-- No policies on purpose: service role only.
