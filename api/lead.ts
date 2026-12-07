// Secure server-side GoHighLevel proxy (Vercel Serverless Function).
//
// The browser NEVER sees the GHL key. Every site form POSTs here with a
// `formType`; we upsert the contact into GHL with form-specific tags, then
// (best-effort) attach a note with the extra fields. Internal Slack alerts are
// handled INSIDE GHL via workflows triggered by these tags ("tag added → Slack").
//
// Required env (Vercel → Project → Settings → Environment Variables):
//   GHL_API_KEY       Private Integration Token (pit-…). Server-only secret.
//   GHL_LOCATION_ID   The GHL sub-account (location) id.
// Optional:
//   GHL_USER_ID       A GHL user id — set it to enable note attachment.
//   GHL_CF_TITLE      Custom-field ids for job title / department / industry.
//   GHL_CF_DEPARTMENT GHL has no standard field for these three, so they are
//   GHL_CF_INDUSTRY   written as custom fields. Leave them unset and the ids
//                     are looked up from the location by field key or name —
//                     set them only when a location names its fields something
//                     the lookup would not guess. Nothing breaks when a
//                     location has no such custom fields: the three values
//                     still go into the note and into site_form_submissions.

import { recordSubmission } from "./_submissions.js";
import { checkRateLimit, clientIp, tooManyRequests } from "./_rate-limit.js";
import { verifyRecaptcha } from "./_recaptcha.js";
import { slackText } from "./_slack-text.js";
import { createDraftEvent, buildSlackReview, type EventSubmission } from "./_event-submission.js";
import { buildCustomFields, customFieldIds } from "./_ghl-fields.js";
import { createClient } from "@supabase/supabase-js";
import { adminSupabase } from "./_admin-auth.js";
import { isUnsubToken, markCorrected, unsubscribeByToken } from "./_outreach-public.js";
import { ghlTagEmail } from "./_outreach-ghl.js";

/** The only extra keys allowed into a GoHighLevel note beyond the fields this
 *  handler names explicitly. Anything else a client sends is dropped rather
 *  than written to the CRM. Keep this in step with the allow-list in
 *  api/_submissions.ts — the two exist for the same reason. */
const NOTE_EXTRAS = new Set([
  "jobTitle", "jobLink", "jobType", "location", "resumeUrl", "marketingConsent",
  "eventTitle", "eventDate", "eventLocation",
  // The rest of the /list-your-event fields. They were reaching the server and
  // being dropped here, so the GHL note recorded an event submission without
  // saying when or where the event was.
  "eventStartDate", "eventEndDate", "eventTime", "eventVenue", "eventFormat", "eventWebsite",
  "utm_source", "utm_medium", "utm_campaign", "pageUrl", "referrer",
]);

const GHL_BASE = "https://services.leadconnectorhq.com";
const GHL_VERSION = "2021-07-28";

