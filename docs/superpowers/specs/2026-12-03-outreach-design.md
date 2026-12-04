# Outreach: find utility and EV contacts, email them to verify their listing

Date: 2026-12-03 · Status: draft for approval · Branch: `dev`

## Intent

"If nobody's coming to us, we gotta go to them." The site gets little inbound
traffic from the organisations it covers. Outreach finds public contacts at
utilities and EV organisations, stores them in Supabase, and emails them a
reason to visit: **their own listing on the site, and whether it's accurate**.
Every correction they send improves the incentive directory, and every visit
is a utility or EV professional seeing the platform.

## Goals

- A CMS **Outreach** tab where editors collect, review, approve and email contacts.
- Contacts come from public, structured sources, each with the URL it was found on.
- The first email is personalised from `site_incentives`: it names what the site
  lists for that contact's utility or state and links to it.
- A **Suggest a correction** link lands the reply in the CMS, next to the listing.
- Per-contact UTM links so the tab shows who clicked, replied, corrected.

## Non-goals

- Automatic sending. Every batch, including follow-ups, is sent by an editor
  clicking **Send**. No cron sends email.
- LinkedIn, paid contact databases, guessed email addresses (`first.last@` patterns).
- A general newsletter or marketing-automation tool. GoHighLevel stays separate.

## Anti-goals (failure even if it works)

- Damaging `electrifyingtheus.com`'s own email reputation (form receipts, approval emails).
- Any email without a working unsubscribe, the mailing address, or an honest subject (CAN-SPAM).
- Emailing someone who unsubscribed or bounced, ever, from any batch.
- Contacts the team can't trace back to a public source.

## Constraints

- Vercel Hobby: all 12 function slots are used. All server code goes in
  `api/admin.ts` (editor-only actions) or underscore helpers; the public
  correction form reuses `api/lead.ts`. The unsubscribe endpoint must also live
  in an existing function (see Decisions).
- Supabase with RLS; editors authenticate with aal2 (2FA) as today.
- Resend is already wired (`RESEND_API_KEY`, `RESEND_FROM`, `api/_approval-email.ts`).
- Standing project rules: migrations, env changes and deploys need the owner's
  explicit go-ahead; DNS changes are made by the owner.

## Approaches considered

1. n8n scraper → Supabase → GoHighLevel sends. Reuses tools, least code.
2. **All inside the site: scraping and sending from `api/admin.ts`, Resend. — chosen.**
   One place to see and control everything; the team owns compliance code.
3. Buy contacts (Apollo/Hunter) and send from GoHighLevel. Fastest, monthly cost,
   weaker provenance.

The owner picked 2.

## Decisions made with the owner

- Built inside the site (approach 2), sending via Resend.
- Editors click **Send** for every batch; follow-ups wait for a click too.
- First email: **verify your listing**; utilities without their own listing get
  "your program isn't listed yet, want it added?" (option A, not expanding the directory first).
- Corrections arrive in the **CMS**, attached to the listing, not as inbox replies.

## Design

### Data (one migration, `0035_outreach.sql`)

`outreach_contacts`
- `id uuid pk`, `created_at`, `updated_at`
- `name text`, `role text`, `org text not null`, `org_kind text` — `utility | clean_cities | state_office | dealer | other`
- `email citext unique not null`, `state char(2)`, `utility_key text` (matches the
  utility the site lists, null if none)
- `source_url text not null`, `source text` (which scraper/source list)
- `status text` — `new | approved | emailed | replied | corrected | unsubscribed | bounced | rejected`
- `step int default 0` (0 none sent, 1 intro, 2 follow-up, 3 final)
- `last_sent_at`, `clicked_at`, `notes text`
- `unsub_token text unique` (random, for the unsubscribe link)

`outreach_sends` (append-only log)
- `id`, `contact_id fk`, `step`, `sent_at`, `sent_by` (editor email), `resend_id`,
  `subject`, `result` (`sent | failed | bounced`), `error`

