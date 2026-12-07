// Outreach email: "is your listing right?" (step 1), two short bumps, and any
// templates editors write in the CMS.
// Pure — no I/O — so every variant is unit-tested (api/_outreach-email.test.ts).
//
// CAN-SPAM: every variant carries the mailing address, a one-click unsubscribe
// link and the List-Unsubscribe headers, and the subject says what the email is
// about. Rendering throws without a mailing address rather than send without one.

import { blocksFrom, blocksToHtml, type EmailBlock } from "./_email-blocks.js";
import type { CustomValue, ListingFacts, NewsItem, OutreachContact, OutreachSettings, OutreachTemplate, RenderedEmail } from "./_outreach-types.js";
export type { OutreachTemplate, CustomValue, NewsItem };

export const SITE = "https://electrifyingtheus.com";

// The look of the organisation's GoHighLevel newsletters: banner, white 600px card, blue buttons, teal rule, gray footer.
const BRAND = { blue: "#0d4ab2", ink: "#222222", muted: "#5b6b7c", line: "#eaeaea", bg: "#fafafa", teal: "#007c89", foot: "#f3f3f3" };
const FONT = "Arial,Helvetica,sans-serif";
const BANNER = `${SITE}/email-banner.jpg`;
const ABOUT = "Electrifying The US is a groundbreaking, national brand-agnostic partnership/initiative transforming how Americans understand and embrace multimodal Zero-Emission Mobility and Clean Energy. We unite utilities, automakers, community organizations, labor unions, consumers and more in a shared mission. Our members and partners are dedicated to advancing transportation electrification and clean energy across the country.";
const TAGLINE = "Charging the nation toward a sustainable future through clean energy and multimodal transportation electrification.";
/** "Follow us" links; an entry shows only once it has a URL. Icons are PNGs in public/email-icons/<name>.png (add the file with the URL). */
const SOCIAL: { name: string; url: string }[] = [
  { name: "website", url: "https://electrifyingtheus.com/" },
  { name: "facebook", url: "https://www.facebook.com/people/Electrifying-The-US/61590278580953/" }, { name: "instagram", url: "https://www.instagram.com/electrifyingtheus_/" }, { name: "linkedin", url: "https://www.linkedin.com/company/electrifyingtheus/" },
  { name: "tiktok", url: "https://www.tiktok.com/@electrifyingtheus_" }, { name: "youtube", url: "https://www.youtube.com/@ElectrifyingTheUS" },
];

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const utm = (c: OutreachContact) =>
  `utm_source=outreach&utm_medium=email&utm_campaign=verify-listing&utm_content=${encodeURIComponent(c.id)}`;

export const listingUrl = (c: OutreachContact) =>
  `${SITE}/rebates-incentives?state=${encodeURIComponent(c.state ?? "")}&${utm(c)}`;
export const correctionUrl = (c: OutreachContact) => `${listingUrl(c)}&correct=1&c=${encodeURIComponent(c.id)}`;
export const unsubscribeUrl = (c: OutreachContact) => `${SITE}/unsubscribe?t=${encodeURIComponent(c.unsub_token)}`;
/** For the List-Unsubscribe header: mail apps POST here server-side (RFC 8058), so it must be the API, not the SPA page. */
export const oneClickUnsubscribeUrl = (c: OutreachContact) => `${SITE}/api/lead?unsub=${encodeURIComponent(c.unsub_token)}`;

function firstSubject(c: OutreachContact, f: ListingFacts): string {
  if (f.kind === "utility") return `Is ${c.org}'s EV rebate listed correctly?`;
  if (c.org_kind === "utility") return `Is ${c.org}'s EV program missing from our ${f.stateName} listings?`;
  return `${f.stateName} EV incentives: is anything missing?`;
}

const INTRO = "Electrifying the US is a free guide that helps drivers find EV incentives.";
/** "We list 3 programs in Ohio" / "1 program" / nothing yet — 36 states have no state programs listed. */
const weList = (f: ListingFacts) =>
  f.count ? `We list ${f.count} program${f.count === 1 ? "" : "s"} in ${f.stateName}` : `We don't list any ${f.stateName} programs yet`;

