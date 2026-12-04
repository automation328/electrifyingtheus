// Starter templates for the Outreach CMS ("Start from a sample" in Templates).
// Picking one fills the New template form; nothing is stored until the editor saves it.
// HTML designs use inline styles only: <style> blocks are removed when an email is cleaned,
// and many mail apps ignore them. The site adds the button, sign-off, mailing address and
// unsubscribe link after the body, so samples never include their own.
// Every sample is checked and rendered in src/lib/outreach-samples.test.ts.

import type { OutreachTemplate } from "../../api/_outreach-types";
import { NEWSLETTER_BLOCKS } from "../../api/_outreach-email";
import { blocksToHtml } from "../../api/_email-blocks";

const BLUE = "#0b5fd4";
const INK = "#16202c";
const MUTED = "#5b6b7c";
const LINE = "#e3e9f0";
const SOFT = "#eef2f7";
const GREEN = "#1f6b3f";

export const SAMPLE_TEMPLATES: OutreachTemplate[] = [
  // ── Visual builder ──────────────────────────────────────────────────────────
  {
    id: "sample-newsletter", name: "Newsletter: Listing + latest news", kind: "first", format: "html",
    subject: "{state} EV incentives, plus what's new", preheader: "What we list for {org}, and our latest articles.",
    body: blocksToHtml(NEWSLETTER_BLOCKS), blocks: NEWSLETTER_BLOCKS, cta: "correction", ctaLabel: "Suggest a correction",
  },
  // ── HTML designs ────────────────────────────────────────────────────────────
  {
    id: "sample-bold-banner", name: "Design: Bold banner", kind: "first", format: "html",
    subject: "EV incentives in {state}: a quick check for {org}", cta: "correction", ctaLabel: "Suggest a correction",
    body: `<div style="background:${BLUE};border-radius:10px;padding:20px 24px;margin:0 0 24px">
  <p style="margin:0;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#cfe0fb">Electrifying the US</p>
  <h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;color:#ffffff">EV incentives in {state}</h1>
</div>

<p style="margin:0 0 16px">{greeting}</p>

{listing_paragraph}

<p style="margin:0 0 16px">Sending a correction with the button below takes about a minute.</p>

<p style="margin:0 0 16px;color:${MUTED};font-size:14px">Questions? Just reply to this email.</p>`,
  },
  {
    id: "sample-minimal-letter", name: "Design: Minimal letter", kind: "first", format: "html",
    subject: "A quick question about EV incentives in {state}", cta: "listing", ctaLabel: "See our {state} page",
    body: `<p style="margin:0 0 4px;font-family:Georgia,'Times New Roman',serif;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:${MUTED}">Electrifying the US</p>
<hr style="border:0;border-top:1px solid ${LINE};margin:0 0 24px">

<p style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7">{greeting}</p>

<p style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7">We keep a free, plain-language guide that helps drivers find the EV incentives they qualify for. {listing_line}.</p>

<p style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7">Would you take a look at our {state} page? If something about {org} is wrong or missing, a short reply is all it takes.</p>

<hr style="border:0;border-top:1px solid ${LINE};margin:24px 0">`,
  },
  {
    id: "sample-highlight-card", name: "Design: Highlight card", kind: "first", format: "html",
    subject: "{listing_subject}", cta: "correction", ctaLabel: "Check and correct",
    body: `<p style="margin:0 0 16px">{greeting}</p>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:0 0 20px">
  <tr>
    <td style="background:${SOFT};border:1px solid ${LINE};border-radius:12px;padding:20px;text-align:center">
      <p style="margin:0;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:${MUTED}">On our {state} page</p>
      <p style="margin:8px 0 0;font-size:22px;line-height:1.3;font-weight:bold;color:${BLUE}">{listing_line}.</p>
    </td>
  </tr>
</table>

<p style="margin:0 0 16px">Electrifying the US is a free guide that helps drivers find EV incentives, and drivers use it to decide where to apply.</p>

<p style="margin:0 0 16px">If anything about {org} is missing or out of date (names, amounts, dates or links), the button below sends us a correction.</p>`,
  },
  {
    id: "sample-green-checklist", name: "Design: Green checklist", kind: "first", format: "html",
    subject: "A 60-second check: EV incentives in {state}", cta: "correction", ctaLabel: "Suggest a correction",
    body: `<div style="border-top:6px solid ${GREEN};padding-top:16px;margin:0 0 20px">
  <p style="margin:0;font-size:13px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${GREEN}">Listing check · {state}</p>
</div>

<p style="margin:0 0 16px">{greeting}</p>

{listing_paragraph}

<p style="margin:0 0 8px;font-weight:bold;color:${INK}">Worth a 60-second look:</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
  <tr><td style="padding:4px 10px 4px 0;color:${GREEN};font-weight:bold;vertical-align:top">✓</td><td style="padding:4px 0">Program names and who qualifies</td></tr>
  <tr><td style="padding:4px 10px 4px 0;color:${GREEN};font-weight:bold;vertical-align:top">✓</td><td style="padding:4px 0">Rebate amounts and deadlines</td></tr>
  <tr><td style="padding:4px 10px 4px 0;color:${GREEN};font-weight:bold;vertical-align:top">✓</td><td style="padding:4px 0">The links drivers use to apply</td></tr>
</table>

<p style="margin:0 0 16px">Spot anything off? The button below sends us a correction.</p>`,
  },
  {
    id: "sample-gentle-reminder", name: "Design: Gentle reminder (follow-up)", kind: "follow-up", format: "html",
    subject: "Following up: {listing_subject}", cta: "correction", ctaLabel: "Send a correction",
    body: `<p style="margin:0 0 16px"><span style="display:inline-block;background:${SOFT};color:${BLUE};font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;padding:4px 10px;border-radius:999px">Quick reminder</span></p>

<p style="margin:0 0 16px">{greeting}</p>

<p style="margin:0 0 20px">We wrote a little while ago about EV incentives in {state} on Electrifying the US. In case it got buried, here's a quick recap.</p>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 8px;margin:0 0 12px">
  <tr>
    <td style="background:${SOFT};border-radius:10px;padding:14px 16px"><strong style="color:${INK}">Looks right?</strong><br><span style="color:${MUTED}">No action needed. Thanks for checking.</span></td>
  </tr>
  <tr>
    <td style="background:${SOFT};border-radius:10px;padding:14px 16px"><strong style="color:${INK}">Something changed?</strong><br><span style="color:${MUTED}">Use the button below and tell us what to update.</span></td>
  </tr>
</table>`,
  },
  {
    id: "sample-listing-news", name: "Design: Listing + news", kind: "first", format: "html",
    subject: "{listing_subject}", cta: "correction", ctaLabel: "",
    body: `<p style="margin:0 0 16px">{greeting}</p>

{listing_paragraph}

<h2 style="margin:24px 0 10px;font-size:18px;line-height:1.3;color:${INK};border-top:1px solid ${LINE};padding-top:20px">What's new on Electrifying the US</h2>

{news}`,
  },
  {
    id: "sample-info-strip", name: "Design: Info strip", kind: "first", format: "html",
    subject: "{listing_subject}", preheader: "A one-minute check of how we describe {org} to drivers in {state}.",
    cta: "correction", ctaLabel: "",
    body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
  <tr>
    <td style="border-left:4px solid ${BLUE};padding:4px 0 4px 14px">
      <p style="margin:0;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:${MUTED}">Electrifying the US · {state}</p>
      <p style="margin:4px 0 0;font-size:20px;line-height:1.3;font-weight:bold;color:${INK}">A quick check for {org}</p>
    </td>
  </tr>
</table>

<p style="margin:0 0 16px">{greeting}</p>

{listing_paragraph}

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 6px;margin:0 0 20px">
  <tr>
    <td style="background:${SOFT};border-radius:10px;padding:12px 16px">
      <strong style="color:${INK}">What to check</strong><br>
      <span style="color:${MUTED}">Program names, amounts, deadlines and links</span>
    </td>
  </tr>
  <tr>
    <td style="background:${SOFT};border-radius:10px;padding:12px 16px">
      <strong style="color:${INK}">Time needed</strong><br>
      <span style="color:${MUTED}">About a minute</span>
    </td>
  </tr>
</table>

<p style="margin:0 0 16px">Thanks for helping drivers in {state} get this right.</p>`,
  },

  // ── Plain text ──────────────────────────────────────────────────────────────
  {
    id: "sample-short-direct", name: "Plain: Short and direct", kind: "first", format: "text",
    subject: "Quick check on {org}'s EV programs", cta: "correction", ctaLabel: "Suggest a correction",
    body: `{greeting}

{listing_paragraph}

Sending a correction with the button below takes about a minute.`,
  },
  {
    id: "sample-details-matter", name: "Plain: Details matter", kind: "first", format: "text",
    subject: "How drivers in {state} find EV incentives", cta: "listing", ctaLabel: "See the listing",
    body: `{greeting}

{listing_paragraph}

Drivers in {state} use our page to decide where to apply, so small details matter: program names, amounts, deadlines and links.

If anything about {org} is missing or out of date, just reply and we'll take a look.`,
  },
  {
    id: "sample-add-your-program", name: "Plain: Add your program (unlisted utilities)", kind: "first", format: "text",
    subject: "Can we list {org}'s EV programs for {state} drivers?", cta: "correction", ctaLabel: "Tell us about it",
    body: `{greeting}

Electrifying the US is a free guide that helps drivers find EV incentives. {listing_line}.

If {org} offers an EV rebate, a home charger program or an EV rate, we'd like to list it at no cost. Drivers who find it on our page get a link to your application page.

The button below is the quickest way to tell us about it.`,
  },
  {
    id: "sample-friendly-follow-up", name: "Plain: Friendly follow-up", kind: "follow-up", format: "text",
    subject: "Following up: {listing_subject}", cta: "correction", ctaLabel: "Send a correction",
    body: `{greeting}

Following up on our note about EV incentives in {state} on Electrifying the US. If you've had a chance to look and everything about {org} is right, there's no need to reply.

If something has changed, the button below is the quickest way to tell us.`,
  },
  {
    id: "sample-final-check-in", name: "Plain: Final check-in", kind: "follow-up", format: "text",
    subject: "Last note: {listing_subject}", cta: "listing", ctaLabel: "See the listing",
    body: `{greeting}

This is our last note about this, and we won't follow up again.

If anything about {org} changes later, you can send a correction from our {state} page at any time.`,
  },
];
