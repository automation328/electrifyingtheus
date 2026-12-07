// The Outreach visual email builder (Mailchimp-style): a template is a list of
// blocks, compiled here to the inline-styled HTML every mail app renders.
//
// Pure, and shared by the CMS (live preview) and the server (validation), so
// the builder never needs a separate send path: a builder template is saved as
// an ordinary HTML template whose `body` is blocksToHtml(blocks), with the
// blocks kept beside it so the editor can reopen it in the builder.
// Placeholders ({org}, {custom.x}) pass through untouched; the renderer in
// api/_outreach-email.ts fills and escapes them like any HTML template.

export type Align = "left" | "center" | "right";

export type EmailBlock =
  | { id: string; type: "heading"; text: string; size: "large" | "medium"; align: Align; color: string }
  | { id: string; type: "text"; text: string; align: Align }
  | { id: string; type: "button"; label: string; url: string; align: Align; color: string }
  | { id: string; type: "image"; src: string; alt: string; width: number; url: string; align: Align }
  | { id: string; type: "divider"; color: string }
  | { id: string; type: "spacer"; height: number }
  | { id: string; type: "listing"; which: "listing_paragraph" | "programs" }
  | { id: string; type: "news"; heading: string };

export type BlockType = EmailBlock["type"];
export const BLOCK_TYPES: BlockType[] = ["heading", "text", "button", "image", "divider", "spacer", "listing", "news"];

const INK = "#16202c";
const BLUE = "#0d4ab2";
const LINE = "#e3e9f0";
const COLOR = /^#[0-9a-f]{6}$/i;
const ALIGNS: Align[] = ["left", "center", "right"];
export const MAX_BLOCKS = 60;

const newId = () => Math.random().toString(36).slice(2, 10);

/** A block of this type with sensible starting content. */
export function newEmailBlock(type: BlockType): EmailBlock {
  const id = newId();
  switch (type) {
    case "heading": return { id, type, text: "EV incentives in {state}", size: "large", align: "center", color: INK };
    case "text": return { id, type, text: "{greeting}\n\nWrite your message here.", align: "left" };
    case "button": return { id, type, label: "See the listing", url: "https://electrifyingtheus.com/rebates-incentives", align: "left", color: BLUE };
    case "image": return { id, type, src: "", alt: "", width: 496, url: "", align: "center" };
    case "divider": return { id, type, color: LINE };
    case "spacer": return { id, type, height: 24 };
    case "listing": return { id, type, which: "listing_paragraph" };
    case "news": return { id, type, heading: "What's new on Electrifying the US" };
  }
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// A link is a web or mail address, or exactly one custom value ({custom.booking_link}) holding one.
const SAFE_URL = /^(https?:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+|\{custom\.[a-z0-9_]+\})$/i;
export const safeUrl = (u: string) => (SAFE_URL.test(u.trim()) ? u.trim() : "");
const color = (c: string, fallback: string) => (COLOR.test(c) ? c : fallback);
const clamp = (n: number, lo: number, hi: number, d: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d);

/** Text block: blank line = new paragraph, **bold**, and [label](https://link). Everything else is escaped. */
export function inlineText(s: string): string {
  return esc(s)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
      const u = safeUrl(url.replace(/&amp;/g, "&"));
      return u ? `<a href="${esc(u)}" style="color:${BLUE}">${label}</a>` : m;
    })
    .replace(/\n/g, "<br>");
}