/** The adaptive intro of the "verify" email ({listing_paragraph}), as lines. */
function firstBody(c: OutreachContact, f: ListingFacts): string[] {
  if (f.kind === "utility") {
    return [
      `Electrifying the US is a free guide that helps drivers find EV incentives. We list these ${c.org} programs:`,
      ...f.programs.map((p) => `• ${p}`),
      "Is anything out of date or missing? A quick correction keeps drivers in your area from missing out.",
    ];
  }
  if (c.org_kind === "utility") {
    return [
      f.count ? `${INTRO} ${weList(f)}, but nothing from ${c.org} yet.` : `${INTRO} ${weList(f)}, including from ${c.org}.`,
      "If you run an EV rebate, charger program or EV rate, we'd like to add it so drivers in your territory can find it.",
    ];
  }
  return [
    f.count ? `${INTRO} ${weList(f)}. Is anything missing?` : `${INTRO} ${weList(f)}.`,
    "You know the local programs better than anyone. A quick note helps every driver in the state who checks our listings.",
  ];
}

const greeting = (c: OutreachContact) =>
  c.name.trim() ? `Hi ${c.name.trim().split(/\s+/)[0]},` : `Hello ${c.org} team,`;

// ── Templates ────────────────────────────────────────────────────────────────
// Editors edit these in the CMS (stored in site_settings "outreach".templates).
// Whatever a template says, the sign-off, mailing address, unsubscribe link and
// List-Unsubscribe headers are added here and cannot be removed.

/** The newsletter-style first email: their listing, then the latest articles. Built in the visual builder. */
export const NEWSLETTER_BLOCKS: EmailBlock[] = [
  { id: "nlhead", type: "heading", text: "EV incentives in {state}", size: "large", align: "center", color: BRAND.ink },
  { id: "nlhi", type: "text", text: "{greeting}", align: "left" },
  { id: "nllist", type: "listing", which: "listing_paragraph" },
  { id: "nlline", type: "divider", color: BRAND.line },
  { id: "nlnews", type: "news", heading: "What's new on Electrifying the US" },
  { id: "nlask", type: "text", text: "Is anything about your programs out of date or missing? The button below takes a minute, and we'll update the listing.", align: "left" },
];

export const DEFAULT_TEMPLATES: OutreachTemplate[] = [
  { id: "verify", name: "Verify your listing", kind: "first", subject: "{listing_subject}",
    body: "{greeting}\n\n{listing_paragraph}", cta: "correction", ctaLabel: "" },
  { id: "follow-up", name: "First follow-up", kind: "follow-up", subject: "Following up: {listing_subject}",
    body: "{greeting}\n\nBumping this in case it got buried. Is our listing for you accurate?", cta: "correction", ctaLabel: "" },
  { id: "last-note", name: "Last note", kind: "follow-up", subject: "Following up: {listing_subject}",
    body: "{greeting}\n\nLast note from me on this. If anything about your programs should change on our site, the link below is the quickest way.",
    cta: "correction", ctaLabel: "" },
  { id: "listing-news", name: "Listing + latest news (newsletter)", kind: "first", subject: "{listing_subject}",
    preheader: "Your listing on Electrifying the US, plus what's new on the site.",
    format: "html", body: blocksToHtml(NEWSLETTER_BLOCKS), blocks: NEWSLETTER_BLOCKS, cta: "correction", ctaLabel: "" },
];
const DEFAULT_FOR_STEP: Record<1 | 2 | 3, string> = { 1: "verify", 2: "follow-up", 3: "last-note" };
export const defaultTemplateFor = (step: 1 | 2 | 3): OutreachTemplate => DEFAULT_TEMPLATES.find((t) => t.id === DEFAULT_FOR_STEP[step])!;

/** Placeholders an editor may use. The two block ones must sit alone in their paragraph. */
export const PLACEHOLDERS = ["greeting", "first_name", "org", "state", "program_count", "programs",
  "listing_line", "listing_paragraph", "listing_subject", "news"] as const;
const BLOCK = ["programs", "listing_paragraph", "news"];

// ── News ({news}): up to 3 site articles, picked per batch ─────────────────────
export const MAX_NEWS = 3;
export const newsUrl = (slug: string) =>
  `${SITE}/news/${encodeURIComponent(slug)}?utm_source=outreach&utm_medium=email&utm_campaign=news`;