// Per-form tags. Each form gets a shared "website-lead" tag plus its own source
// tag, so a GHL workflow can fire the right internal Slack notification.
export const FORM_TAGS: Record<string, string[]> = {
  "homepage-contact": ["website-lead", "contact-form", "source:homepage-contact"],
  "contact-us":       ["website-lead", "contact-form", "source:contact-us"],
  "newsletter":       ["website-lead", "newsletter", "source:newsletter"],
  "list-event":       ["website-lead", "event-submission", "source:list-your-event"],
  "post-job":         ["website-lead", "job-submission", "source:post-a-job"],
  "event-alerts":     ["website-lead", "event-alerts", "source:event-alerts"],
  "career-alerts":    ["website-lead", "career-alerts", "source:career-alerts"],
  "job-apply":        ["website-lead", "job-application", "source:job-apply"],
  "evan-chat":        ["website-lead", "evan-chat", "chatbot-lead", "source:evan-concierge"],
  "calculator-share": ["website-lead", "calculator-share", "source:calculator-share"],
  "calculator-unlock": ["website-lead", "calculator-lead", "source:calculator-unlock"],
  "photo-share":     ["website-lead", "content-share", "photo-share", "source:photo-share"],
  "article-share":   ["website-lead", "content-share", "article-share", "source:article-share"],
  "incentive-share": ["website-lead", "content-share", "incentive-share", "source:incentive-share"],
  "event-share":     ["website-lead", "content-share", "event-share", "source:event-share"],
  "event-register":  ["website-lead", "event-register", "source:event-register"],
  // Keeps event-register so GHL workflows on that tag still fire for these signups.
  "webinar-part-3":  ["website-lead", "event-register", "webinar-part-3", "source:webinar-part-3"],
  "event-calendar":  ["website-lead", "event-calendar", "source:event-calendar"],
  "job-share":       ["website-lead", "content-share", "job-share", "source:job-share"],
  "charger-share":   ["website-lead", "content-share", "charger-share", "source:charger-share"],
  "range-map-share": ["website-lead", "content-share", "range-map-share", "source:range-map-share"],
  "vehicle-share":   ["website-lead", "content-share", "vehicle-share", "source:vehicle-share"],
  // The marketplace enquiry had a source label below but no tags here, and an
  // unknown formType is rejected — so every "Enquire about this vehicle" was
  // answered with 400 "Unknown form type" and the dealer never heard from them.
  "marketplace-enquiry": ["website-lead", "marketplace-lead", "source:marketplace-enquiry"],
  "eligibility-plan":     ["website-lead", "eligibility-lead", "source:rebate-eligibility-plan"],
  "eligibility-coverage": ["website-lead", "eligibility-waitlist", "source:rebate-eligibility-coverage"],
  "video-access":         ["website-lead", "video-lead", "source:video-gate"],
  // Outreach: a utility/EV contact correcting or adding to their listing.
  "listing-correction":   ["website-lead", "listing-correction", "source:outreach"],
};

const SOURCE_LABEL: Record<string, string> = {
  "listing-correction": "Outreach – listing correction",
  "homepage-contact": "Homepage Contact form",
  "contact-us": "Contact Us page",
  "newsletter": "Newsletter signup",
  "list-event": "List Your Event form",
  "post-job": "Post a Job form",
  "event-alerts": "Event Alerts signup",
  "career-alerts": "Career Alerts signup",
  "job-apply": "Job application (Apply click)",
  "evan-chat": "EVan concierge",
  "calculator-share": "EV Calculator share",
  "calculator-unlock": "EV Calculator (unlock results)",
  "photo-share": "Gallery photo share",
  "article-share": "Blog / News share",
  "incentive-share": "Incentive share",
  "event-share": "Event share (email)",
  "event-register": "Event Register click",
  "webinar-part-3": "Webinar Part 3 registration",
  "event-calendar": "Event Add-to-calendar click",
  "job-share": "Job share (email)",
  "charger-share": "Charging map share",
  "range-map-share": "Range map share",
  "vehicle-share": "Marketplace vehicle share",
  "eligibility-plan": "Rebate eligibility (email me this plan)",
  "eligibility-coverage": "Rebate eligibility (notify me when covered)",
  "video-access": "Video gate (gallery / homepage video)",
  "marketplace-enquiry": "Marketplace (contact dealer about a vehicle)",
};

const safeJson = (s: string) => { try { return JSON.parse(s); } catch { return {}; } };

