-- ─────────────────────────────────────────────────────────────────────────────
-- Outreach contacts: phone number, and the source page becomes optional.
--
-- Owner, 2026-12-04: contacts met in person (events, calls) have no public page,
-- so source_url may be null. Contacts found by search or import still record it.
--
-- Run this BEFORE deploying the code that reads/writes outreach_contacts.phone.
-- Apply by running this in the Supabase SQL editor. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.outreach_contacts add column if not exists phone text;
alter table public.outreach_contacts alter column source_url drop not null;