function blockHtml(b: EmailBlock): string {
  switch (b.type) {
    case "heading": {
      const big = b.size === "large";
      return `<h${big ? 1 : 2} style="margin:0 0 14px;font-size:${big ? 26 : 20}px;line-height:1.3;color:${color(b.color, INK)};text-align:${b.align}">${inlineText(b.text)}</h${big ? 1 : 2}>`;
    }
    case "text":
      return b.text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
        // Block placeholders are filled with their own <p>/<ul>, so they must not sit inside one.
        .map((p) => (/^\{(listing_paragraph|programs|news)\}$/.test(p) ? p : `<p style="margin:0 0 14px;text-align:${b.align}">${inlineText(p)}</p>`)).join("\n");
    case "button": {
      const url = safeUrl(b.url);
      if (!url || !b.label.trim()) return "";
      return `<p style="margin:8px 0 20px;text-align:${b.align}"><a href="${esc(url)}" style="display:inline-block;background:${color(b.color, BLUE)};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${inlineText(b.label)}</a></p>`;
    }
    case "image": {
      const src = safeUrl(b.src);
      if (!src || src.startsWith("mailto:")) return "";
      const w = clamp(b.width, 40, 496, 496);
      const img = `<img src="${esc(src)}" alt="${esc(b.alt)}" width="${w}" style="display:inline-block;max-width:100%;height:auto;border:0">`;
      const link = safeUrl(b.url);
      return `<p style="margin:0 0 16px;text-align:${b.align}">${link ? `<a href="${esc(link)}">${img}</a>` : img}</p>`;
    }
    case "divider": return `<hr style="border:0;border-top:1px solid ${color(b.color, LINE)};margin:20px 0">`;
    case "spacer": { const h = clamp(b.height, 4, 120, 24); return `<div style="height:${h}px;line-height:${h}px;font-size:1px">&nbsp;</div>`; }
    case "listing": return `{${b.which}}`;
    // The articles are picked per batch and filled in when the email is sent.
    case "news": return `${b.heading.trim() ? `<h2 style="margin:8px 0 16px;font-size:20px;line-height:1.3;color:${INK};text-align:center">${inlineText(b.heading)}</h2>\n` : ""}{news}`;
  }
}

export const blocksToHtml = (blocks: EmailBlock[]) => blocks.map(blockHtml).filter(Boolean).join("\n");

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const align = (v: unknown): Align => (ALIGNS.includes(v as Align) ? (v as Align) : "left");

/** Stored or posted blocks, keeping only well-formed ones (unknown types are dropped). */
export function blocksFrom(v: unknown): EmailBlock[] {
  if (!Array.isArray(v)) return [];
  const out: EmailBlock[] = [];
  for (const raw of v.slice(0, MAX_BLOCKS)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = /^[a-z0-9]{1,16}$/.test(String(r.id)) ? String(r.id) : newId();
    switch (r.type) {
      case "heading": out.push({ id, type: "heading", text: str(r.text, 300), size: r.size === "medium" ? "medium" : "large", align: align(r.align), color: color(str(r.color, 7), INK) }); break;
      case "text": out.push({ id, type: "text", text: str(r.text, 5000), align: align(r.align) }); break;
      case "button": out.push({ id, type: "button", label: str(r.label, 60), url: str(r.url, 500), align: align(r.align), color: color(str(r.color, 7), BLUE) }); break;
      case "image": out.push({ id, type: "image", src: str(r.src, 500), alt: str(r.alt, 200), width: clamp(Number(r.width), 40, 496, 496), url: str(r.url, 500), align: align(r.align) }); break;
      case "divider": out.push({ id, type: "divider", color: color(str(r.color, 7), LINE) }); break;
      case "spacer": out.push({ id, type: "spacer", height: clamp(Number(r.height), 4, 120, 24) }); break;
      case "listing": out.push({ id, type: "listing", which: r.which === "programs" ? "programs" : "listing_paragraph" }); break;
      case "news": out.push({ id, type: "news", heading: str(r.heading, 120) }); break;
    }
  }
  return out;
}

/** Plain-text or HTML body → blocks, for switching an existing template into the builder. Keeps words and placeholders. */
export function blocksFromText(body: string): EmailBlock[] {
  const paras = body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out: EmailBlock[] = [];
  let text: string[] = [];
  const flush = () => { if (text.length) out.push({ ...(newEmailBlock("text") as Extract<EmailBlock, { type: "text" }>), text: text.join("\n\n") }); text = []; };
  for (const p of paras) {
    const m = p.match(/^\{(listing_paragraph|programs|news)\}$/);
    if (m?.[1] === "news") { flush(); out.push({ id: newId(), type: "news", heading: "" }); }
    else if (m) { flush(); out.push({ id: newId(), type: "listing", which: m[1] as "listing_paragraph" | "programs" }); } else text.push(p);
  }
  flush();
  return out.length ? out : [newEmailBlock("text")];
}
