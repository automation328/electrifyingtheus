// A small HTML code editor with syntax colours and no dependency: a real
// <textarea> (so labels, undo, paste and screen readers work as usual) with
// transparent text, laid over a <pre> that draws the same text in colour.
// Both use identical font, padding and wrapping so they line up.

import { useRef, type ChangeEvent } from "react";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Comments, tag names, quoted strings, {placeholders}, attribute names (before =), tag ends.
const TOKEN = /(<!--[\s\S]*?-->)|(<\/?[a-zA-Z][\w-]*)|("[^"\n]*"|'[^'\n]*')|(\{[A-Za-z_][\w.]*\})|([a-zA-Z_:][\w:.-]*)(?=\s*=)|(\/?>)/g;
const CLS = ["text-slate-400 italic", "text-sky-300", "text-emerald-300", "text-fuchsia-300 font-semibold", "text-amber-200", "text-sky-300"];

/** The code as escaped HTML with coloured spans. Exported for tests. */
export function highlightHtml(code: string): string {
  let out = "";
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index));
    const group = m.slice(1).findIndex((g) => g !== undefined);
    out += `<span class="${CLS[group]}">${esc(m[0])}</span>`;
    last = m.index! + m[0].length;
  }
  return out + esc(code.slice(last));
}

// Both layers reserve the same scrollbar gutter, so text wraps at the same column once the textarea scrolls.
const SHARED = "m-0 p-3 font-mono text-[13px] leading-5 whitespace-pre-wrap break-words [tab-size:2] [scrollbar-gutter:stable]";

interface Props {
  id: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  describedBy?: string;
}

const CodeEditor = ({ id, value, onChange, rows = 14, describedBy }: Props) => {
  const pre = useRef<HTMLPreElement>(null);
  return (
    <div className="relative rounded-lg border border-border bg-slate-950 overflow-hidden">
      <pre
        ref={pre}
        aria-hidden="true"
        className={`${SHARED} pointer-events-none absolute inset-0 overflow-hidden text-slate-100`}
        // Escaped by highlightHtml; the trailing newline keeps a final empty line visible.
        dangerouslySetInnerHTML={{ __html: `${highlightHtml(value)}\n` }}
      />
      <textarea
        id={id}
        value={value}
        onChange={onChange}
        rows={rows}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-describedby={describedBy}
        onScroll={(e) => { if (pre.current) { pre.current.scrollTop = e.currentTarget.scrollTop; pre.current.scrollLeft = e.currentTarget.scrollLeft; } }}
        className={`${SHARED} relative block w-full resize-y bg-transparent text-transparent caret-white selection:bg-sky-500/40 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary`}
      />
    </div>
  );
};

export default CodeEditor;