const oneLine = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** News items from a request: at most 3, well-formed slugs only, text capped. */
export function cleanNews(v: unknown): NewsItem[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const slug = typeof r.slug === "string" ? r.slug : "";
    const title = oneLine(r.title, 140);
    const img = typeof r.image === "string" ? r.image.trim().slice(0, 500) : "";
    const image = /^(https:\/\/[^\s"'<>]+|\/[\w./~%-]+)$/.test(img) ? img : "";
    return /^[a-z0-9-]{1,120}$/.test(slug) && title ? [{ slug, title, summary: oneLine(r.summary, 200), ...(image ? { image } : {}) }] : [];
  }).slice(0, MAX_NEWS);
}
const newsText = (news: NewsItem[]) => news.map((n) => [`• ${n.title}`, ...(n.summary ? [n.summary] : []), newsUrl(n.slug)].join("\n")).join("\n\n");
// shortcut: built-in posts use hashed /assets/ paths, so an image changed in a later deploy breaks it in emails already sent; host article images in Media if that matters.
const absImage = (src: string) => (src.startsWith("/") ? `${SITE}${src}` : src);
// Each article (team review, 2026-12-08): centered linked title, its picture, the summary in body text,
// a "Read more" button (every mention of our work gets a call to action), and a rule between articles.
const newsHtml = (news: NewsItem[]) => news.map((n) => {
  const url = esc(newsUrl(n.slug));
  return `<div class="news-item" style="margin:0 0 8px">
 <p style="margin:0 0 10px;text-align:center"><a href="${url}" style="color:${BRAND.blue};font-weight:700;font-size:17px">${esc(n.title)}</a></p>${n.image ? `
 <a href="${url}"><img src="${esc(absImage(n.image))}" alt="${esc(n.title)}" width="564" style="display:block;width:100%;max-width:564px;height:auto;border:0;border-radius:8px;margin:0 0 12px"></a>` : ""}${n.summary ? `
 <p style="margin:0 0 14px">${esc(n.summary)}</p>` : ""}
 <p style="margin:0 0 16px;text-align:center"><a href="${url}" style="display:inline-block;background:${BRAND.blue};color:#fff;text-decoration:none;font-weight:700;padding:10px 22px;border-radius:4px">Read more</a></p>
</div>`;
}).join(`\n<hr style="border:0;border-top:1px solid ${BRAND.line};margin:8px 0 20px">\n`);
// Stands in for the news section among a text template's paragraphs; never reaches an email.
const NEWS_MARK = "\u0000news";
// {name} or {custom.key}. No spaces or colons, so CSS like {color:red} in HTML is left alone.
const TOKEN = /\{([A-Za-z_]+|custom\.[a-z0-9_]+)\}/g;
export const CUSTOM_KEY = /^[a-z0-9_]{1,40}$/;
const paragraphs = (body: string) => body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/** customKeys: the keys defined in Custom values; {custom.x} for any other x is an error. */
export function templateErrors(t: OutreachTemplate, customKeys: string[] = []): string[] {
  const html = t.format === "html";
  const errs: string[] = [];
  if (!t.name?.trim()) errs.push("Name is empty");
  if (!t.subject?.trim()) errs.push("Subject is empty");
  if (!t.body?.trim()) errs.push("Body is empty");
  if ((t.subject ?? "").length > 200) errs.push("Subject is over 200 characters");
  if ((t.preheader ?? "").length > 150) errs.push("Preview text is over 150 characters");
  const max = html ? 20000 : 5000;
  if ((t.body ?? "").length > max) errs.push(`Body is over ${max} characters`);
  if ((t.ctaLabel ?? "").length > 60) errs.push("Button label is over 60 characters");
  const unknown = new Set<string>();
  for (const m of `${t.subject ?? ""}\n${t.preheader ?? ""}\n${t.body ?? ""}\n${t.ctaLabel ?? ""}`.matchAll(TOKEN)) {
    const known = m[1].startsWith("custom.") ? customKeys.includes(m[1].slice(7)) : (PLACEHOLDERS as readonly string[]).includes(m[1]);
    if (!known) unknown.add(m[1]);
  }
  for (const u of unknown) errs.push(`Unknown placeholder {${u}}`);
  // "{ org }", "{greeting" or "{org2}" would go out literally. HTML bodies may hold CSS braces in <style>, so those blocks are skipped.
  const body = html ? (t.body ?? "").replace(/<style\b[\s\S]*?(<\/style\s*>|$)/gi, "") : (t.body ?? "");
  const loose = `${t.subject ?? ""}
${t.preheader ?? ""}
${t.ctaLabel ?? ""}
${body}`.replace(TOKEN, "");
  if (/[{}]/.test(loose)) errs.push("Stray { or } (a placeholder is misspelled or not closed)");
  for (const b of BLOCK) {
    if (`${t.subject ?? ""}\n${t.preheader ?? ""}\n${t.ctaLabel ?? ""}`.includes(`{${b}}`)) errs.push(`{${b}} can only go in the body`);
    if (!html && paragraphs(t.body ?? "").some((p) => p.includes(`{${b}}`) && p !== `{${b}}`)) errs.push(`{${b}} must be on its own paragraph`);
  }
  return errs;
}