// Internal Slack alert (Incoming Webhook) — posts ONE message per lead to the
// team channel with a deep link to the GHL contact. No-op if SLACK_WEBHOOK_URL
// is unset. The chatbot only notifies once the chat is done (transcript present);
// the transcript itself is NOT sent to Slack — it lives on the GHL contact.
async function notifySlack(opts: {
  formType: string; contactId?: string;
  name?: string; email?: string; phone?: string; company?: string;
  subject?: string; message?: string; transcript?: string;
}): Promise<void> {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) return;                                            // Slack disabled
  // Chatbot: only notify at session end (when the transcript is flushed).
  if (opts.formType === "evan-chat" && !opts.transcript) return;

  const label = SOURCE_LABEL[opts.formType] ?? "Electrifying the US website";
  const isChat = opts.formType === "evan-chat";
  const loc = process.env.GHL_LOCATION_ID;
  const link = opts.contactId && loc
    ? `https://app.gohighlevel.com/v2/location/${loc}/contacts/detail/${opts.contactId}`
    : "";
  const trim = (s: string, n: number) => slackText(s, n);

  const lines = [
    isChat ? ":speech_balloon: *New EVan chatbot lead*" : `:inbox_tray: *New lead — ${label}*`,
    opts.name && `*Name:* ${trim(opts.name, 120)}`,
    opts.email && `*Email:* ${trim(opts.email, 160)}`,
    opts.phone && `*Phone:* ${trim(opts.phone, 40)}`,
    opts.company && `*Company:* ${trim(opts.company, 160)}`,
    opts.subject && `*Subject:* ${trim(opts.subject, 200)}`,
    opts.message && `*Message:* ${trim(opts.message, 600)}`,
    `*Source:* ${label}`,
    link && `*GHL contact:* <${link}|View in GoHighLevel>`,
    isChat && "_Full transcript saved to the GHL contact note._",
  ].filter(Boolean);

  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: lines.join("\n") }),
    });
  } catch { /* non-blocking */ }
}

/**
 * /list-your-event: turn the submission into a draft event and post ONE Slack
 * message with the details and Approve / Reject links.
 *
 * Returns true when Slack was posted, so the caller can skip the generic lead
 * alert — the same submission arriving twice in the channel is noise, and this
 * message carries strictly more.
 *
 * NEVER THROWS, and never blocks the response. The organiser has already been
 * written to GoHighLevel and site_form_submissions by the time this runs; if
 * the draft cannot be created the submission is still safe, it just has to be
 * entered by hand.
 */
async function handleEventSubmission(opts: {
  rest: Record<string, string>;
  contactId?: string;
  name: string; email: string; phone: string; company: string;
}): Promise<boolean> {
  try {
    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return false;
    const db = createClient(url, key, { auth: { persistSession: false } });

    const r = opts.rest;
    const sub: EventSubmission = {
      eventTitle: r.eventTitle ?? "",
      eventLocation: r.eventLocation ?? "",
      eventStartDate: r.eventStartDate ?? "",
      eventEndDate: r.eventEndDate ?? "",
      eventTime: r.eventTime ?? "",
      eventDescription: r.eventDescription ?? "",
      eventWebsite: r.eventWebsite ?? "",
      eventVenue: r.eventVenue ?? "",
      eventFormat: r.eventFormat ?? "",
      // Deliberately NOT in NOTE_EXTRAS or _submissions.ts EXTRA_KEYS: a data
      // URL is roughly a megabyte of base64 and has no business in a CRM note
      // or a submissions row. Both of those are allow-lists, so leaving it out
      // is all it takes to keep it out.
      eventImageDataUrl: r.eventImage ?? "",
      submitterName: opts.name,
      submitterEmail: opts.email,
      submitterPhone: opts.phone,
      submitterCompany: opts.company,
      ghlContactId: opts.contactId,
    };

    const eventId = await createDraftEvent(db, sub);
    if (!eventId) return false;

    const hook = process.env.SLACK_WEBHOOK_URL;
    if (!hook) return false;                       // no channel — let the generic alert run
    const site = process.env.PUBLIC_SITE_URL || "https://electrifyingtheus.com";
    const payload = buildSlackReview(eventId, sub, site);
    if (!payload) return false;

    await fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return true;
  } catch {
    return false;
  }
}


// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  // A mail app or browser that opens the List-Unsubscribe link (GET) gets the unsubscribe
  // page. GET never unsubscribes by itself: link scanners fetch every URL in an email.
  if (req.method === "GET" && isUnsubToken(req.query?.unsub)) {
    res.status(302); res.setHeader("Location", `/unsubscribe?t=${encodeURIComponent(req.query.unsub)}`); res.end(); return;
  }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  // Outreach unsubscribe — FIRST, before the GHL config check, the rate limit and
  // reCAPTCHA. An unsubscribe must never fail on any of those (CAN-SPAM); the
  // random token is the only authorization. Same answer whether it matched.
  const early = typeof req.body === "string" ? safeJson(req.body) : (req.body ?? {});
  // Two callers: the /unsubscribe page (JSON body with token) and a mail app's
  // one-click POST to the List-Unsubscribe URL (?unsub=<token>, form-encoded body).
  const oneClick = req.query?.unsub;
  if (isUnsubToken(oneClick) || (early as Record<string, unknown>)?.formType === "outreach-unsubscribe") {
    const token = isUnsubToken(oneClick) ? oneClick : (early as Record<string, unknown>).token;
    if (!isUnsubToken(token)) { res.status(400).json({ error: "Invalid link." }); return; }
    const db = adminSupabase();
    if (!db) { console.error("[outreach] unsubscribe received but SUPABASE_SERVICE_ROLE_KEY is not set"); res.status(500).json({ error: "Try again shortly." }); return; }
    try {
      const email = await unsubscribeByToken(db, token);
      // Tag the GHL contact too, so GHL workflows (and its own newsletters) can respect the opt-out.
      if (email) await ghlTagEmail(process.env.GHL_API_KEY, process.env.GHL_LOCATION_ID, email, ["outreach-unsubscribed"]);
    } catch (e) {
      console.error("[outreach] unsubscribe failed:", e);
      res.status(500).json({ error: "Try again shortly." });
      return;
    }
    res.status(200).json({ ok: true });
    return;
  }

  const apiKey = process.env.GHL_API_KEY;
  const locationId = process.env.GHL_LOCATION_ID;
  if (!apiKey || !locationId) { res.status(500).json({ error: "GHL not configured" }); return; }

  const body = typeof req.body === "string" ? safeJson(req.body) : (req.body ?? {});
  const {
    formType = "homepage-contact",
    firstName = "", lastName = "", email = "", phone = "", mobile = "",
    company = "", title = "", department = "", industry = "",
    city = "", zip = "", subject = "", topic = "", message = "",
    // Calculator share — recipient maps to the standard contact fields above;
    // these carry the sender + the shareable result link.
    senderName = "", senderEmail = "", senderPhone = "",
    shareUrl = "", shareChannel = "", vehicleSummary = "", savingsSummary = "",
    // EVan chatbot — full conversation log, saved as a note at session end.
    transcript = "", sessionId = "",
    recaptchaToken = "",
    ...rest
  } = body as Record<string, string>;

  // Rate limit BEFORE anything expensive. Every request past this point costs a
  // GoHighLevel upsert, a Supabase insert and a Slack post, none of which were
  // bounded until now. 20/hour is far above believable human use of a contact
  // form, and deliberately coarse: shared offices, schools and mobile carrier
  // NAT put many real people behind one address. Fails open — see _rate-limit.ts.
  const rl = await checkRateLimit(req, { bucket: "lead", limit: 20, windowMinutes: 60 });
  if (!rl.ok) { tooManyRequests(res, rl); return; }

  // Spam gate — verify reCAPTCHA before doing any work (no-op if secret unset).
  // The client names the action after the form (src/lib/submitLead.ts). The
  // reason is logged, not returned: telling a bot its score helps it tune.
  const captcha = await verifyRecaptcha(recaptchaToken, {
    action: String(formType).replace(/-/g, "_"),
    remoteip: clientIp(req) || undefined,
  });
  if (!captcha.ok) {
    console.warn("[lead] reCAPTCHA rejected:", captcha.reason);
    res.status(403).json({ error: "reCAPTCHA verification failed" }); return;
  }

  // The formType decides the CRM tags and the source label, so an unknown value
  // used to become a tag built from raw client input. Reject instead: every real
  // caller goes through submitLead(), whose union is exactly FORM_TAGS' keys.
  if (!FORM_TAGS[formType]) {
    res.status(400).json({ error: "Unknown form type" }); return;
  }

  if (!email && !phone && !mobile) {
    res.status(400).json({ error: "An email or phone is required." }); return;
  }
  // Presence was checked; the shape never was. A malformed address creates a
  // junk CRM contact that no one can ever reach or clean up.
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    res.status(400).json({ error: "Enter a valid email address." }); return;
  }

  const tags = FORM_TAGS[formType];
  const name = [firstName, lastName].filter(Boolean).join(" ").trim();

  // Drop empty values so we never overwrite existing GHL data with blanks.
  const contact: Record<string, unknown> = { locationId, source: SOURCE_LABEL[formType] ?? "Electrifying the US website" };
  const put = (k: string, v: string) => { if (v && String(v).trim()) contact[k] = String(v).trim(); };
  put("firstName", firstName); put("lastName", lastName); put("name", name);
  put("email", email); put("phone", phone || mobile);
  put("companyName", company); put("city", city); put("postalCode", zip);
  // Stash the result link on the contact so a GHL email/SMS template can
  // reference {{contact.website}} when the calculator-share workflow fires.
  put("website", shareUrl);

  const ghl = (path: string, init: Record<string, unknown>) =>
    fetch(`${GHL_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Version: GHL_VERSION,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    });

  // Title, department and industry have no standard GHL field, so they ride
  // as custom fields when the location has them. Best-effort by design: an
  // unresolvable id sends nothing, and the note below still records the value
  // as text — see api/_ghl-fields.ts.
  const cfIds = await customFieldIds(ghl, locationId);
  const customFields = buildCustomFields(cfIds, { title, department, industry });
  if (customFields.length) contact.customFields = customFields;

  // Never in the upsert: it replaces a contact's tags, so each form would wipe
  // the last one's. Best-effort, because the contact is already saved by now.
  const addTags = (id: string, list: string[]) =>
    ghl(`/contacts/${id}/tags`, { method: "POST", body: JSON.stringify({ tags: list }) })
      .then((r) => { if (!r.ok) console.error("GHL tags failed", r.status); })
      .catch((e) => console.error("GHL tags failed", e));

  try {
    const upsertRes = await ghl("/contacts/upsert", { method: "POST", body: JSON.stringify(contact) });
    const upsert = await upsertRes.json().catch(() => ({}));
    if (!upsertRes.ok) {
      console.error("GHL upsert failed", upsertRes.status, upsert);
      // Keep our own copy even though the CRM rejected it — a submission that
      // never reached GoHighLevel is exactly the one somebody needs to find in
      // the CMS later. crm_delivery marks it so the screen can flag it.
      await recordSubmission({ req, body, formType, formLabel: SOURCE_LABEL[formType] ?? "", crmDelivery: "failed" });
      res.status(502).json({ error: "GHL upsert failed" }); return;
    }
    const contactId = upsert?.contact?.id ?? upsert?.id;
    if (contactId) await addTags(contactId, tags);

    // Our own record of the submission (supabase/migrations/0015). Best-effort
    // and unable to throw — see api/_submissions.ts. GoHighLevel stays the CRM;
    // this is what /admin/content/submissions reads.
    await recordSubmission({
      req, body, formType,
      formLabel: SOURCE_LABEL[formType] ?? "",
      crmDelivery: "sent",
      ghlContactId: contactId,
    });
    // Outreach reply: move the contact we emailed to "corrected" (only if it's their own email).
    if (formType === "listing-correction") {
      const db = adminSupabase();
      if (db && await markCorrected(db, (rest as Record<string, unknown>).outreachContact, email) && contactId) await addTags(contactId, ["outreach-corrected"]);
    }

    // Best-effort note with details GHL standard fields don't capture.
    const userId = process.env.GHL_USER_ID;
    const lines = [
      `Form: ${SOURCE_LABEL[formType] ?? formType}`,
      title && `Title: ${title}`,
      department && `Department: ${department}`,
      industry && `Industry: ${industry}`,
      (subject || topic) && `Subject: ${subject || topic}`,
      message && `Message: ${message}`,
      shareChannel && `Share channel: ${shareChannel}`,
      vehicleSummary && `Comparison: ${vehicleSummary}`,
      savingsSummary && `Savings: ${savingsSummary}`,
      shareUrl && `Result link: ${shareUrl}`,
      (senderName || senderEmail || senderPhone) &&
        `Shared by: ${[senderName, senderEmail, senderPhone].filter(Boolean).join(" · ")}`,
      sessionId && `Session: ${sessionId}`,
      transcript && `\n--- EVan chat transcript ---\n${transcript}`,
      // Extras, from an ALLOW-LIST. This used to spread `...rest`, so every
      // unknown key a client sent was written verbatim into the contact note —
      // a permanent CRM record of whatever anyone chose to POST, including
      // anything a visitor typed into a field we never asked for. Unknown keys
      // are now dropped, and values are capped so one field cannot bloat a note.
      ...Object.entries(rest)
        .filter(([k, v]) => NOTE_EXTRAS.has(k) && v)
        .map(([k, v]) => `${k}: ${String(v).slice(0, 200)}`),
    ].filter(Boolean);
    if (contactId && userId && lines.length) {
      await ghl(`/contacts/${contactId}/notes`, {
        method: "POST",
        body: JSON.stringify({ userId, body: lines.join("\n") }),
      }).catch(() => { /* non-blocking */ });
    }

    // Calculator share: also capture the SENDER as their own contact (best-effort)
    // so both sides land in GHL. The recipient (primary contact above) carries the
    // `calculator-share` tag + result link — a GHL workflow on that tag sends the
    // email/SMS. The sender is tagged separately so they aren't messaged as a lead.
    if (formType === "calculator-share" && (senderEmail || senderPhone)) {
      const senderContact: Record<string, unknown> = {
        locationId,
        source: "EV Calculator share (sender)",
      };
      const sput = (k: string, v: string) => { if (v && String(v).trim()) senderContact[k] = String(v).trim(); };
      sput("firstName", senderName); sput("name", senderName);
      sput("email", senderEmail); sput("phone", senderPhone);
      sput("website", shareUrl);
      const senderRes = await ghl("/contacts/upsert", { method: "POST", body: JSON.stringify(senderContact) })
        .catch(() => null); // non-blocking
      const sender = await senderRes?.json().catch(() => null);
      const senderId = sender?.contact?.id ?? sender?.id;
      if (senderId) await addTags(senderId, ["website-lead", "calculator-share-sender", "source:calculator-share-sender"]);
    }

    // An event submission becomes a DRAFT event, so an editor reviews it in
    // /admin/content/events like anything else, and Slack gets the details with
    // Approve / Reject links. Its own Slack message replaces the generic lead
    // alert — two posts for one submission is noise, and this one says more.
    if (formType === "list-event") {
      const posted = await handleEventSubmission({
        rest, contactId,
        name, email, phone: phone || mobile, company,
      });
      // Fall through to the normal alert only if the event path could not post
      // its own — otherwise the submission would land in Slack twice.
      if (posted) { res.status(200).json({ ok: true, contactId }); return; }
    }

    // Internal Slack alert with the GHL contact link (once, on a real submission;
    // for the chatbot, only when the chat is done).
    await notifySlack({
      formType, contactId,
      name, email, phone: phone || mobile, company,
      subject: subject || topic, message, transcript,
    });

    res.status(200).json({ ok: true, contactId });
  } catch (err) {
    console.error("GHL proxy error", err);
    res.status(500).json({ error: "proxy error" });
  }
}
