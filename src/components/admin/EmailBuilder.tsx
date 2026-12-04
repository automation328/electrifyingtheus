// Visual email builder for Outreach templates (Mailchimp-style): pick blocks from
// the palette (click, or drag onto the canvas), reorder by dragging or with the
// arrow buttons, and edit the selected block's content and style in place.
// The blocks compile to email-safe HTML in api/_email-blocks.ts; the template
// preview beside this renders that HTML exactly as a contact would get it.

import { useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Bold, Copy, GripVertical, Heading, Image as ImageIcon, Link2, ListChecks, Minus, MousePointerClick,
  MoveVertical, Newspaper, Trash2, Type, Upload,
} from "lucide-react";
import { BLOCK_TYPES, newEmailBlock, MAX_BLOCKS, type BlockType, type EmailBlock, type Align } from "../../../api/_email-blocks";
import { uploadImage } from "@/lib/admin-api";

const field = "rounded-lg border border-slate-500 bg-card px-2.5 py-1.5 text-sm";
const label = "block text-xs font-semibold text-muted-foreground mb-1";
const iconBtn = "inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed";

const META: Record<BlockType, { name: string; icon: typeof Type; hint: string }> = {
  heading: { name: "Heading", icon: Heading, hint: "A title" },
  text: { name: "Text", icon: Type, hint: "Paragraphs, bold, links" },
  button: { name: "Button", icon: MousePointerClick, hint: "A link styled as a button" },
  image: { name: "Image", icon: ImageIcon, hint: "Upload or link a picture" },
  divider: { name: "Divider", icon: Minus, hint: "A thin line" },
  spacer: { name: "Spacer", icon: MoveVertical, hint: "Empty space" },
  listing: { name: "Listing", icon: ListChecks, hint: "Their programs, filled in per contact" },
  news: { name: "News", icon: Newspaper, hint: "Latest articles from the News page, picked per batch" },
};

const summary = (b: EmailBlock): string => {
  switch (b.type) {
    case "heading": return b.text || "Empty heading";
    case "text": return b.text.replace(/\s+/g, " ").slice(0, 90) || "Empty text";
    case "button": return `${b.label || "No label"} → ${b.url || "no link"}`;
    case "image": return b.src ? (b.alt || "Image with no alt text") : "No image yet";
    case "divider": return "Line";
    case "spacer": return `${b.height}px of space`;
    case "news": return `${b.heading ? `${b.heading} · ` : ""}{news}: latest articles, picked when you send`;
    case "listing": return b.which === "programs" ? "{programs}: up to 3 programs as a list" : "{listing_paragraph}: the standard intro, adapted per contact";
  }
};

const DRAG_NEW = "application/x-email-block-new";
const DRAG_MOVE = "application/x-email-block-move";