const ID = /^[a-z0-9-]{1,40}$/;
/** Stored templates from site_settings, keeping only well-formed ones. */
export function templatesFrom(v: unknown): OutreachTemplate[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((t): t is OutreachTemplate =>
      !!t && typeof t === "object" && typeof t.id === "string" && ID.test(t.id) && typeof t.name === "string"
      && (t.kind === "first" || t.kind === "follow-up") && typeof t.subject === "string" && typeof t.body === "string"
      && (t.cta === "correction" || t.cta === "listing" || t.cta === "none") && typeof (t.ctaLabel ?? "") === "string")
    .map((t) => {
      // Builder templates: the body is always recompiled from the blocks, so the two can never drift apart.
      const blocks = t.format === "html" && Array.isArray(t.blocks) && t.blocks.length ? blocksFrom(t.blocks) : null;
      return { id: t.id, name: t.name, kind: t.kind, subject: t.subject,
        ...(typeof t.preheader === "string" && t.preheader ? { preheader: t.preheader } : {}),
        format: t.format === "html" ? "html" as const : "text" as const, body: blocks ? blocksToHtml(blocks) : t.body,
        ...(blocks ? { blocks } : {}), cta: t.cta, ctaLabel: t.ctaLabel ?? "" };
    });
}

/** Stored custom values, keeping well-formed ones (first of a duplicate key wins). */
export function customValuesFrom(v: unknown): CustomValue[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.filter((x): x is CustomValue => !!x && typeof x === "object" && typeof x.key === "string" && CUSTOM_KEY.test(x.key)
      && typeof x.value === "string" && x.value.length <= 500 && !seen.has(x.key) && !!seen.add(x.key))
    .map((x) => ({ key: x.key, value: x.value }));
}

// shortcut: regex clean-up of editor-written HTML. Editors are trusted CMS users and mail
// apps strip scripts anyway; swap for a DOM sanitiser if untrusted people ever write templates.
const UNSAFE = "script|iframe|object|embed|form|input|button|textarea|select|meta|link|base|frame|frameset|applet";
export const cleanEmailHtml = (h: string) => h
  // Comments and non-content blocks go, closed or not: an unclosed one would swallow or
  // hide the footer (address, unsubscribe link) that the site appends after the body.
  .replace(/<!--[\s\S]*?(-->|$)/g, "")
  .replace(/<(style|title|noscript|template|xmp|plaintext)\b[\s\S]*?(<\/\1\s*>|$)/gi, "")
  .replace(new RegExp(`<(${UNSAFE})\\b[\\s\\S]*?<\\/\\1\\s*>`, "gi"), "")
  .replace(new RegExp(`<\\/?(${UNSAFE})\\b[^>]*>`, "gi"), "")
  .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
  .replace(/\b(href|src|action)\s*=\s*(["']?)\s*(javascript|vbscript|data):[^"'>]*\2/gi, '$1="#"');

const decode = (x: string) => x.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** Plain-text part for an HTML template: paragraphs, bullets and "label (url)" links. */
export const htmlToText = (h: string) => decode(h
  .replace(/<(style|head)\b[\s\S]*?<\/\1\s*>/gi, "")
  .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, u: string, l: string) => `${l} (${u})`)
  .replace(/<br\s*\/?>/gi, "\n")
  .replace(/<li\b[^>]*>/gi, "\n• ")
  .replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, " ") // cells in one row stay on one line, apart
  .replace(/<\/(p|div|h[1-6]|ul|ol|table|tr|blockquote)>/gi, "\n\n")
  .replace(/<[^>]+>/g, ""))
  .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n")
  .replace(/\n{3,}/g, "\n\n").trim();