`outreach_suppressions`
- `email citext pk`, `reason` (`unsubscribed | bounced | complaint | manual`), `at`.
  Checked on every send; survives contact deletion and re-scraping.

RLS: editors (existing `editors` table) read/write; anon nothing. The public
unsubscribe and correction paths go through server code with the service key.

### Collecting contacts

Admin action `outreach-import` with a `source` parameter. Each source is a small
parser in `api/_outreach-sources.ts`; each returns `{ name, role, org, org_kind,
email, state, source_url }[]`. Results are upserted as `new`; existing emails and
suppressed emails are skipped and counted.

First sources (in order):
1. **Clean Cities coalition coordinators** (DOE directory): named, public emails.
2. **State energy offices** (NASEO member directory / state sites).
3. **Utilities**: the EIA-861 utility list gives names and websites; for the
   utilities the site already lists in `site_incentives` (scope `utility`), find
   the EV-program page and collect the published program contact or inbox.
   Any utility qualifies; ones without their own listing get the "add your program" email.

Each run is bounded to stay inside the 300 s function limit (paged by source
offset; the tab shows "imported N, skipped M, more available").
Robots.txt and site terms are respected; sources that forbid scraping are not used.

### Review and approval

Outreach tab (new CMS screen, same patterns as `SubmissionsManager.tsx` /
`CollectionManager`): filter by status, state, org kind, source; each row shows
the source link. Editors approve, reject, edit, or add a contact by hand.

### Sending (click to send)

1. Editor selects contacts (or "all approved at step N") and clicks **Preview**.
2. Server renders each email (personalised, below) and returns the batch preview:
   count, a sample rendered email, and anyone excluded (suppressed, missing
   listing data).
3. Editor clicks **Send N emails**. Server re-checks suppressions, sends through
   Resend one by one with a small delay, logs each in `outreach_sends`, advances
   `step`, sets `last_sent_at`.
4. A per-day cap (default 30, editable in `site_settings`) stops a batch at the
   cap; the rest stay queued. Follow-ups are only offered for contacts whose
   last send was 4+ days ago and who haven't replied, corrected or unsubscribed.

### Email content

From a dedicated sending domain (see Owner tasks), reply-to the team inbox.

- **Step 1, utility with its own listing** (today only PG&E, SCE, SDG&E, LADWP,
  SMUD): subject "Is [Utility]'s EV rebate listed correctly?" Body names up to 3 of
  its programs, links to `/rebates-incentives?state=XX` (UTM-tagged), and a
  **Suggest a correction** button.