export default function EmailBuilder({ blocks, onChange, mergeTags }: {
  blocks: EmailBlock[]; onChange: (next: EmailBlock[]) => void; mergeTags: string[];
}) {
  const [selected, setSelected] = useState<string>(blocks[0]?.id ?? "");
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [armed, setArmed] = useState("");
  const [status, setStatus] = useState("");
  // Handlers read the latest blocks from here, so two quick edits never overwrite each other.
  const latest = useRef(blocks);
  latest.current = blocks;

  const put = (next: EmailBlock[], msg?: string) => { onChange(next); if (msg) setStatus(msg); };
  const add = (type: BlockType, at = latest.current.length) => {
    if (latest.current.length >= MAX_BLOCKS) return setStatus(`An email can have up to ${MAX_BLOCKS} blocks.`);
    const b = newEmailBlock(type);
    const next = [...latest.current]; next.splice(at, 0, b);
    put(next, `${META[type].name} block added.`); setSelected(b.id);
  };
  const move = (from: number, to: number) => {
    const cur = latest.current;
    if (to < 0 || to > cur.length || from === to || from + 1 === to) return;
    const next = [...cur]; const [b] = next.splice(from, 1); next.splice(to > from ? to - 1 : to, 0, b);
    put(next, `${META[b.type].name} moved to position ${next.indexOf(b) + 1} of ${next.length}.`);
  };
  const update = (id: string, patch: Partial<EmailBlock>) =>
    put(latest.current.map((b) => (b.id === id ? ({ ...b, ...patch } as EmailBlock) : b)));
  const remove = (i: number) => {
    const cur = latest.current; const b = cur[i];
    put(cur.filter((_, j) => j !== i), `${META[b.type].name} block deleted.`);
    setSelected(cur[i + 1]?.id ?? cur[i - 1]?.id ?? "");
  };
  const duplicate = (i: number) => {
    const cur = latest.current; const copy = { ...cur[i], id: newEmailBlock(cur[i].type).id } as EmailBlock;
    put([...cur.slice(0, i + 1), copy, ...cur.slice(i + 1)], `${META[copy.type].name} block duplicated.`); setSelected(copy.id);
  };

  const onDrop = (e: React.DragEvent, at: number) => {
    e.preventDefault(); setDropAt(null); setArmed("");
    const type = e.dataTransfer.getData(DRAG_NEW) as BlockType;
    if (BLOCK_TYPES.includes(type)) return add(type, at);
    const from = Number(e.dataTransfer.getData(DRAG_MOVE));
    if (e.dataTransfer.types.includes(DRAG_MOVE) && Number.isInteger(from)) move(from, at);
  };
  const over = (e: React.DragEvent, at: number) => {
    if (!e.dataTransfer.types.includes(DRAG_NEW) && !e.dataTransfer.types.includes(DRAG_MOVE)) return;
    e.preventDefault(); if (dropAt !== at) setDropAt(at);
  };

  return (
    <div className="space-y-2 min-w-0">
      <div role="group" aria-labelledby="eb-palette" className="flex flex-wrap items-center gap-1.5">
        <span id="eb-palette" className="text-xs font-semibold text-muted-foreground mr-1">Add a block <span className="font-normal">(click, or drag into the email):</span></span>
        {BLOCK_TYPES.map((t) => { const M = META[t]; return (
          <button key={t} type="button" draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_NEW, t); e.dataTransfer.effectAllowed = "copy"; }}
            onClick={() => add(t)} aria-label={`Add ${M.name} block`} title={M.hint}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm font-semibold text-foreground hover:bg-muted cursor-grab active:cursor-grabbing">
            <M.icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />{M.name}
          </button>); })}
      </div>

      <div className="min-w-0">
        <p className="sr-only" role="status" aria-live="polite">{status}</p>
        <ol aria-label="Email blocks" className="rounded-xl border border-dashed border-border bg-muted/30 p-2 space-y-1.5 min-h-[160px]"
          onDragOver={(e) => over(e, latest.current.length)} onDrop={(e) => onDrop(e, dropAt ?? latest.current.length)}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null); }}>
          {!blocks.length && <li className="py-10 text-center text-sm text-muted-foreground">Drag a block here, or click one on the left.</li>}
          {blocks.map((b, i) => {
            const M = META[b.type]; const open = selected === b.id;
            return (
              <li key={b.id} draggable={armed === b.id}
                onDragStart={(e) => { e.dataTransfer.setData(DRAG_MOVE, String(i)); e.dataTransfer.effectAllowed = "move"; }}
                onDragEnd={() => { setArmed(""); setDropAt(null); }}
                onDragOver={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); over(e, e.clientY < r.top + r.height / 2 ? i : i + 1); }}
                onDrop={(e) => { e.stopPropagation(); onDrop(e, dropAt ?? i); }}
                className={`relative rounded-lg border bg-card ${open ? "border-primary ring-1 ring-primary" : "border-border"}`}>
                {dropAt === i && <span aria-hidden="true" className="absolute -top-1 left-2 right-2 h-0.5 rounded bg-primary" />}
                {dropAt === i + 1 && i === blocks.length - 1 && <span aria-hidden="true" className="absolute -bottom-1 left-2 right-2 h-0.5 rounded bg-primary" />}
                <div className="flex min-w-0 items-center gap-1 px-1.5 py-1">
                  <span title="Drag to reorder" aria-hidden="true" onMouseDown={() => setArmed(b.id)} onMouseUp={() => setArmed("")}
                    className="inline-flex h-7 w-6 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"><GripVertical className="h-4 w-4" /></span>
                  <button type="button" aria-expanded={open} onClick={() => setSelected(open ? "" : b.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-muted">
                    <M.icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="font-semibold text-foreground">{M.name}</span>
                    <span className="truncate text-muted-foreground">{summary(b)}</span>
                  </button>
                  <button type="button" className={iconBtn} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${M.name} block ${i + 1} up`}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className={iconBtn} disabled={i === blocks.length - 1} onClick={() => move(i, i + 2)} aria-label={`Move ${M.name} block ${i + 1} down`}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className={iconBtn} onClick={() => duplicate(i)} aria-label={`Duplicate ${M.name} block ${i + 1}`}><Copy className="h-4 w-4" /></button>
                  <button type="button" className={iconBtn} onClick={() => remove(i)} aria-label={`Delete ${M.name} block ${i + 1}`}><Trash2 className="h-4 w-4" /></button>
                </div>
                {open && <div className="border-t border-border p-3"><BlockFields block={b} update={(p) => update(b.id, p)} mergeTags={mergeTags} /></div>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function AlignField({ id, value, onChange }: { id: string; value: Align; onChange: (a: Align) => void }) {
  return (
    <span role="group" aria-label="Alignment" id={id} className="inline-flex rounded-lg border border-border p-0.5">
      {(["left", "center", "right"] as Align[]).map((a) => (
        <button key={a} type="button" aria-pressed={value === a} onClick={() => onChange(a)}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize ${value === a ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}>{a}</button>
      ))}
    </span>
  );
}

/** Bold, link and merge-tag tools for a text box; each edits at the caret or around the selection. */
function TextTools({ boxId, value, onChange, mergeTags, rich = true }: {
  boxId: string; value: string; onChange: (v: string) => void; mergeTags: string[]; rich?: boolean;
}) {
  const edit = (fn: (sel: string) => { text: string; caret?: number }) => {
    const el = document.getElementById(boxId) as HTMLTextAreaElement | HTMLInputElement | null;
    const start = el?.selectionStart ?? value.length; const end = el?.selectionEnd ?? start;
    const r = fn(value.slice(start, end));
    onChange(value.slice(0, start) + r.text + value.slice(end));
    requestAnimationFrame(() => { const x = document.getElementById(boxId) as HTMLTextAreaElement | null; const c = start + (r.caret ?? r.text.length); x?.focus(); x?.setSelectionRange(c, c); });
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {rich && <>
        <button type="button" className={`${iconBtn} border border-border`} aria-label="Bold" title="Bold (**text**)"
          onClick={() => edit((s) => ({ text: `**${s || "bold text"}**` }))}><Bold className="h-3.5 w-3.5" /></button>
        <button type="button" className={`${iconBtn} border border-border`} aria-label="Link" title="Link ([label](https://…))"
          onClick={() => edit((s) => ({ text: `[${s || "link text"}](https://)`, caret: `[${s || "link text"}](https://`.length }))}><Link2 className="h-3.5 w-3.5" /></button>
      </>}
      <label htmlFor={`${boxId}-tag`} className="sr-only">Insert a merge tag</label>
      <select id={`${boxId}-tag`} value="" className={`${field} py-1 text-xs`}
        onChange={(e) => { const t = e.target.value; if (t) edit(() => ({ text: `{${t}}` })); }}>
        <option value="">Insert merge tag…</option>
        {mergeTags.map((t) => <option key={t} value={t}>{`{${t}}`}</option>)}
      </select>
    </div>
  );
}

function BlockFields({ block: b, update, mergeTags }: { block: EmailBlock; update: (p: Partial<EmailBlock>) => void; mergeTags: string[] }) {
  const id = `eb-${b.id}`;
  const [uploading, setUploading] = useState(""); // "" idle, "…" busy, else an error
  const inlineTags = mergeTags.filter((t) => t !== "programs" && t !== "listing_paragraph" && t !== "news");
  switch (b.type) {
    case "heading": return (
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor={`${id}-text`} className={label}>Heading text</label>
          <input id={`${id}-text`} value={b.text} onChange={(e) => update({ text: e.target.value })} className={`${field} w-full`} />
          <div className="mt-1.5"><TextTools boxId={`${id}-text`} value={b.text} onChange={(text) => update({ text })} mergeTags={inlineTags} rich={false} /></div></div>
        <div><label htmlFor={`${id}-size`} className={label}>Size</label>
          <select id={`${id}-size`} value={b.size} onChange={(e) => update({ size: e.target.value as "large" | "medium" })} className={`${field} w-full`}>
            <option value="large">Large</option><option value="medium">Medium</option></select></div>
        <div><label htmlFor={`${id}-color`} className={label}>Color</label>
          <input id={`${id}-color`} type="color" value={b.color} onChange={(e) => update({ color: e.target.value })} className="h-9 w-16 rounded border border-border" /></div>
        <div><span className={label}>Alignment</span><AlignField id={`${id}-align`} value={b.align} onChange={(align) => update({ align })} /></div>
      </div>);
    case "text": return (
      <div className="space-y-2">
        <TextTools boxId={`${id}-text`} value={b.text} onChange={(text) => update({ text })} mergeTags={inlineTags} />
        <label htmlFor={`${id}-text`} className="sr-only">Text</label>
        <textarea id={`${id}-text`} rows={6} value={b.text} onChange={(e) => update({ text: e.target.value })} className={`${field} w-full`}
          aria-describedby={`${id}-help`} />
        <p id={`${id}-help`} className="text-xs text-muted-foreground">Blank line = new paragraph. **Bold** and [link text](https://…) work.</p>
        <div><span className={label}>Alignment</span><AlignField id={`${id}-align`} value={b.align} onChange={(align) => update({ align })} /></div>
      </div>);
    case "button": return (
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label htmlFor={`${id}-label`} className={label}>Button text</label>
          <input id={`${id}-label`} value={b.label} maxLength={60} onChange={(e) => update({ label: e.target.value })} className={`${field} w-full`} /></div>
        <div><label htmlFor={`${id}-url`} className={label}>Link (https://…, mailto:… or {"{custom.name}"})</label>
          <input id={`${id}-url`} value={b.url} onChange={(e) => update({ url: e.target.value })} className={`${field} w-full`} inputMode="url" /></div>
        <div><label htmlFor={`${id}-color`} className={label}>Color</label>
          <input id={`${id}-color`} type="color" value={b.color} onChange={(e) => update({ color: e.target.value })} className="h-9 w-16 rounded border border-border" /></div>
        <div><span className={label}>Alignment</span><AlignField id={`${id}-align`} value={b.align} onChange={(align) => update({ align })} /></div>
        <p className="sm:col-span-2 text-xs text-muted-foreground">The template's own button (Suggest a correction) is still added after the email unless you set Button to "No button".</p>
      </div>);
    case "image": return (
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="sm:col-span-2 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[220px]"><label htmlFor={`${id}-src`} className={label}>Image address (https://…)</label>
            <input id={`${id}-src`} value={b.src} onChange={(e) => update({ src: e.target.value })} className={`${field} w-full`} inputMode="url" /></div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-semibold hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
            <Upload className="h-4 w-4" aria-hidden="true" />{uploading === "…" ? "Uploading…" : "Upload"}
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" disabled={uploading === "…"}
              onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (!f) return;
                setUploading("…");
                try { update({ src: await uploadImage(f) }); setUploading(""); } catch (err) { setUploading(err instanceof Error ? err.message : "Upload failed."); }
              }} />
          </label>
        </div>
        {uploading && uploading !== "…" && <p role="alert" className="sm:col-span-2 text-sm text-destructive">{uploading}</p>}
        <div className="sm:col-span-2"><label htmlFor={`${id}-alt`} className={label}>Alt text (what the image shows, for people whose mail app blocks images)</label>
          <input id={`${id}-alt`} value={b.alt} onChange={(e) => update({ alt: e.target.value })} className={`${field} w-full`} /></div>
        <div><label htmlFor={`${id}-width`} className={label}>Width (px, max 496)</label>
          <input id={`${id}-width`} type="number" min={40} max={496} value={b.width} onChange={(e) => update({ width: Number(e.target.value) })} className={`${field} w-full`} /></div>
        <div><label htmlFor={`${id}-url`} className={label}>Link when clicked (optional)</label>
          <input id={`${id}-url`} value={b.url} onChange={(e) => update({ url: e.target.value })} className={`${field} w-full`} inputMode="url" /></div>
        <div><span className={label}>Alignment</span><AlignField id={`${id}-align`} value={b.align} onChange={(align) => update({ align })} /></div>
      </div>);
    case "divider": return (
      <div><label htmlFor={`${id}-color`} className={label}>Line color</label>
        <input id={`${id}-color`} type="color" value={b.color} onChange={(e) => update({ color: e.target.value })} className="h-9 w-16 rounded border border-border" /></div>);
    case "spacer": return (
      <div><label htmlFor={`${id}-height`} className={label}>Height: {b.height}px</label>
        <input id={`${id}-height`} type="range" min={4} max={120} step={4} value={b.height} onChange={(e) => update({ height: Number(e.target.value) })} className="w-full max-w-xs" /></div>);
    case "news": return (
      <div className="space-y-1">
        <label htmlFor={`${id}-heading`} className={label}>Heading above the articles (optional)</label>
        <input id={`${id}-heading`} value={b.heading} maxLength={120} onChange={(e) => update({ heading: e.target.value })} className={`${field} w-full`} />
        <p className="text-xs text-muted-foreground">Up to 3 articles from the News page, each a linked title with a one-line summary. You pick them when you preview a batch (the 2 newest if you don't). The preview here shows the 2 newest.</p>
      </div>);
    case "listing": return (
      <div><label htmlFor={`${id}-which`} className={label}>What to show</label>
        <select id={`${id}-which`} value={b.which} onChange={(e) => update({ which: e.target.value as "listing_paragraph" | "programs" })} className={`${field} w-full`}>
          <option value="listing_paragraph">Standard intro, adapted to who they are</option>
          <option value="programs">Up to 3 programs we list, as bullets</option>
        </select>
        <p className="mt-1 text-xs text-muted-foreground">Filled in for each contact when the email is sent. See the preview for an example.</p></div>);
  }
}