// Phrases spam filters and wary readers associate with marketing mail.
const SPAMMY = /\b(act now|100% free|risk[- ]free|limited time|buy now|no obligation|winner|cash bonus|guaranteed)\b/i;
const VAGUE_LINK = /^\s*(click here|here|this link|link|read more)\s*$/i;
const GMAIL_CLIP_BYTES = 102 * 1024;

/**
 * Advice for the editor, shown under the template preview. Never blocks saving or sending:
 * templateErrors is the gate. `e` is the email rendered for the contact being previewed.
 */
export function templateWarnings(t: OutreachTemplate, e: RenderedEmail | null, customValues: CustomValue[] = []): string[] {
  const w: string[] = [];
  const html = t.format === "html";
  const body = t.body ?? "";
  const visible = `${t.subject}\n${t.preheader ?? ""}\n${html ? htmlToText(cleanEmailHtml(body)) : body}`;
  const subject = e?.subject ?? t.subject;
  if (subject.length > 70) w.push(`Subject is ${subject.length} characters for this contact. Inboxes cut it off at about 60–70.`);
  if (/^\s*(re|fwd?)\s*:/i.test(t.subject)) w.push(`Subject starts with "Re:" or "Fwd:". It pretends to be a reply, which is misleading and can break CAN-SPAM.`);
  // 3+ capitalised words of 3+ letters on one line of one field: "ACT NOW TODAY", not "NEVI EV DC".
  if (visible.split("\n").some((l) => /\b[A-Z]{3,}([ \t]+[A-Z]{3,}){2,}\b/.test(l))) w.push("Several words in capitals read as shouting and trip spam filters.");
  if (/!!/.test(visible)) w.push(`"!!" reads as shouting and trips spam filters.`);
  const spam = visible.match(SPAMMY);
  if (spam) w.push(`"${spam[0]}" is a phrase spam filters look for.`);
  if (e) {
    // Body and links, without the sign-off and footer the site adds.
    const words = e.text.split(/\n— /)[0].split(/\s+/).filter(Boolean).length;
    if (words > 200) w.push(`Body is ${words} words. Short emails get more replies: aim for under 150.`);
  }
  const links = html ? (cleanEmailHtml(body).match(/<a\b[^>]*\bhref\s*=/gi) ?? []).length : (body.match(/https?:\/\/\S+/gi) ?? []).length;
  const newsLinks = body.includes("{news}") ? 2 : 0; // the editor preview fills {news} with the 2 newest articles
  if (links + newsLinks > 2) w.push(`Body has ${links + newsLinks} links${newsLinks ? " (including the news section)" : ""}, plus the button. More than 2 links looks like marketing to spam filters.`);
  const anchors = html ? [...body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => m[1].replace(/<[^>]+>/g, "")) : [];
  if (/\bclick here\b/i.test(visible) || anchors.some((a) => VAGUE_LINK.test(a)))
    w.push(`"Click here" says nothing about where a link goes. Name the destination, e.g. "See your listing".`);
  if (html && /<img\b(?![^>]*\balt\s*=)[^>]*>/i.test(body)) w.push("An image has no alt text. Many mail apps block images, so say what it shows (alt=\"\" if it's decoration).");
  if (html && /\b(href|src)\s*=\s*["']?\s*(javascript|vbscript|data):/i.test(body)) w.push("A link uses javascript:, vbscript: or data:. It is removed when the email is sent.");
  if (html && /<style\b/i.test(body)) w.push("<style> blocks are removed before sending, and many mail apps ignore them. Put styles inline (style=\"…\").");
  if (html && new RegExp(`<(${UNSAFE})\\b`, "i").test(body)) w.push("Scripts, forms, buttons and embeds are removed before sending.");
  if (e) {
    const kb = new TextEncoder().encode(e.html).length;
    if (kb > GMAIL_CLIP_BYTES) w.push(`Email is ${Math.round(kb / 1024)} KB. Gmail cuts off emails over about 102 KB and hides the rest, including the unsubscribe link.`);
  }
  const used = new Set([...`${t.subject}\n${t.preheader ?? ""}\n${body}\n${t.ctaLabel}`.matchAll(/\{custom\.([a-z0-9_]+)\}/g)].map((m) => m[1]));
  for (const v of customValues) if (used.has(v.key) && !v.value.trim()) w.push(`{custom.${v.key}} is blank, so it adds nothing to the email.`);
  return w;
}

export type ListedTemplate = OutreachTemplate & { builtIn: boolean; edited: boolean };
/** Built-ins (with any stored edits) first, then custom templates. */
export function mergeTemplates(stored: OutreachTemplate[]): ListedTemplate[] {
  const byId = new Map(stored.map((t) => [t.id, t]));
  const builtIns = DEFAULT_TEMPLATES.map((d) => {
    const e = byId.get(d.id);
    return e ? { ...e, builtIn: true, edited: true } : { ...d, builtIn: true, edited: false };
  });
  const custom = stored
    .filter((t) => !DEFAULT_TEMPLATES.some((d) => d.id === t.id))
    .map((t) => ({ ...t, builtIn: false, edited: false }));
  return [...builtIns, ...custom];
}

export function renderOutreachEmail(
  c: OutreachContact,
  step: 1 | 2 | 3,
  f: ListingFacts,
  s: OutreachSettings,
  t: OutreachTemplate = defaultTemplateFor(step),
  news: NewsItem[] = [],
): RenderedEmail {
  const address = s.mailingAddress.trim();
  if (!address) throw new Error("Outreach emails need a mailing address (CAN-SPAM). Set it in the Outreach settings.");
  const custom = s.customValues ?? [];
  const errs = templateErrors(t, custom.map((v) => v.key));
  if (errs.length) throw new Error(errs.join("; "));

  const values: Record<string, string> = {
    greeting: greeting(c),
    first_name: c.name.trim().split(/\s+/)[0] || "there",
    org: c.org,
    state: f.stateName,
    program_count: String(f.count),
    listing_line: weList(f),
    listing_subject: firstSubject(c, f),
    ...Object.fromEntries(custom.map((v) => [`custom.${v.key}`, v.value])),
  };
  const fill = (x: string) => x.replace(TOKEN, (_, k: string) => values[k] ?? "");
  // Each paragraph becomes lines: text joins them with "\n", HTML gives each a <p>.
  const blocks: string[][] = paragraphs(t.body)
    .map((p) =>
      p === "{listing_paragraph}" ? firstBody(c, f)
      : p === "{programs}" ? f.programs.map((x) => `• ${x}`)
      : p === "{news}" ? (news.length ? [NEWS_MARK] : [])
      : p.split("\n").map((l) => fill(l.trim())))
    .filter((b) => b.length);

  const subject = fill(t.subject).trim();
  const preheader = fill(t.preheader ?? "").trim();
  const autoLabel = t.cta === "listing" ? "See the listing"
    : f.kind === "utility" || c.org_kind !== "utility" ? "Suggest a correction" : "Add your program";
  const label = fill(t.ctaLabel).trim() || autoLabel;
  // "Add your program" opens the site's form in add mode rather than "Something is wrong".
  const addMode = t.cta === "correction" && f.kind !== "utility" && c.org_kind === "utility";
  const ctaUrl = t.cta === "listing" ? listingUrl(c) : `${correctionUrl(c)}${addMode ? "&kind=add" : ""}`;
  const unsub = unsubscribeUrl(c);
  const footer = `${s.senderName} · ${address}\nDon't want these emails? Unsubscribe: ${unsub}`;

  const links =
    t.cta === "none" ? []
    : t.cta === "listing" ? [`${label}: ${ctaUrl}`]
    // A first email also offers the listing itself; follow-ups stay to one link.
    : [...(t.kind === "first" ? [`See the listing: ${listingUrl(c)}`] : []), `${label}: ${ctaUrl}`];

  // HTML templates: the editor's markup with every value escaped; block placeholders become HTML.
  const lineHtml = (lines: string[]) => {
    const out: string[] = []; let ul: string[] = [];
    const flush = () => { if (ul.length) out.push(`<ul style="margin:0 0 14px;padding-left:20px">${ul.join("")}</ul>`); ul = []; };
    for (const l of lines) {
      if (l.startsWith("• ")) ul.push(`<li>${esc(l.slice(2))}</li>`);
      else { flush(); out.push(`<p style="margin:0 0 14px">${esc(l)}</p>`); }
    }
    flush();
    return out.join("");
  };
  const bodyHtml = t.format === "html"
    ? cleanEmailHtml(t.body).replace(TOKEN, (_, k: string) =>
      k === "programs" ? lineHtml(f.programs.map((x) => `• ${x}`))
      : k === "news" ? newsHtml(news)
      : k === "listing_paragraph" ? lineHtml(firstBody(c, f))
      : esc(values[k] ?? ""))
    : "";

  const text = [
    t.format === "html" ? htmlToText(bodyHtml) : blocks.map((b) => (b[0] === NEWS_MARK ? newsText(news) : b.join("\n"))).join("\n\n"),
    "",
    ...(links.length ? [...links, ""] : []),
    `— ${s.senderName}`,
    "",
    footer,
  ].join("\n");

  const p = (x: string) => `<p style="margin:0 0 14px">${esc(x)}</p>`;
  const button = t.cta === "none" ? "" : `
   <p style="margin:8px 0 24px">
    <a href="${esc(ctaUrl)}" style="display:inline-block;background:${BRAND.blue};color:#fff;text-decoration:none;
     font-weight:700;padding:12px 24px;border-radius:4px">${esc(label)}</a>${t.cta === "correction" && t.kind === "first" ? `
    &nbsp; <a href="${esc(listingUrl(c))}" style="color:${BRAND.blue}">See the listing</a>` : ""}</p>`;
  // Preview text: hidden, then padded with invisible characters so inboxes don't pull body text in after it.
  const pre = preheader ? `
 <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${BRAND.bg}">${esc(preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>` : "";
  const social = SOCIAL.filter((x) => x.url);
  const follow = social.length ? `
   <p style="margin:24px 0 10px;font-size:16px;font-weight:700;letter-spacing:.5px">FOLLOW US</p>
   <p style="margin:0 0 24px">${social.map((x) => `<a href="${esc(x.url)}" style="display:inline-block;margin:0 6px"><img src="${SITE}/email-icons/${x.name}.png" alt="${x.name}" width="25" height="25" style="border:0"></a>`).join("")}</p>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:24px 0;background:${BRAND.bg};
 font:15px/1.6 ${FONT};color:${BRAND.ink}">${pre}
 <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#fff">
  <tr><td style="padding:18px 18px 0">
   <a href="${SITE}/?${utm(c)}"><img src="${BANNER}" alt="Electrifying The US" width="564" style="display:block;width:100%;max-width:564px;height:auto;border:0;border-radius:12px"></a>
   <div style="border-top:2px solid ${BRAND.teal};margin:10px 0 0"></div>
  </td></tr>
  <tr><td style="padding:24px 18px 8px">
   ${t.format === "html" ? bodyHtml : blocks.map((b) => (b[0] === NEWS_MARK ? newsHtml(news) : b.map(p).join("\n   "))).join("\n   ")}${button}
   <p style="margin:0 0 8px">— ${esc(s.senderName)}</p>
  </td></tr>
  <tr><td style="padding:0 18px;text-align:center">
   <div style="border-top:2px solid ${BRAND.teal};margin:16px 0 20px"></div>
   <p style="margin:0;font-style:italic;text-align:justify">${esc(ABOUT)}</p>${follow || "<p style=\"margin:0 0 20px\"></p>"}
  </td></tr>
  <tr><td style="padding:16px 18px;background:${BRAND.foot};text-align:center;font-size:12px;line-height:1.6;color:${BRAND.muted}">
   <p style="margin:0 0 10px">${esc(TAGLINE)}</p>
   <p style="margin:0 0 10px;font-weight:700;color:${BRAND.ink}">Learn more at <a href="${SITE}/?${utm(c)}" style="color:${BRAND.ink}">ElectrifyingTheUS.com</a></p>
   <p style="margin:0">${esc(s.senderName)} · ${esc(address)}<br>
    Don't want these emails? <a href="${esc(unsub)}" style="color:${BRAND.teal}">Unsubscribe</a></p>
  </td></tr>
 </table>
</body></html>`;

  return {
    subject,
    text,
    html,
    headers: {
      "List-Unsubscribe": `<${oneClickUnsubscribeUrl(c)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