- **Step 1, any other utility** (owner's decision, option A): "We list [N] programs
  in [State], but nothing from [Utility] yet. Want your EV program added?" The
  correction form doubles as "add our program" (a `kind` field: correction | add).
- **Step 1, coordinator / state office:** "We list [N] programs in [State]. Is
  anything missing?" Same links and form.
- **Steps 2 and 3:** short bumps quoting step 1.
- Every email: plain-language footer with who we are, the mailing address, and a
  one-click unsubscribe link. HTML plus a text version.

Templates live in code (`api/_outreach-email.ts`), modelled on
`_approval-email.ts`'s branding, with the copy editable later if needed.

### Tracking

- Links carry `utm_source=outreach&utm_medium=email&utm_campaign=verify-listing&utm_content=<contact id>`.
  The existing analytics (`site_analytics`) records the landing; the Outreach tab
  joins on `utm_content` to show "clicked".
- Correction submitted → status `corrected`. An editor can mark `replied` by hand.

### Corrections into the CMS

The **Suggest a correction** link opens a small form on the listing page
(`/rebates-incentives?state=XX&correct=<listing or utility>&c=<contact id>`).
It posts through `api/lead.ts` with a new `formType` `listing-correction`
(added to `FORM_TAGS`), so it lands in `site_form_submissions` and shows in the
existing Submissions screen. The submission stores which incentive/utility it is
about; the Submissions row links to that incentive in the editor.

### Unsubscribe and bounces

- Link: `/unsubscribe?t=<unsub_token>` page on the site. The page posts to an
  existing function (route an `outreach-unsubscribe` action through `api/lead.ts`,
  which already accepts public posts) that adds the email to
  `outreach_suppressions` and sets the contact to `unsubscribed`.
- Also send the `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
- Bounces: Resend webhook would need a function slot. Instead, the Outreach tab
  has **Check deliveries**, which asks Resend for the status of recent sends and
  suppresses bounced/complained addresses.

## Owner tasks (not code)

- Choose and set up the sending domain (e.g. `go.electrifyingtheus.com`): add the
  Resend DNS records (SPF, DKIM, return-path) and verify it in Resend.
- Provide the physical mailing address for the footer.
- Approve the migration and the env change (`RESEND_OUTREACH_FROM`).
- Decide the sender name ("[Name] at Electrifying the US").

## Calls made after the builder check (author's, not the owner's)

- **RLS:** all three outreach tables are server-only (RLS on, no policies), like `site_event_submissions`;
  editors reach them only through `api/admin.ts`. Stricter than the editor policies first described.
- **Email key:** `email text` with a unique index on `lower(email)`, not citext (no extension needed).
- **Shared inboxes** (`evprograms@utility.com`) are allowed; `name` may be empty and the email greets the organisation.
- **Public routes:** `/unsubscribe` and the correction form are public SPA routes, no editor login.
- **Unsubscribe path:** handled in `api/lead.ts` as an early branch *before* the GHL-config check,
  reCAPTCHA and the IP rate limit, so an unsubscribe can never fail on those (CAN-SPAM). It
  validates only the token.
- **Corrections:** go through the normal `lead.ts` path (reCAPTCHA + rate limit, spam protection),
  are recorded in `site_form_submissions`, posted to Slack, and the GHL contact is tagged
  `listing-correction` best-effort, matching the approval-email pattern. A GHL failure never
  blocks recording.
- **Link domain:** unsubscribe, correction and UTM links point to `electrifyingtheus.com`. Only the
  From/DKIM domain is separate; linking to the main site is the purpose of the email.
- **Batch timing:** about 1 s between sends; 30 sends fit well within the 300 s default limit.
- **Click tracking:** if `site_analytics` doesn't keep the query string, the tracker records
  `utm_content` for `utm_source=outreach` landings (small change in the existing tracker).
- **Listing data:** the server reads the same merged incentive list the site renders
  (static `src/data/incentives.ts` plus `site_incentives` overrides), imported into `api/`
  as other shared modules already are.

## Left to the builder

- Exact parsers per source and how pages are fetched (respecting robots.txt).
- UI layout of the Outreach tab within existing CMS patterns.
- Rendering details of the email and the correction form.
- Test coverage: suppression is enforced on every send path; cap is enforced;
  unsubscribe works without login; templates always include footer and unsubscribe.

## Addendum (2026-12-03): editable email templates

Owner asked for a way to edit the emails and create new ones, both as saved templates and as a one-off tweak before sending ("Both"). Storage: option 1 below, chosen by the owner.

**Approaches considered:** (1) templates in the existing `site_settings` "outreach" value — no migration, no history — **chosen**; (2) an `outreach_templates` table with edit history — needs a migration; (3) code templates plus stored overrides only — cannot create new templates.

**Template:** `{ id, name, kind: "first" | "follow-up", subject, body, cta: "correction" | "listing" | "none", ctaLabel }`. Body is plain text; a blank line starts a paragraph. Built-ins `verify`, `follow-up`, `last-note` reproduce the current copy exactly and can be edited or reset; custom templates can be created and deleted. Only custom and edited templates are stored.

**Placeholders:** `{greeting}` `{first_name}` `{org}` `{state}` `{program_count}` `{programs}` (bullet list; must be its own paragraph) `{listing_line}` `{listing_paragraph}` (the adaptive intro the built-in uses) `{listing_subject}`. An unknown placeholder blocks preview and send with an error naming it.

**Always added, not editable:** sign-off, mailing address, unsubscribe link and List-Unsubscribe headers. Empty `ctaLabel` = the automatic label ("Suggest a correction" / "Add your program").

**Batch:** the editor picks a template whose kind matches the step (1 = first, 2–3 = follow-up). The preview shows the subject and body as editable fields; edits apply to that batch only. Send is disabled until the preview is refreshed after an edit, so what is sent is what was previewed.

Calls I made: utm_campaign stays `verify-listing` for every template; `{programs}` must sit alone in its paragraph.

## Addendum (2026-12-03): find contacts by city and state

Owner asked to search by city and state and load the results into Outreach. Sources (all four chosen by the owner):

| Source | Data | Key | Emails? |
|---|---|---|---|
| Clean Cities | DOE coordinator directory, filtered to the state (it has no city field) | none | yes |
| Utilities | NREL Utility Rates API: utility serving "City, ST" | `NREL_API_KEY` (already set) | no |
| Charging stations | NREL Alt Fuel Stations API, electric, open, by state + optional city; grouped by station name | `NREL_API_KEY` | no |
| EV dealers | OpenStreetMap: Nominatim geocodes the city, Overpass lists `shop=car` in its bounding box; EV brands flagged and sorted first (owner chose OSM over Google Places: free, no key) | none | sometimes |

Utilities and dealers need a city. Results show org, type, city, website, phone, email and whether the email is already a contact or suppressed. Rows with an email can be imported (same dedupe and suppression rules). Rows without one get **Find inbox** (fetch the website and its contact page, robots-aware, any mailto) or **Add manually** (prefilled Add contact). No schema change: a contact still needs an email.

Calls I made: results cap at 200 per source; charger results are grouped by station name; contacts imported from a search record `source` as `search:<source>`.

## Addendum (2026-12-04): email builder upgrades and search filters

Owner asked for: mobile and desktop preview, a code editor for templates, a CMS
section of reusable custom values, and more search filters. Owner chose:
custom values as a new section; the code editor edits the HTML body only; all
four filter groups.

- **Format.** A template is "Plain text" (as before) or "HTML (code editor)".
  HTML bodies are cleaned of scripts, frames, form controls, event handlers and
  javascript:/data: links, every placeholder value is HTML-escaped, and
  {programs} / {listing_paragraph} render as a list / paragraphs. The plain-text
  part is derived from the HTML. The sign-off, mailing address, unsubscribe
  link and List-Unsubscribe headers are still added by the site and cannot be
  removed by a template.
- **Code editor.** No new dependency: a real textarea (labels, undo, paste and
  screen readers work as usual) over a colour-highlighted copy.
- **Preview.** Desktop (full width) and Mobile (375 px) toggle.
- **Custom values.** Name/value pairs stored with the outreach settings; any
  template uses them as {custom.name}. Names are lowercase letters, digits and _
  (1–40). A value a template still uses cannot be removed.
- **Find contacts filters.** Radius around the city (5–100 miles; chargers and
  dealers), and in-browser filters: only with email, type, keyword.
- **Elsewhere.** Clean Cities import can be limited to one state; the contact
  list filters by state and by organisation type. A city filter on the contact
  list needs a `city` column (migration not written or run; owner decision).
- **Sending now also needs a reply-to inbox** (review finding: replies are how
  people correct listings or ask to be removed).
- **Contacts (owner, 2026-12-04).** The source page is optional: contacts met in
  person have none (if given, it must be a web address). Contacts have an optional
  phone number, and every field can be edited. A changed email gets the same checks
  as a new contact. Needs migration 0037 before deploying.
