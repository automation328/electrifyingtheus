// Outreach — find utility / EV contacts, approve them, and email them about
// their listing. Spec: docs/superpowers/specs/2026-12-03-outreach-design.md
//
// Nothing sends on its own. An editor selects contacts, picks a template, clicks
// Preview (server plans the batch: suppression, daily cap, follow-up timing),
// may tweak the subject/body for this batch, then clicks Send. Templates are
// edited/created in the Templates panel (stored in site_settings "outreach").

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, Loader2, AlertCircle, Search, Download, Plus, RefreshCw, Settings2, ExternalLink, X, FileText, Braces, Monitor, Smartphone, LayoutTemplate } from "lucide-react";
import CodeEditor from "@/components/admin/CodeEditor";
import EmailBuilder from "@/components/admin/EmailBuilder";
import { blocksToHtml, blocksFromText, newEmailBlock, type EmailBlock } from "../../../api/_email-blocks";
import PageHeader from "@/components/admin/PageHeader";
import { Button } from "@/components/ui/button";
import {
  outreachList, outreachAdd, outreachUpdate, outreachApprove, outreachSuppress, outreachImport, outreachPreview, outreachSend, outreachCheck, outreachTestSend,
  outreachSearch, outreachFindInbox, outreachImportRows, outreachMarkReplied, type OutreachSearchResult, type OutreachSearchSource, type OutreachListFilter,
  listRows, insertRow, updateRow, type OutreachRow, type OutreachStep, type OutreachExclusion, type OutreachListedTemplate,
} from "@/lib/admin-api";
import { templateErrors, templateWarnings, PLACEHOLDERS, renderOutreachEmail, htmlToText, CUSTOM_KEY } from "../../../api/_outreach-email";
import { listingFactsFor } from "@/lib/outreach-listing";
import { usePosts } from "@/hooks/use-content";
import { SAMPLE_TEMPLATES } from "@/lib/outreach-samples";
import { STATE_NAMES } from "@/data/incentives";
import type { CustomValue, ListingFacts, NewsItem, OrgKind, OutreachSettings, OutreachTemplate, RenderedEmail } from "../../../api/_outreach-types";

const STATUSES = ["new", "approved", "emailed", "replied", "corrected", "unsubscribed", "bounced", "rejected"] as const;
const REASON: Record<OutreachExclusion["reason"], string> = {
  suppressed: "unsubscribed or bounced",
  cap: "over today's limit",
  not_approved: "not approved / wrong stage",
  too_soon: "follow-up not due yet (4 days)",
  done: "already received this step",
  no_facts: "no state set, so no listing to show",
};
const KIND_LABEL: Record<OrgKind, string> = { utility: "Utility", clean_cities: "Clean Cities", state_office: "State office", dealer: "Dealer", other: "Other" };
const field = "rounded-lg border border-slate-500 bg-card px-2.5 py-1.5 text-sm";
const chip = (on: boolean) =>
  `text-xs font-semibold rounded-full px-3 py-1.5 border transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");
const DEFAULT_ID: Record<OutreachStep, string> = { 1: "verify", 2: "follow-up", 3: "last-note" };
const kindFor = (step: OutreachStep): OutreachTemplate["kind"] => (step === 1 ? "first" : "follow-up");
type Draft = { subject: string; body: string };

/** An article's excerpt as a one-line summary: whole words, at most 200 characters. */
const summaryOf = (x: string) => {
  const t = x.replace(/\s+/g, " ").trim();
  return t.length <= 200 ? t : `${t.slice(0, 197).replace(/\s+\S*$/, "")}…`;
};
const MAX_NEWS = 3;

const OutreachManager = () => {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [sentFilter, setSentFilter] = useState<OutreachListFilter["sent"] | "">("");
  const [clickedFilter, setClickedFilter] = useState<OutreachListFilter["clicked"] | "">("");
  const [sort, setSort] = useState<{ key: NonNullable<OutreachListFilter["sort"]>; dir: "asc" | "desc" } | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["outreach", status, term, stateFilter, kindFilter, sentFilter, clickedFilter, sort?.key, sort?.dir],
    // Keep the table mounted while a new sort/filter loads, so a focused sort button keeps focus.
    placeholderData: keepPreviousData,
    queryFn: () => outreachList({
      status: status || undefined, q: term || undefined, state: stateFilter || undefined, org_kind: kindFilter || undefined,
      sent: sentFilter || undefined, clicked: clickedFilter || undefined, ...(sort ? { sort: sort.key, dir: sort.dir } : {}),
    }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["outreach"] });
  const rows = data?.rows ?? [];
  const settings = data?.settings;
  const templates = data?.templates ?? [];

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [step, setStep] = useState<OutreachStep>(1);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState<{ send: string[]; excluded: OutreachExclusion[]; sample: RenderedEmail | null; remainingToday: number; warning?: string } | null>(null);
  const [panel, setPanel] = useState<"" | "find" | "import" | "add" | "settings" | "templates" | "custom">("");
  const [templateId, setTemplateId] = useState(DEFAULT_ID[1]);
  // The subject/body being edited for this batch, and the version the preview shows.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [previewed, setPreviewed] = useState<Draft | null>(null);
  // {news}: the same articles the News page lists, newest first.
  const { posts } = usePosts();
  const newsItems = useMemo((): NewsItem[] => [...posts]
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, 10).map((p) => ({ slug: p.slug, title: p.title, summary: summaryOf(p.excerpt ?? ""), image: p.image })), [posts]);
  const newestNews = useMemo(() => newsItems.slice(0, 2), [newsItems]);
  // Per-batch picks (null = the 2 newest) and the articles the current preview showed: Send uses exactly those.
  const [newsPicks, setNewsPicks] = useState<string[] | null>(null);
  const [previewedNews, setPreviewedNews] = useState<NewsItem[] | null>(null);
  const pickedNews = newsPicks ? newsItems.filter((n) => newsPicks.includes(n.slug)) : newestNews;
  const batchNews = (draft?.body ?? templates.find((t) => t.id === templateId)?.body ?? "").includes("{news}");
  const newsDirty = batchNews && !!previewedNews && previewedNews.map((n) => n.slug).join() !== pickedNews.map((n) => n.slug).join();
  const dirty = (!!draft && !!previewed && (draft.subject !== previewed.subject || draft.body !== previewed.body)) || newsDirty;
  const [confirmSuppress, setConfirmSuppress] = useState("");
  const [editing, setEditing] = useState<OutreachRow | null>(null);
  // Follow-ups: replies reach the reply-to inbox, not this page, so the editor confirms they checked it.
  const [inboxChecked, setInboxChecked] = useState(false);
  const [repliedText, setRepliedText] = useState("");

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice({ tone: "ok", text: msg });
      refresh();
    } catch (e) {
      const code = e instanceof Error ? e.message : String(e);
      setNotice({ tone: "err", text: ERROR_TEXT[code] ?? code });
    } finally { setBusy(""); }
  };

  const facts = useMemo(() => {
    const out: Record<string, ListingFacts> = {};
    for (const r of rows) if (selected.has(r.id)) { const f = listingFactsFor(r); if (f) out[r.id] = f; }
    return out;
  }, [rows, selected]);
  const ids = [...selected];
  // Any selection change voids the preview: Send must go only to the people it showed.
  // Selected contacts the "Approve selected" button would change.
  const toApprove = rows.filter((r) => selected.has(r.id) && (r.status === "new" || r.status === "rejected")).map((r) => r.id);
  const toggle = (id: string) => { setPreview(null); setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); };
  // A filter change hides rows: drop the selection so nobody hidden is previewed or emailed.
  const refilter = (f: () => void) => { setSelected(new Set()); setPreview(null); f(); };
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const choice = (d: Draft | null, news: NewsItem[] | null) => ({ templateId, ...(d ? { override: d } : {}), ...(news?.length ? { news } : {}) });
  const batchHtml = templates.find((t) => t.id === templateId)?.format === "html";
  // Preview resets the draft to the saved template; "Update preview" keeps the edits.
  const doPreview = (keepEdits = false) => run("preview", async () => {
    const saved = templates.find((t) => t.id === templateId);
    const d = keepEdits && draft ? draft : saved ? { subject: saved.subject, body: saved.body } : null;
    const news = (d?.body ?? "").includes("{news}") ? pickedNews : null;
    const p = await outreachPreview(ids, step, facts, choice(d, news));
    setPreview(p); setInboxChecked(false);
    setDraft(d); setPreviewed(d); setPreviewedNews(news);
    return `Preview ready: ${p.send.length} will be sent${p.excluded.length ? `, ${p.excluded.length} skipped` : ""}. Review it below before sending.`;
  });
  const doSend = () => run("send", async () => {
    const r = await outreachSend(preview?.send ?? [], step, facts, choice(previewed, previewedNews));
    setPreview(null); setSelected(new Set()); setDraft(null); setPreviewed(null); setPreviewedNews(null); setNewsPicks(null);
    return `Sent ${r.sent}${r.failed.length ? `, ${r.failed.length} failed (${r.failed[0].error})` : ""}${r.excluded.length ? `, ${r.excluded.length} skipped` : ""}.`;
  });

  const doMarkReplied = () => run("replied", async () => {
    const r = await outreachMarkReplied(repliedText);
    setRepliedText(""); setPreview(null);
    const missing = r.notFound.length ? ` Not in your contacts: ${r.notFound.slice(0, 5).join(", ")}${r.notFound.length > 5 ? "…" : ""}.` : "";
    return `Marked ${r.marked} as replied.${r.skipped ? ` ${r.skipped} had another status and were left as they are.` : ""}${missing} Preview again to update the batch.`;
  });

  return (
    <div>
      <PageHeader icon={Send} title="Outreach" count={rows.length || undefined}
        subtitle={<>Email utility and EV contacts to check their listing. Sent today: <strong>{data?.sentToday ?? 0}</strong> of {settings?.dailyCap ?? 30}.</>}
        actions={<div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" aria-expanded={panel === "find"} onClick={() => setPanel(panel === "find" ? "" : "find")}><Search className="w-4 h-4" /> Find contacts</Button>
          <Button variant="outline" size="sm" aria-expanded={panel === "import"} onClick={() => setPanel(panel === "import" ? "" : "import")}><Download className="w-4 h-4" /> Import</Button>
          <Button variant="outline" size="sm" aria-expanded={panel === "add"} onClick={() => setPanel(panel === "add" ? "" : "add")}><Plus className="w-4 h-4" /> Add contact</Button>
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => run("check", async () => { const r = await outreachCheck(); return `Checked ${r.checked} sends: ${r.bounced} bounced, ${r.complained} complaints (now suppressed)${r.unknown ? `. ${r.unknown} could not be checked; run it again later` : ""}.`; })}>
            <RefreshCw className="w-4 h-4" /> Check deliveries</Button>
          <Button variant="outline" size="sm" aria-expanded={panel === "templates"} onClick={() => setPanel(panel === "templates" ? "" : "templates")}><FileText className="w-4 h-4" /> Templates</Button>
          <Button variant="outline" size="sm" aria-expanded={panel === "custom"} onClick={() => setPanel(panel === "custom" ? "" : "custom")}><Braces className="w-4 h-4" /> Custom values</Button>
          <Button variant="outline" size="sm" aria-expanded={panel === "settings"} onClick={() => setPanel(panel === "settings" ? "" : "settings")}><Settings2 className="w-4 h-4" /> Settings</Button>
        </div>} />

      {/* Always mounted, so success messages are announced (a region inserted with its text often isn't). */}
      <div role="status" aria-live="polite" className="sr-only">{notice?.tone === "ok" ? notice.text : ""}</div>
      {notice && (
        <div role={notice.tone === "err" ? "alert" : undefined} className={`rounded-xl border px-4 py-3 text-sm mb-4 flex items-start gap-2 ${notice.tone === "err" ? "border-red-300 bg-red-50 text-red-900" : "border-green-300 bg-green-50 text-green-900"}`}>
          {notice.tone === "err" && <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}<span className="flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {settings && !settings.mailingAddress.trim() && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm mb-4">
          Add your mailing address in Settings before sending. US law (CAN-SPAM) requires it in every email.
        </div>
      )}
      {settings && settings.mailingAddress.trim() && !settings.replyTo.trim() && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm mb-4">
          Add a reply-to inbox in Settings before sending. Replies are how people correct a listing or ask to be removed.
        </div>
      )}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-900 px-4 py-3 text-sm mb-4">{error instanceof Error ? error.message : "Couldn't load contacts."}</div>}

      {panel === "import" && <ImportPanel busy={busy} run={run} />}
      {panel === "find" && <FindPanel busy={busy} run={run} />}
      {panel === "add" && <AddPanel busy={busy} run={run} onDone={() => setPanel("")} />}
      {panel === "settings" && settings && <SettingsPanel initial={settings} busy={busy} run={run} />}
      {panel === "templates" && <TemplatesPanel templates={templates} busy={busy} run={run} rows={rows} settings={settings} news={newestNews} />}
      {panel === "custom" && <CustomValuesPanel initial={settings?.customValues ?? []} templates={templates} busy={busy} run={run} />}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <form onSubmit={(e) => { e.preventDefault(); refilter(() => setTerm(q.trim())); }} className="relative flex-1 min-w-[14rem]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, organization or email…" aria-label="Search contacts"
            className="w-full rounded-xl border border-slate-500 bg-card pl-9 pr-3 py-2 text-sm" />
        </form>
        <select aria-label="Filter by state" value={stateFilter} onChange={(e) => refilter(() => setStateFilter(e.target.value))} className={`${field} py-2`}>
          <option value="">All states</option>
          {Object.keys(STATE_NAMES).sort().map((st) => <option key={st} value={st}>{st} · {STATE_NAMES[st]}</option>)}
        </select>
        <select aria-label="Filter by type" value={kindFilter} onChange={(e) => refilter(() => setKindFilter(e.target.value))} className={`${field} py-2`}>
          <option value="">All types</option>
          {(Object.keys(KIND_LABEL) as OrgKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <select aria-label="Filter by last sent" value={sentFilter} onChange={(e) => refilter(() => setSentFilter(e.target.value as typeof sentFilter))} className={`${field} py-2`}>
          <option value="">Any last sent</option>
          <option value="never">Never sent</option>
          <option value="7d">Sent in the last 7 days</option>
          <option value="30d">Sent in the last 30 days</option>
          <option value="older">Sent over 30 days ago</option>
        </select>
        <select aria-label="Filter by clicked" value={clickedFilter} onChange={(e) => refilter(() => setClickedFilter(e.target.value as typeof clickedFilter))} className={`${field} py-2`}>
          <option value="">Clicked or not</option>
          <option value="yes">Clicked</option>
          <option value="no">Not clicked</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-4" role="group" aria-label="Filter by status">
        <button type="button" aria-pressed={status === ""} className={chip(status === "")} onClick={() => refilter(() => setStatus(""))}>All</button>
        {STATUSES.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} className={chip(status === s)} onClick={() => refilter(() => setStatus(s))}>
            {s} <span className="tabular-nums">{data?.counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* batch bar */}
      <div className="flex flex-wrap items-center gap-2 mb-4 rounded-xl border border-border bg-card p-3">
        <span className="text-sm text-foreground"><strong>{selected.size}</strong> selected</span>
        <label htmlFor="outreach-step" className="text-sm text-muted-foreground ml-2">Email</label>
        <select id="outreach-step" value={step} onChange={(e) => { const s = Number(e.target.value) as OutreachStep; setStep(s); setTemplateId(DEFAULT_ID[s]); setPreview(null); }} className={field}>
          <option value={1}>1 · Verify your listing</option>
          <option value={2}>2 · First follow-up</option>
          <option value={3}>3 · Last note</option>
        </select>
        {templates.length > 0 && <>
          <label htmlFor="outreach-template" className="text-sm text-muted-foreground ml-2">Template</label>
          <select id="outreach-template" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setPreview(null); }} className={field}>
            {templates.filter((t) => t.kind === kindFor(step)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </>}
        <Button size="sm" disabled={!selected.size || !!busy} onClick={() => doPreview()}>
          {busy === "preview" && <Loader2 className="w-4 h-4 animate-spin" />} Preview
        </Button>
        {toApprove.length > 0 && (
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("approve", async () => {
            const r = await outreachApprove(toApprove);
            setPreview(null);
            return `Approved ${r.approved} contact${r.approved === 1 ? "" : "s"}.`;
          })}>
            {busy === "approve" && <Loader2 className="w-4 h-4 animate-spin" />} Approve selected ({toApprove.length})
          </Button>
        )}
        {selected.size > 0 && <button type="button" className="text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={() => { setSelected(new Set()); setPreview(null); }}>Clear selection</button>}
      </div>

      {preview && (
        <section aria-label="Batch preview" className="rounded-xl border border-primary/40 bg-card p-4 mb-4 space-y-3">
          <p className="text-sm text-foreground">
            <strong>{preview.send.length}</strong> will be sent · {preview.remainingToday} left today
            {preview.excluded.length > 0 && <> · {preview.excluded.length} skipped</>}
          </p>
          {preview.excluded.length > 0 && (
            <ul className="text-sm text-muted-foreground list-disc pl-5">
              {Object.entries(preview.excluded.reduce<Record<string, number>>((m, e) => ({ ...m, [e.reason]: (m[e.reason] ?? 0) + 1 }), {}))
                .map(([r, n]) => <li key={r}>{n} — {REASON[r as OutreachExclusion["reason"]]}</li>)}
            </ul>
          )}
          {preview.sample ? (
            <>
              <p className="text-sm"><span className="text-muted-foreground">Subject:</span> <strong>{preview.sample.subject}</strong></p>
              <iframe title="Email preview" sandbox="" srcDoc={preview.sample.html} className="w-full h-[420px] rounded-lg border border-border bg-white" />
            </>
          ) : preview.warning === "no_mailing_address" && <p role="alert" className="text-sm text-destructive">Add a mailing address in Settings to preview and send.</p>}
          {batchNews && (
            <fieldset className="rounded-lg border border-border p-3 space-y-1.5">
              <legend className="px-1 text-sm font-semibold text-foreground">News for this batch</legend>
              <p className="text-xs text-muted-foreground">Pick up to {MAX_NEWS} articles for {"{news}"}. None picked: the 2 newest. Everyone in this batch gets the same ones.</p>
              {!newsItems.length && <p className="text-sm text-muted-foreground">No published articles yet, so the news section is left out.</p>}
              {newsItems.map((n) => {
                const on = pickedNews.some((x) => x.slug === n.slug);
                return (
                  <label key={n.slug} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={on} disabled={!on && pickedNews.length >= MAX_NEWS}
                      onChange={() => setNewsPicks((cur) => { const base = cur ?? newestNews.map((x) => x.slug); return on ? base.filter((s) => s !== n.slug) : [...base, n.slug]; })} />
                    <span><span className="font-semibold text-foreground">{n.title}</span>{n.summary && <span className="block text-xs text-muted-foreground">{n.summary}</span>}</span>
                  </label>);
              })}
              {newsDirty && <p role="status" className="text-xs text-amber-800">Update the preview to send these articles.</p>}
            </fieldset>
          )}
          {draft && (
            <div className="grid gap-2 rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Edit for this batch only. Saved templates don't change. Placeholders: {[...PLACEHOLDERS, ...(settings?.customValues ?? []).map((v) => `custom.${v.key}`)].map((x) => `{${x}}`).join(" ")}</p>
              <label htmlFor="batch-subject" className="text-xs font-semibold text-muted-foreground">Subject</label>
              <input id="batch-subject" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className={`${field} w-full`} />
              <label htmlFor="batch-body" className="text-xs font-semibold text-muted-foreground">{batchHtml ? "Body (HTML)" : "Body (blank line = new paragraph)"}</label>
              <textarea id="batch-body" rows={6} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className={`${field} w-full font-mono`} />
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={!dirty || !!busy} onClick={() => doPreview(true)}>Update preview</Button>
                {dirty && <span role="status" className="text-xs text-amber-800">Update the preview to send these edits.</span>}
              </div>
            </div>
          )}
          {step > 1 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm text-amber-900">
              <p><strong>Check for replies first.</strong> Replies go to {settings?.replyTo.trim() || "your reply-to inbox"}, not to this page. Anyone marked "replied" gets no follow-up.</p>
              <label htmlFor="replied-emails" className="block text-xs font-semibold">Addresses that replied (paste from your inbox; any text with addresses works)</label>
              <textarea id="replied-emails" rows={2} value={repliedText} onChange={(e) => setRepliedText(e.target.value)} className={`${field} w-full`} />
              <Button type="button" size="sm" variant="outline" disabled={!repliedText.trim() || !!busy} onClick={doMarkReplied}>Mark as replied</Button>
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={inboxChecked} onChange={(e) => setInboxChecked(e.target.checked)} className="h-4 w-4" />
                I checked the reply inbox and marked everyone who replied
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <Button disabled={!preview.send.length || !preview.sample || dirty || !!busy || (step > 1 && !inboxChecked)} onClick={doSend}>
              {busy === "send" && <Loader2 className="w-4 h-4 animate-spin" />} Send {preview.send.length} email{preview.send.length === 1 ? "" : "s"}
            </Button>
            <Button variant="outline" onClick={() => setPreview(null)}>Cancel</Button>
          </div>
        </section>
      )}

      {isLoading ? (
        <div className="py-16 text-center text-muted-foreground"><Loader2 className="w-6 h-6 animate-spin mx-auto" /><span className="sr-only">Loading contacts</span></div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">No contacts yet. Use Import or Add contact.</div>
      ) : (
        <>
        {data?.truncated && (
          <p className="text-sm text-amber-900 mb-2">Showing the newest 500 contacts that match. Narrow the filters or search to see older ones.</p>
        )}
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Outreach contacts</caption>
            <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="p-3"><input type="checkbox" aria-label="Select all contacts shown" checked={allOn}
                  onChange={() => { setPreview(null); setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id))); }} /></th>
                {([["contact", "Contact"], ["state", "State"], ["status", "Status"], ["last_sent", "Last sent"], ["clicked", "Clicked"]] as const).map(([key, label]) => {
                  const on = sort?.key === key;
                  // Dates start newest-first; text starts A to Z. Clicking the same column flips it.
                  const next = on ? (sort!.dir === "asc" ? "desc" : "asc") : key === "last_sent" || key === "clicked" ? "desc" : "asc";
                  return (
                    <th key={key} scope="col" className="p-3" aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}>
                      <button type="button" onClick={() => setSort({ key, dir: next })}
                        className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
                        {label}<span aria-hidden="true">{on ? (sort!.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                <tr className="border-b border-border last:border-0 align-top">
                  <td className="p-3"><input type="checkbox" aria-label={`Select ${r.name || r.org}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                  <td className="p-3 min-w-[16rem]">
                    <div className="font-semibold text-foreground">{r.name || r.org}</div>
                    {r.name && <div className="text-muted-foreground">{r.org}</div>}
                    <div className="text-muted-foreground">{r.email} · {KIND_LABEL[r.org_kind as OrgKind] ?? r.org_kind}{r.utility_key ? ` · ${r.utility_key.toUpperCase()}` : ""}</div>
                    {r.phone && <div className="text-muted-foreground">{r.phone}</div>}
                    {r.source_url && <a href={r.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline text-xs">
                      Source<ExternalLink className="w-3 h-3" aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a>}
                    {r.notes && <div className="text-xs text-muted-foreground mt-1">{r.notes}</div>}
                  </td>
                  <td className="p-3">{r.state ?? "—"}</td>
                  <td className="p-3">{r.status}{r.step > 0 && <span className="text-muted-foreground"> · step {r.step}</span>}</td>
                  <td className="p-3">{fmt(r.last_sent_at)}</td>
                  <td className="p-3">{fmt(r.clicked_at)}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      {(r.status === "new" || r.status === "rejected") && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("u", async () => { await outreachUpdate(r.id, { status: "approved" }); })}>Approve</Button>}
                      {r.status === "new" && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("u", async () => { await outreachUpdate(r.id, { status: "rejected" }); })}>Reject</Button>}
                      {r.status === "emailed" && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("u", async () => { await outreachUpdate(r.id, { status: "replied" }); })}>Mark replied</Button>}
                      <Button size="sm" variant="outline" aria-expanded={editing?.id === r.id} onClick={() => setEditing(editing?.id === r.id ? null : r)}>Edit</Button>
                      {r.status !== "unsubscribed" && r.status !== "bounced" && (confirmSuppress === r.id
                        ? <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => run("s", async () => { await outreachSuppress(r.email); setConfirmSuppress(""); return `${r.email} will never be emailed.`; })}>Confirm: never email</Button>
                        : <Button size="sm" variant="outline" onClick={() => setConfirmSuppress(r.id)}>Suppress</Button>)}
                    </div>
                  </td>
                </tr>
                {editing?.id === r.id && (
                  <tr className="border-b border-border bg-muted/30">
                    <td colSpan={7} className="p-3"><EditRow row={r} busy={busy} run={run} onClose={() => setEditing(null)} /></td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
};

type RunFn = (label: string, fn: () => Promise<string | void>) => Promise<void>;

function ImportPanel({ busy, run }: { busy: string; run: RunFn }) {
  const [url, setUrl] = useState(""); const [org, setOrg] = useState(""); const [state, setState] = useState("");
  const [ccState, setCcState] = useState("");
  return (
    <section aria-label="Import contacts" className="rounded-xl border border-border bg-card p-4 mb-4 space-y-4">
      <div>
        <h2 className="font-semibold text-foreground">Clean Cities coordinators</h2>
        <p className="text-sm text-muted-foreground mb-2">From DOE's public coordinator directory. Already-known and unsubscribed addresses are skipped.</p>
        <div className="flex flex-wrap items-end gap-2">
          <div><label htmlFor="imp-cc-state" className="block text-xs font-semibold text-muted-foreground mb-1">Coordinators in state (optional)</label>
            <input id="imp-cc-state" maxLength={2} value={ccState} onChange={(e) => setCcState(e.target.value)} placeholder="All" className={`${field} w-24 uppercase`} /></div>
          <Button size="sm" disabled={!!busy} onClick={() => run("import", async () => {
            const st = ccState.trim().toUpperCase();
            const r = await outreachImport({ source: "clean-cities", ...(st ? { state: st } : {}) });
            return `Imported ${r.imported}, skipped ${r.skipped}${st ? ` (${st} only)` : ""}.`;
          })}>
            {busy === "import" && <Loader2 className="w-4 h-4 animate-spin" />} Import coordinators</Button>
        </div>
      </div>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run("import", async () => { const r = await outreachImport({ source: "page", url, org, state: state.toUpperCase() }); return `Imported ${r.imported}, skipped ${r.skipped}${r.imported + r.skipped === 0 ? " (no EV or program inbox found on that page)" : ""}.`; }); }}>
        <h2 className="font-semibold text-foreground">A utility's EV page</h2>
        <p className="text-sm text-muted-foreground">Paste the public page that lists their EV program. Only EV, transportation or program inboxes on it are kept.</p>
        <div className="grid gap-2 sm:grid-cols-[2fr_1.5fr_5rem_auto] items-end">
          <div><label htmlFor="imp-url" className="block text-xs font-semibold text-muted-foreground mb-1">Page URL</label><input id="imp-url" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={`${field} w-full`} /></div>
          <div><label htmlFor="imp-org" className="block text-xs font-semibold text-muted-foreground mb-1">Utility name</label><input id="imp-org" required value={org} onChange={(e) => setOrg(e.target.value)} className={`${field} w-full`} /></div>
          <div><label htmlFor="imp-state" className="block text-xs font-semibold text-muted-foreground mb-1">State</label><input id="imp-state" required maxLength={2} value={state} onChange={(e) => setState(e.target.value)} placeholder="OH" className={`${field} w-full uppercase`} /></div>
          <Button type="submit" size="sm" disabled={!!busy}>Import page</Button>
        </div>
      </form>
    </section>
  );
}

// Server error codes an editor can fix, in words.
const ERROR_TEXT: Record<string, string> = {
  duplicate: "Another contact already has that email.",
  suppressed: "That email unsubscribed or bounced, so it can't be used.",
  invalid_email: "That email address isn't valid.",
  invalid_phone: "That phone number isn't valid. Use digits, spaces, + ( ) - and an optional ext.",
  invalid_source_url: "\"Where you found it\" must be a web address starting with http:// or https://.",
  missing_org: "Enter the organization.",
  invalid_state: "State must be 2 letters, like KS.",
  no_reply_to: "Set a reply-to inbox in Settings first.",
  no_emails: "No email addresses found in what you pasted.",
  no_mailing_address: "Add your mailing address in Settings first.",
};

type AddFields = { name: string; role: string; org: string; org_kind: OrgKind; email: string; phone: string; state: string; source_url: string };
const SOURCE_LABEL: Record<OutreachSearchSource, string> = {
  "clean-cities": "Clean Cities coordinators",
  utilities: "Utilities (needs a city)",
  chargers: "Charging stations",
  dealers: "Car dealers (needs a city)",
};
const SOURCE_SHORT: Record<OutreachSearchSource, string> = { "clean-cities": "Clean Cities", utilities: "Utility", chargers: "Charging site", dealers: "Dealer" };

/** Search public sources by state/city; import the results that have an email. */
const INBOX_LOOKUPS = 10;
// shortcut: compares the last two host labels (joesford.example); too loose for co.uk-style domains — fine for US sites.
const baseDomain = (host: string) => host.toLowerCase().replace(/^www\./, "").split(".").slice(-2).join(".");
/** The address to add without review: one on the site's own domain, or the only one the site shows. */
const ownAddress = (emails: string[], website: string) => {
  let host = "";
  try { host = baseDomain(new URL(website).hostname); } catch { /* bad URL: no domain match */ }
  return emails.find((e) => baseDomain(e.split("@")[1] ?? "") === host) ?? (emails.length === 1 ? emails[0] : null);
};

function FindPanel({ busy, run }: { busy: string; run: RunFn }) {
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [sources, setSources] = useState<OutreachSearchSource[]>(["clean-cities", "utilities", "chargers", "dealers"]);
  const [results, setResults] = useState<OutreachSearchResult[] | null>(null);
  const [errors, setErrors] = useState<{ source: OutreachSearchSource; error: string }[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [manual, setManual] = useState<OutreachSearchResult | null>(null);
  const [inboxNote, setInboxNote] = useState<Record<number, string>>({});
  const [radius, setRadius] = useState("15");
  // Result filters (in the browser): indexes stay those of `results`, so picks and notes still line up.
  const [onlyEmail, setOnlyEmail] = useState(false);
  const [kind, setKind] = useState<OutreachSearchSource | "">("");
  const [keyword, setKeyword] = useState("");

  const search = () => run("search", async () => {
    const r = await outreachSearch({ state: state.trim().toUpperCase(), city: city.trim(), sources, radius: Number(radius) });
    setResults(r.results); setErrors(r.errors); setPicked(new Set()); setInboxNote({}); setManual(null);
  });
  const findInbox = (i: number, r: OutreachSearchResult) => run("inbox", async () => {
    const { emails, foundOn } = await outreachFindInbox(r.website!);
    // Keep the page the address came from as its source, so the contact stays traceable.
    if (emails.length) setResults((rs) => rs!.map((x, j) => (j === i ? { ...x, email: emails[0], source_url: foundOn ?? x.source_url } : x)));
    setInboxNote((n) => ({ ...n, [i]: emails.length ? (emails.length > 1 ? `Also found: ${emails.slice(1).join(", ")}` : "") : "No email found on the site." }));
  });
  const importable = (r: OutreachSearchResult) => !!r.email && !r.status;
  const doImport = () => run("import-rows", async () => {
    const rows = (results ?? []).filter((r, i) => live.has(i) && importable(r)).map(toRow);
    const res = await outreachImportRows(rows);
    // Imported (or already-known) rows are contacts now; stop offering them for import.
    setResults((rs) => rs!.map((x, i) => (live.has(i) && importable(x) ? { ...x, status: "contact" } : x)));
    setPicked(new Set());
    return `Imported ${res.imported}, skipped ${res.skipped} (already contacts or unsubscribed)${res.invalid ? `, ${res.invalid} invalid` : ""}.`;
  });
  const toRow = (r: OutreachSearchResult) => ({
    name: r.name, role: r.role, org: r.org, org_kind: r.org_kind, email: r.email!, phone: r.phone, state: r.state, source: r.source, source_url: r.source_url,
  });
  // One click: search, look up missing inboxes, add everything with an email. Contacts come in as
  // "new", so nothing is emailed until an editor approves them.
  const findAndAdd = () => run("find-add", async () => {
    const st = state.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(st)) throw new Error("Enter a 2-letter state first.");
    const r = await outreachSearch({ state: st, city: city.trim(), sources, radius: Number(radius) });
    const rs = [...r.results];
    let looked = 0, found = 0, unsure = 0, failed = 0;
    const eligible = rs.filter((x) => !x.email && !x.status && !!x.website).length;
    // One site at a time, and at most INBOX_LOOKUPS, so we don't hammer anyone's website.
    for (let i = 0; i < rs.length && looked < INBOX_LOOKUPS; i++) {
      const x = rs[i];
      if (x.email || x.status || !x.website) continue;
      looked++;
      try {
        const { emails, foundOn } = await outreachFindInbox(x.website);
        const email = ownAddress(emails, x.website);
        if (email) { found++; rs[i] = { ...x, email, source_url: foundOn ?? x.source_url }; }
        else if (emails.length) unsure++; // several addresses, none on the site's domain: an editor picks
      } catch { failed++; /* blocked (robots.txt) or unreachable; the rest still run */ }
    }
    const add = rs.map((x, i) => [x, i] as const).filter(([x]) => importable(x));
    const res = add.length ? await outreachImportRows(add.map(([x]) => toRow(x))) : { imported: 0, skipped: 0, invalid: 0 };
    const added = new Set(add.map(([, i]) => i));
    setResults(rs.map((x, i) => (added.has(i) ? { ...x, status: "contact" } : x)));
    setErrors(r.errors); setPicked(new Set()); setInboxNote({}); setManual(null);
    return `Found ${rs.length}. Checked ${looked} websites for an email and found ${found}`
      + `${unsure ? `; ${unsure} need a manual look (use Find inbox)` : ""}${failed ? `; ${failed} could not be read` : ""}`
      + `${eligible > looked ? `; ${eligible - looked} more not checked (limit ${INBOX_LOOKUPS})` : ""}. Added ${res.imported} new contacts`
      + `${res.skipped ? `, skipped ${res.skipped} (already contacts or unsubscribed)` : ""}${res.invalid ? `, ${res.invalid} invalid` : ""}.`
      + ` They're marked "new": approve them before sending.`;
  });
  const toggle = (i: number) => setPicked((p) => { const n = new Set(p); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const kw = keyword.trim().toLowerCase();
  const shown = (results ?? []).map((r, i) => [r, i] as const).filter(([r]) =>
    (!onlyEmail || !!r.email) && (!kind || r.source === kind)
    && (!kw || `${r.org} ${r.name} ${r.role} ${r.city ?? ""} ${r.note ?? ""}`.toLowerCase().includes(kw)));
  // Picks hidden by a filter are not imported: only what the editor can see.
  const live = new Set(shown.filter(([, i]) => picked.has(i)).map(([, i]) => i));

  return (
    <section aria-label="Find contacts" className="rounded-xl border border-border bg-card p-4 mb-4 space-y-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <div><label htmlFor="find-state" className="block text-xs font-semibold text-muted-foreground mb-1">State</label>
          <input id="find-state" required maxLength={2} value={state} onChange={(e) => setState(e.target.value)} placeholder="KS" className={`${field} w-20 uppercase`} /></div>
        <div><label htmlFor="find-city" className="block text-xs font-semibold text-muted-foreground mb-1">City (optional)</label>
          <input id="find-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Wichita" className={`${field} w-48`} /></div>
        <div><label htmlFor="find-radius" className="block text-xs font-semibold text-muted-foreground mb-1">Radius (miles, with a city)</label>
          <select id="find-radius" value={radius} onChange={(e) => setRadius(e.target.value)} className={`${field} w-28`}>
            {[5, 10, 15, 25, 50, 100].map((m) => <option key={m} value={m}>{m} mi</option>)}
          </select></div>
        <fieldset className="flex flex-wrap gap-3">
          <legend className="sr-only">Sources</legend>
          {(Object.keys(SOURCE_LABEL) as OutreachSearchSource[]).map((src) => (
            <label key={src} className="inline-flex items-center gap-1.5 text-sm text-foreground">
              <input type="checkbox" checked={sources.includes(src)}
                onChange={() => setSources((ss) => (ss.includes(src) ? ss.filter((x) => x !== src) : [...ss, src]))} />
              {SOURCE_LABEL[src]}
            </label>
          ))}
        </fieldset>
        <Button type="submit" size="sm" disabled={!!busy || !sources.length}>
          {busy === "search" && <Loader2 className="w-4 h-4 animate-spin" />} Search</Button>
        <Button type="button" size="sm" variant="outline" disabled={!!busy || !sources.length} onClick={findAndAdd} aria-describedby="find-add-help">
          {busy === "find-add" && <Loader2 className="w-4 h-4 animate-spin" />} Find &amp; add all</Button>
        <p id="find-add-help" className="basis-full text-xs text-muted-foreground">
          Find &amp; add all searches, checks up to {INBOX_LOOKUPS} websites for a missing email, and adds every result with an email as a new contact. Nothing is emailed until you approve them.
        </p>
      </form>

      {errors.length > 0 && (
        <ul role="alert" className="text-sm text-amber-900 list-disc pl-5">
          {errors.map((e) => <li key={e.source}>{SOURCE_SHORT[e.source]}: {e.error}</li>)}
        </ul>
      )}

      {results && (results.length === 0 ? <p className="text-sm text-muted-foreground">No results.</p> : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="inline-flex items-center gap-1.5 text-sm text-foreground">
              <input type="checkbox" checked={onlyEmail} onChange={(e) => setOnlyEmail(e.target.checked)} /> Only with email</label>
            <div><label htmlFor="find-kind" className="block text-xs font-semibold text-muted-foreground mb-1">Type</label>
              <select id="find-kind" value={kind} onChange={(e) => setKind(e.target.value as OutreachSearchSource | "")} className={field}>
                <option value="">All types</option>
                {(Object.keys(SOURCE_SHORT) as OutreachSearchSource[]).map((k) => <option key={k} value={k}>{SOURCE_SHORT[k]}</option>)}
              </select></div>
            <div><label htmlFor="find-keyword" className="block text-xs font-semibold text-muted-foreground mb-1">Keyword</label>
              <input id="find-keyword" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. Tesla" className={`${field} w-40`} /></div>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-foreground" role="status"><strong>{shown.length}</strong> of {results.length} shown · {results.filter(importable).length} with a new email</p>
            <Button size="sm" disabled={!live.size || !!busy} onClick={doImport}>Import {live.size} selected</Button>
          </div>
          <div className="overflow-x-auto max-h-[480px] overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">Search results</caption>
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground sticky top-0 bg-card">
                <tr className="border-b border-border">
                  <th scope="col" className="p-2"><span className="sr-only">Select</span></th>
                  <th scope="col" className="p-2">Organization</th>
                  <th scope="col" className="p-2">Type</th>
                  <th scope="col" className="p-2">City</th>
                  <th scope="col" className="p-2">Contact</th>
                  <th scope="col" className="p-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(([r, i]) => (
                  <tr key={`${r.source}-${i}`} className="border-b border-border last:border-0 align-top">
                    <td className="p-2">{importable(r) &&
                      <input type="checkbox" aria-label={`Select ${r.org}`} checked={picked.has(i)} onChange={() => toggle(i)} />}</td>
                    <td className="p-2 min-w-[12rem]">
                      <div className="font-semibold text-foreground">{r.org}</div>
                      {r.name && <div className="text-muted-foreground">{r.name}{r.role ? ` · ${r.role}` : ""}</div>}
                    </td>
                    <td className="p-2">{SOURCE_SHORT[r.source]}{r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}</td>
                    <td className="p-2">{r.city ?? "—"}, {r.state}</td>
                    <td className="p-2">
                      {r.email ? <div>{r.email}{r.status && <span className="text-xs text-muted-foreground"> · {r.status === "contact" ? "already a contact" : "unsubscribed"}</span>}</div>
                        : <div className="text-muted-foreground">No email</div>}
                      {r.phone && <div className="text-muted-foreground">{r.phone}</div>}
                      {r.website && <a href={r.website} target="_blank" rel="noopener noreferrer" className="text-primary underline text-xs">Website<span className="sr-only"> of {r.org} (opens in a new tab)</span></a>}
                      {inboxNote[i] && <div className="text-xs text-muted-foreground">{inboxNote[i]}</div>}
                    </td>
                    <td className="p-2">
                      {!r.email && <div className="flex flex-wrap gap-1.5 justify-end">
                        {r.website && <Button size="sm" variant="outline" disabled={!!busy} aria-label={`Find inbox for ${r.org}`} onClick={() => findInbox(i, r)}>Find inbox</Button>}
                        {!r.website && <a className="text-xs text-primary underline self-center" target="_blank" rel="noopener noreferrer"
                          href={`https://www.google.com/search?q=${encodeURIComponent(`${r.org} ${r.state} EV program contact email`)}`}>Search the web<span className="sr-only"> for {r.org} (opens in a new tab)</span></a>}
                        <Button size="sm" variant="outline" aria-label={`Add ${r.org} manually`} onClick={() => setManual(r)}>Add manually</Button>
                      </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ))}

      {manual && (
        <div>
          <p className="text-sm font-semibold text-foreground mb-2">Add {manual.org} — enter the email you found</p>
          <AddPanel key={manual.source_url + manual.org} busy={busy} run={run} onDone={() => setManual(null)}
            initial={{ org: manual.org, org_kind: manual.org_kind, state: manual.state, name: manual.name, role: manual.role, phone: manual.phone ?? "", source_url: manual.website ?? manual.source_url }} />
        </div>
      )}
    </section>
  );
}

function AddPanel({ busy, run, onDone, initial }: { busy: string; run: RunFn; onDone: () => void; initial?: Partial<AddFields> }) {
  const [f, setF] = useState<AddFields>({ name: "", role: "", org: "", org_kind: "utility", email: "", phone: "", state: "", source_url: "", ...initial });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const input = (k: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={`add-${k}`} className="block text-xs font-semibold text-muted-foreground mb-1">{label}</label>
      <input id={`add-${k}`} value={f[k]} onChange={set(k)} className={`${field} w-full`} {...extra} /></div>
  );
  return (
    <form aria-label="Add contact" className="rounded-xl border border-border bg-card p-4 mb-4 grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); run("add", async () => { await outreachAdd({ ...f, state: f.state.toUpperCase() || null }); onDone(); return `Added ${f.email}.`; }); }}>
      {input("name", "Name")}
      {input("role", "Role")}
      {input("org", "Organization", { required: true })}
      <div><label htmlFor="add-org_kind" className="block text-xs font-semibold text-muted-foreground mb-1">Kind</label>
        <select id="add-org_kind" value={f.org_kind} onChange={set("org_kind")} className={`${field} w-full`}>
          {(Object.keys(KIND_LABEL) as OrgKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select></div>
      {input("email", "Email", { type: "email", required: true })}
      {input("phone", "Phone (optional)", { type: "tel" })}
      {input("state", "State (2 letters)", { maxLength: 2 })}
      {input("source_url", "Where you found it (optional web address)", { type: "url" })}
      <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={!!busy}>Add contact</Button></div>
    </form>
  );
}

function EditRow({ row, busy, run, onClose }: { row: OutreachRow; busy: string; run: RunFn; onClose: () => void }) {
  const [f, setF] = useState({
    name: row.name, role: row.role, org: row.org, org_kind: row.org_kind as OrgKind, email: row.email, phone: row.phone ?? "",
    source_url: row.source_url ?? "", state: row.state ?? "", utility_key: row.utility_key ?? "", notes: row.notes,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const id = (k: string) => `e-${k}-${row.id}`;
  const input = (k: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={id(k)} className="block text-xs font-semibold text-muted-foreground mb-1">{label}</label>
      <input id={id(k)} value={f[k]} onChange={set(k)} className={`${field} w-full`} {...extra} /></div>
  );
  return (
    <form aria-label={`Edit ${row.name || row.org}`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-left"
      onSubmit={(e) => { e.preventDefault(); run("edit", async () => {
        await outreachUpdate(row.id, { ...f, state: f.state.toUpperCase() || null, utility_key: f.utility_key || null });
        onClose(); return `Saved ${f.email.trim()}.`;
      }); }}>
      {input("name", "Name")}
      {input("role", "Role")}
      {input("org", "Organization", { required: true })}
      <div><label htmlFor={id("org_kind")} className="block text-xs font-semibold text-muted-foreground mb-1">Kind</label>
        <select id={id("org_kind")} value={f.org_kind} onChange={set("org_kind")} className={`${field} w-full`}>
          {(Object.keys(KIND_LABEL) as OrgKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select></div>
      {input("email", "Email", { type: "email", required: true })}
      {input("phone", "Phone (optional)", { type: "tel" })}
      {input("state", "State (2 letters)", { maxLength: 2, className: `${field} w-full uppercase` })}
      <div><label htmlFor={id("utility_key")} className="block text-xs font-semibold text-muted-foreground mb-1">Listed utility</label>
        <select id={id("utility_key")} value={f.utility_key} onChange={set("utility_key")} className={`${field} w-full`}>
          <option value="">None (not listed by name)</option>
          {["pge", "sce", "sdge", "ladwp", "smud"].map((k) => <option key={k} value={k}>{k.toUpperCase()}</option>)}
        </select></div>
      {input("source_url", "Where you found it (optional web address)", { type: "url" })}
      <div className="sm:col-span-2 lg:col-span-3">{input("notes", "Notes")}</div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-3"><Button size="sm" type="submit" disabled={!!busy}>Save</Button><Button size="sm" type="button" variant="outline" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

function SettingsPanel({ initial, busy, run }: { initial: OutreachSettings; busy: string; run: RunFn }) {
  const [s, setS] = useState(initial);
  const save = () => run("settings", async () => {
    const { templates: _ignored, ...rest } = s; // templates are saved by the Templates panel
    await saveOutreachSettings({ ...rest, dailyCap: Math.max(1, Math.min(500, Math.floor(Number(s.dailyCap) || 30))) });
    return "Outreach settings saved.";
  });
  const row = (k: keyof OutreachSettings, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={`set-${k}`} className="block text-xs font-semibold text-muted-foreground mb-1">{label}</label>
      <input id={`set-${k}`} value={String(s[k])} onChange={(e) => setS((p) => ({ ...p, [k]: k === "dailyCap" ? Number(e.target.value) : e.target.value }))} className={`${field} w-full`} {...extra} /></div>
  );
  return (
    <form aria-label="Outreach settings" className="rounded-xl border border-border bg-card p-4 mb-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="sm:col-span-2">{row("mailingAddress", "Mailing address (shown in every email)", { required: true })}</div>
      {row("senderName", "Sender name")}
      {row("replyTo", "Reply-to email", { type: "email" })}
      {row("dailyCap", "Daily limit", { type: "number", min: 1, max: 500 })}
      <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={!!busy}>Save settings</Button></div>
    </form>
  );
}

/** Merge a change into site_settings "outreach" without dropping the other keys. */
async function saveOutreachSettings(patch: Record<string, unknown>) {
  const existing = (await listRows<{ id: string; key: string; value?: Record<string, unknown> }>("site_settings")).find((r) => r.key === "outreach");
  const value = { ...(existing?.value ?? {}), ...patch };
  if (existing) await updateRow("site_settings", existing.id, { key: "outreach", value });
  else await insertRow("site_settings", { key: "outreach", value });
}

const plain = (t: OutreachTemplate): OutreachTemplate =>
  ({ id: t.id, name: t.name, kind: t.kind, subject: t.subject, ...(t.preheader?.trim() ? { preheader: t.preheader } : {}),
    ...(t.format === "html" ? { format: "html" as const } : {}), body: t.body,
    ...(t.format === "html" && t.blocks?.length ? { blocks: t.blocks } : {}), cta: t.cta, ctaLabel: t.ctaLabel });

/** A builder email to start from: a heading, the greeting, the adaptive intro and a sign-off line. */
const starterBlocks = (): EmailBlock[] => [
  newEmailBlock("heading"),
  { ...(newEmailBlock("text") as Extract<EmailBlock, { type: "text" }>), text: "{greeting}" },
  newEmailBlock("listing"),
  { ...(newEmailBlock("text") as Extract<EmailBlock, { type: "text" }>), text: "If anything is out of date, the button below takes a minute." },
];

/** Switching a body between plain text and HTML keeps its words and placeholders. */
const BLOCK_ALONE = /^\{(programs|listing_paragraph)\}$/;
const escText = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textToHtml = (body: string) => body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  .map((p) => (BLOCK_ALONE.test(p) ? p : `<p>${escText(p).replace(/\n/g, "<br>")}</p>`)).join("\n") || "<p>{greeting}</p>";

// Preview widths: a typical phone, and a desktop mail app's reading pane.
const DEVICES = { desktop: { label: "Desktop", icon: Monitor, width: "100%" }, mobile: { label: "Mobile", icon: Smartphone, width: "375px" } } as const;
const slug = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 34) || "template";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
};
const CTA_LABEL: Record<OutreachTemplate["cta"], string> = { correction: "Suggest a correction (+ See the listing)", listing: "See the listing", none: "No button" };

type PreviewOption = { id: string; label: string; contact: OutreachRow; facts: ListingFacts };
type InsertField = "tpl-subject" | "tpl-preheader" | "tpl-body";
const INSERT_KEY = { "tpl-subject": "subject", "tpl-preheader": "preheader", "tpl-body": "body" } as const;
const INSERT_NAME = { "tpl-subject": "subject", "tpl-preheader": "preview text", "tpl-body": "body" } as const;
const BLOCK_TOKENS = new Set(["programs", "listing_paragraph", "news"]);

// Shown in the template preview when no imported contact has a state yet.
const SAMPLE_CONTACT: OutreachRow = {
  id: "sample", name: "Jane Doe", role: "EV Program Manager", org: "Sample Utility", org_kind: "utility", email: "jane@example.com",
  state: "CA", utility_key: "pge", status: "approved", step: 0, last_sent_at: null, unsub_token: "0".repeat(36),
  source: "sample", source_url: "https://example.com", clicked_at: null, notes: "",
};

function TemplatesPanel({ templates, busy, run, rows, settings, news }: {
  templates: OutreachListedTemplate[]; busy: string; run: RunFn; rows: OutreachRow[]; settings?: OutreachSettings;
  /** The 2 newest articles: what {news} shows in this preview and in test emails. */
  news: NewsItem[];
}) {
  const [form, setForm] = useState<(OutreachTemplate & { isNew: boolean; builtIn: boolean }) | null>(null);
  // Live preview: render the template being edited exactly as the server would, for a real contact.
  // Real contacts first, then made-up examples for the cases that most often read badly.
  const samples = useMemo(() => {
    const real = rows.map((c) => ({ id: c.id, label: `${c.name || c.org} · ${c.state}`, contact: c, facts: listingFactsFor(c) }))
      .filter((o): o is PreviewOption => !!o.facts).slice(0, 100);
    const base = real[0] ?? { id: SAMPLE_CONTACT.id, label: `${SAMPLE_CONTACT.name} · ${SAMPLE_CONTACT.state}`, contact: SAMPLE_CONTACT, facts: listingFactsFor(SAMPLE_CONTACT)! };
    const unlisted = { ...SAMPLE_CONTACT, id: "example-unlisted", name: "Sam Lee", org: "Example Electric Co-op", utility_key: null, state: "KS" };
    const examples: (PreviewOption | null)[] = [
      // Same contact and listing as the first one, without a name: the greeting falls back to "Hello <org> team,".
      { id: "example-no-name", label: "Example: no contact name", contact: { ...base.contact, id: "example-no-name", name: "" }, facts: base.facts },
      ((f) => f && { id: unlisted.id, label: "Example: utility we don't list", contact: unlisted, facts: f })(listingFactsFor(unlisted)),
      { id: "example-no-programs", label: "Example: state with no programs listed",
        contact: { ...SAMPLE_CONTACT, id: "example-no-programs", name: "", org: "Wyoming Energy Office", org_kind: "state_office", utility_key: null, state: "WY" },
        facts: { kind: "state", stateName: "Wyoming", programs: [], count: 0 } },
    ];
    return [...(real.length ? real : [base]), ...examples.filter((o): o is PreviewOption => !!o)];
  }, [rows]);
  const [previewAs, setPreviewAs] = useState("");
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  const [view, setView] = useState<"email" | "text">("email");
  const sample = samples.find((o) => o.id === previewAs) ?? samples[0];
  const rendered = useMemo((): { email: RenderedEmail } | { error: string } => {
    if (!form) return { error: "" };
    try {
      const t = plain({ ...form, name: form.name.trim() || "Preview" });
      const s = { ...(settings ?? { dailyCap: 30, senderName: "Electrifying the US", replyTo: "" }), mailingAddress: settings?.mailingAddress.trim() || "[Your mailing address]" };
      return { email: renderOutreachEmail(sample.contact, form.kind === "first" ? 1 : 2, sample.facts, s, t, news) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [form, sample, settings, news]);
  const [errors, setErrors] = useState<string[]>([]);
  const [testTo, setTestTo] = useState("");
  const [test, setTest] = useState<{ busy?: boolean; tone?: "ok" | "err"; text?: string }>({});
  const sendTest = async () => {
    if (!form) return;
    setTest({ busy: true });
    try {
      const { contact: c } = sample;
      const r = await outreachTestSend(plain({ ...form, name: form.name.trim() || "Untitled" }), { name: c.name, org: c.org, org_kind: c.org_kind, state: c.state }, sample.facts, testTo, news);
      setTest(r.failed.length
        ? { tone: "err", text: `Sent ${r.sent}. Failed: ${r.failed.map((f) => `${f.to} (${f.error})`).join(", ")}` }
        : { tone: "ok", text: `Test sent to ${testTo.trim() || "your inbox"} as ${sample.label}. It can take a minute to arrive.` });
    } catch (e) {
      setTest({ tone: "err", text: e instanceof Error ? e.message : String(e) });
    }
  };
  const [confirmDelete, setConfirmDelete] = useState("");
  const [pick, setPick] = useState("");
  const customValues = settings?.customValues ?? [];
  const warnings = useMemo(() => (form ? templateWarnings(plain(form), "email" in rendered ? rendered.email : null, customValues) : []),
    [form, rendered, customValues]);
  // Placeholder buttons insert into the field used last, at its caret.
  const [lastFieldRaw, setLastField] = useState<InsertField>("tpl-body");
  // The builder's blocks have their own merge-tag menus, so here the bar fills the subject or preview text.
  const lastField: InsertField = form?.blocks && lastFieldRaw === "tpl-body" ? "tpl-subject" : lastFieldRaw;
  const insert = (token: string) => {
    const el = document.getElementById(lastField) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el || !form) return;
    const key = INSERT_KEY[lastField];
    const v = el.value; const start = el.selectionStart ?? v.length; const end = el.selectionEnd ?? start;
    let ins = `{${token}}`;
    // In plain text, block placeholders need a paragraph of their own.
    if (key === "body" && form.format !== "html" && BLOCK_TOKENS.has(token)) {
      const before = v.slice(0, start); const after = v.slice(end);
      ins = `${!before.trim() || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n"}${ins}${after && !after.startsWith("\n\n") ? "\n\n" : ""}`;
    }
    setForm((f) => f && { ...f, [key]: v.slice(0, start) + ins + v.slice(end) });
    requestAnimationFrame(() => {
      const x = document.getElementById(lastField) as HTMLInputElement | HTMLTextAreaElement | null;
      x?.focus(); x?.setSelectionRange(start + ins.length, start + ins.length);
    });
  };
  // Only custom and edited built-in templates are stored.
  const stored = templates.filter((t) => !t.builtIn || t.edited).map(plain);
  const persist = (next: OutreachTemplate[], msg: string) => run("templates", async () => { await saveOutreachSettings({ templates: next }); setForm(null); return msg; });

  const save = () => {
    if (!form) return;
    const t = plain({ ...form, id: form.isNew ? slug(form.name, templates.map((x) => x.id)) : form.id });
    const errs = templateErrors(t, (settings?.customValues ?? []).map((v) => v.key));
    setErrors(errs);
    if (errs.length) return;
    persist([...stored.filter((x) => x.id !== t.id), t], `Template "${t.name}" saved.`);
  };
  const set = (k: keyof OutreachTemplate) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  return (
    <section aria-label="Email templates" className="rounded-xl border border-border bg-card p-4 mb-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-foreground">Email templates</h2>
        <span className="flex flex-wrap gap-2">
          <label htmlFor="tpl-sample" className="sr-only">Start from a sample</label>
          {/* Choosing only picks (arrow keys change a select); "Use sample" fills the New template form. Nothing is saved until Save. */}
          <select id="tpl-sample" value={pick} className={field} onChange={(e) => setPick(e.target.value)}>
            <option value="">Start from a sample…</option>
            <optgroup label="Visual builder">{SAMPLE_TEMPLATES.filter((t) => t.blocks).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            <optgroup label="HTML designs">{SAMPLE_TEMPLATES.filter((t) => t.format === "html" && !t.blocks).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            <optgroup label="Plain text">{SAMPLE_TEMPLATES.filter((t) => t.format !== "html").map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
          </select>
          <Button size="sm" variant="outline" disabled={!pick} onClick={() => {
            const s = SAMPLE_TEMPLATES.find((x) => x.id === pick);
            if (!s) return;
            setErrors([]); setForm({ ...s, id: "", isNew: true, builtIn: false }); setPick("");
            requestAnimationFrame(() => document.getElementById("tpl-name")?.focus());
          }}>Use sample</Button>
          <Button size="sm" onClick={() => { const blocks = starterBlocks(); setErrors([]);
            setForm({ id: "", name: "", kind: "first", subject: "{listing_subject}", format: "html", body: blocksToHtml(blocks), blocks, cta: "correction", ctaLabel: "", isNew: true, builtIn: false });
            requestAnimationFrame(() => document.getElementById("tpl-name")?.focus()); }}>
            <LayoutTemplate className="w-4 h-4" /> Design email</Button>
          <Button size="sm" variant="outline" onClick={() => { setErrors([]); setForm({ id: "", name: "", kind: "first", subject: "", body: "{greeting}\n\n", cta: "correction", ctaLabel: "", isNew: true, builtIn: false }); }}>
            <Plus className="w-4 h-4" /> New template</Button>
        </span>
      </div>
      <ul className="divide-y divide-border">
        {templates.map((t) => (
          <li key={t.id} className="py-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-foreground">{t.name}</span>
            <span className="text-muted-foreground">· {t.kind === "first" ? "First email" : "Follow-up"} · {t.builtIn ? (t.edited ? "Built-in, edited" : "Built-in") : "Custom"}</span>
            <span className="ml-auto flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => { setErrors([]); setForm({ ...plain(t), isNew: false, builtIn: t.builtIn }); }}>Edit</Button>
              {t.builtIn && t.edited && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => persist(stored.filter((x) => x.id !== t.id), `"${t.name}" reset to the default.`)}>Reset to default</Button>}
              {!t.builtIn && (confirmDelete === t.id
                ? <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => { setConfirmDelete(""); persist(stored.filter((x) => x.id !== t.id), `"${t.name}" deleted.`); }}>Confirm delete</Button>
                : <Button size="sm" variant="outline" onClick={() => setConfirmDelete(t.id)}>Delete</Button>)}
            </span>
          </li>
        ))}
      </ul>

      {form && (
      // Editor and live preview side by side on wide screens, like a desktop email builder.
      <div className="2xl:grid 2xl:grid-cols-2 2xl:gap-4 2xl:items-start">
        <form className="grid gap-2 sm:grid-cols-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div><label htmlFor="tpl-name" className="block text-xs font-semibold text-muted-foreground mb-1">Template name</label>
            <input id="tpl-name" required value={form.name} onChange={set("name")} aria-invalid={errors.includes("Name is empty") || undefined}
              aria-describedby={errors.length ? "tpl-errors" : undefined} className={`${field} w-full`} /></div>
          <div><label htmlFor="tpl-kind" className="block text-xs font-semibold text-muted-foreground mb-1">Type</label>
            <select id="tpl-kind" value={form.kind} onChange={set("kind")} disabled={form.builtIn} className={`${field} w-full`}>
              <option value="first">First email (email 1)</option>
              <option value="follow-up">Follow-up (emails 2–3)</option>
            </select></div>
          <div className="sm:col-span-2"><label htmlFor="tpl-subject" className="block text-xs font-semibold text-muted-foreground mb-1">Template subject</label>
            <input id="tpl-subject" required value={form.subject} onChange={set("subject")} onFocus={() => setLastField("tpl-subject")} aria-invalid={errors.some((e) => /subject|placeholder|stray/i.test(e)) || undefined}
              aria-describedby={errors.length ? "tpl-errors" : undefined} className={`${field} w-full`} /></div>
          <div className="sm:col-span-2"><label htmlFor="tpl-preheader" className="block text-xs font-semibold text-muted-foreground mb-1">Preview text (optional)</label>
            <input id="tpl-preheader" value={form.preheader ?? ""} onChange={set("preheader")} onFocus={() => setLastField("tpl-preheader")}
              aria-describedby="tpl-preheader-help" className={`${field} w-full`} />
            <p id="tpl-preheader-help" className="text-xs text-muted-foreground mt-1">Shown in the inbox after the subject. 40–90 characters works best. Empty: inboxes show the first line instead.</p></div>
          <div><label htmlFor="tpl-format" className="block text-xs font-semibold text-muted-foreground mb-1">Format</label>
            <select id="tpl-format" value={form.blocks ? "builder" : form.format === "html" ? "html" : "text"} className={`${field} w-full`}
              onChange={(e) => { const to = e.target.value; setForm((f) => {
                if (!f) return f;
                const from = f.blocks ? "builder" : f.format === "html" ? "html" : "text";
                if (to === from) return f;
                const { blocks: _drop, ...rest } = f;
                if (to === "builder") {
                  const blocks = blocksFromText(f.format === "html" ? htmlToText(f.body) : f.body);
                  return { ...rest, format: "html", blocks, body: blocksToHtml(blocks) };
                }
                // Leaving the builder keeps its compiled HTML (code editor) or its words (plain text).
                if (to === "html") return { ...rest, format: "html", body: from === "text" ? textToHtml(f.body) : f.body };
                return { ...rest, format: "text", body: htmlToText(f.body) };
              }); }}>
              <option value="builder">Visual builder (drag and drop)</option>
              <option value="text">Plain text</option>
              <option value="html">HTML (code editor)</option>
            </select></div>
          <div className="sm:col-span-2 min-w-0" onFocus={() => setLastField("tpl-body")}>{form.blocks ? (<>
            <span className="block text-xs font-semibold text-muted-foreground mb-1">Email content</span>
            <EmailBuilder blocks={form.blocks} mergeTags={[...PLACEHOLDERS, ...customValues.map((v) => `custom.${v.key}`)]}
              onChange={(blocks) => setForm((f) => f && { ...f, blocks, body: blocksToHtml(blocks) })} /></>) : form.format === "html" ? (<>
            <label htmlFor="tpl-body" className="block text-xs font-semibold text-muted-foreground mb-1">Template body (HTML)</label>
            <CodeEditor id="tpl-body" value={form.body} onChange={set("body")} describedBy="tpl-help" /></>) : (<>
            <label htmlFor="tpl-body" className="block text-xs font-semibold text-muted-foreground mb-1">Template body (blank line = new paragraph)</label>
            <textarea id="tpl-body" rows={8} value={form.body} onChange={set("body")} aria-describedby="tpl-help" className={`${field} w-full font-mono`} /></>)}</div>
          <div role="group" aria-labelledby="tpl-insert-label" className="sm:col-span-2 flex flex-wrap items-center gap-1.5">
            <span id="tpl-insert-label" className="text-xs font-semibold text-muted-foreground mr-1">Insert a placeholder into the {INSERT_NAME[lastField]}:</span>
            {[...PLACEHOLDERS, ...customValues.map((v) => `custom.${v.key}`)].map((x) => (
              <button key={x} type="button" disabled={BLOCK_TOKENS.has(x) && lastField !== "tpl-body"} onClick={() => insert(x)}
                className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed">{`{${x}}`}</button>
            ))}
          </div>
          <div><label htmlFor="tpl-cta" className="block text-xs font-semibold text-muted-foreground mb-1">Button</label>
            <select id="tpl-cta" value={form.cta} onChange={set("cta")} className={`${field} w-full`}>
              {(Object.keys(CTA_LABEL) as OutreachTemplate["cta"][]).map((k) => <option key={k} value={k}>{CTA_LABEL[k]}</option>)}
            </select></div>
          <div><label htmlFor="tpl-cta-label" className="block text-xs font-semibold text-muted-foreground mb-1">Button label (optional)</label>
            <input id="tpl-cta-label" value={form.ctaLabel} onChange={set("ctaLabel")} disabled={form.cta === "none"} placeholder="Automatic" className={`${field} w-full`} /></div>
          <p id="tpl-help" className="sm:col-span-2 text-xs text-muted-foreground">
            {form.blocks ? "Each block's menu inserts merge tags; the buttons above fill the subject and preview text."
              : form.format === "html" ? "In HTML, {programs} becomes a list and values are escaped. Scripts and event handlers are removed."
              : <>{"{programs}"} and {"{listing_paragraph}"} go on a line of their own.</>}{" "}
            The sign-off, your mailing address and the unsubscribe link are always added.
          </p>
          {errors.length > 0 && <ul id="tpl-errors" role="alert" className="sm:col-span-2 text-sm text-destructive list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="sm:col-span-2 flex gap-2">
            <Button type="submit" size="sm" disabled={!!busy}>Save template</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>

        <section aria-label="Template preview" className="border-t border-border pt-3 space-y-2 2xl:sticky 2xl:top-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-foreground text-sm">Preview</h3>
            <label htmlFor="tpl-preview-as" className="text-xs text-muted-foreground ml-2">as</label>
            <select id="tpl-preview-as" value={sample.id} onChange={(e) => setPreviewAs(e.target.value)} className={field}>
              {samples.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <span role="group" aria-label="Preview view" className="inline-flex rounded-lg border border-border p-0.5">
              {(["email", "text"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${view === k ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}>
                  {k === "email" ? "Email" : "Plain text"}</button>))}
            </span>
            {!settings?.mailingAddress.trim() && <span className="text-xs text-muted-foreground">(placeholder address shown until you set one in Settings)</span>}
            <span role="group" aria-label="Preview width" className="ml-auto inline-flex rounded-lg border border-border p-0.5">
              {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((k) => { const D = DEVICES[k]; return (
                <button key={k} type="button" aria-pressed={device === k} onClick={() => setDevice(k)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${device === k ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`}>
                  <D.icon className="w-3.5 h-3.5" aria-hidden="true" />{D.label}</button>); })}
            </span>
          </div>
          {"error" in rendered ? (
            // status, not alert: this updates on every keystroke while a placeholder is half-typed.
            <p role="status" className="text-sm text-destructive">{rendered.error}</p>
          ) : (
            <>
              <p className="text-sm"><span className="text-muted-foreground">Subject:</span> <strong>{rendered.email.subject}</strong></p>
              {view === "text" ? (
                // Spam filters and text-only mail apps read this part.
                <pre role="region" aria-label="Plain-text version" tabIndex={0} className="max-h-[480px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-white p-4 text-sm text-slate-900">{rendered.email.text}</pre>
              ) : (
                <div className="rounded-lg bg-muted/40 p-2 overflow-x-auto">
                  <iframe title="Template email preview" sandbox="" srcDoc={rendered.email.html} style={{ width: DEVICES[device].width }}
                    className={`block mx-auto ${device === "mobile" ? "h-[640px]" : "h-[480px]"} max-w-full rounded-lg border border-border bg-white`} />
                </div>
              )}
            </>
          )}
          <form aria-label="Send a test email" className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3"
            onSubmit={(e) => { e.preventDefault(); sendTest(); }}>
            <div className="min-w-[220px] flex-1"><label htmlFor="tpl-test-to" className="block text-xs font-semibold text-muted-foreground mb-1">Send a test to</label>
              <input id="tpl-test-to" type="text" inputMode="email" autoComplete="email" value={testTo} onChange={(e) => setTestTo(e.target.value)}
                placeholder="Your email (blank = the account you're signed in with)" aria-describedby="tpl-test-help" className={`${field} w-full`} /></div>
            <Button type="submit" size="sm" variant="outline" disabled={test.busy || "error" in rendered}>
              {test.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />} Send test</Button>
            <p id="tpl-test-help" className="basis-full text-xs text-muted-foreground">Up to 5 addresses, separated by commas. Sent exactly as previewed, with "[Test]" before the subject. Doesn't count toward the daily limit, and its links never unsubscribe or count clicks for a real contact.</p>
            {test.text && <p role={test.tone === "err" ? "alert" : "status"} className={`basis-full text-sm ${test.tone === "err" ? "text-destructive" : "text-emerald-800"}`}>{test.text}</p>}
          </form>
          <section aria-label="Suggestions" className="rounded-lg border border-border p-3">
            <h4 className="text-sm font-semibold text-foreground">Suggestions <span className="font-normal text-muted-foreground">(these never block saving)</span></h4>
            {warnings.length > 0 && <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {"error" in rendered ? <p className="mt-1 text-sm text-muted-foreground">Some checks need the preview: fix the problem above to see them all.</p>
              : !warnings.length && <p className="mt-1 text-sm text-muted-foreground">No suggestions for this contact.</p>}
          </section>
        </section>
      </div>
      )}
    </section>
  );
}

// What each built-in placeholder fills in. Typed by PLACEHOLDERS, so a new placeholder must be described here.
const BUILT_IN_VALUES: Record<(typeof PLACEHOLDERS)[number], [string, string]> = {
  greeting: ["Opening line: their first name, or their organization's team", "Hi Jane, / Hello Evergy team,"],
  first_name: ["Their first name, or \"there\"", "Jane"],
  org: ["Their organization", "Evergy"],
  state: ["Their state's full name", "Kansas"],
  program_count: ["How many programs we list in their state", "7"],
  programs: ["Up to 3 programs we list, as a bulleted list (on its own line)", "• Evergy EV charger rebate"],
  listing_line: ["One sentence on what we list", "We list 7 programs in Kansas"],
  listing_paragraph: ["The standard intro, adapted to who they are (on its own line)", "Electrifying the US is a free guide…"],
  listing_subject: ["The standard subject line, adapted to who they are", "Is Evergy's EV program missing from our Kansas listings?"],
  news: ["Latest articles from our News page, linked (on its own line). You pick them per batch; 2 newest by default", "• Ohio adds a $2,500 EV rebate"],
};

function CustomValuesPanel({ initial, templates, busy, run }: {
  initial: CustomValue[]; templates: OutreachListedTemplate[]; busy: string; run: RunFn;
}) {
  const [rows, setRows] = useState<CustomValue[]>(initial.length ? initial : [{ key: "", value: "" }]);
  const [errors, setErrors] = useState<string[]>([]);
  const setRow = (i: number, k: keyof CustomValue) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));
  // {custom.x} that a template uses but no row defines yet (sending with that template would fail).
  const defined = new Set(rows.map((r) => r.key.trim()));
  const missing = new Map<string, string[]>();
  for (const t of templates) for (const m of `${t.subject}\n${t.body}\n${t.ctaLabel}`.matchAll(/\{custom\.([a-z0-9_]+)\}/g)) {
    if (!defined.has(m[1])) missing.set(m[1], [...new Set([...(missing.get(m[1]) ?? []), t.name])]);
  }
  const box = useRef<HTMLElement>(null);
  const [focusRow, setFocusRow] = useState<number | null>(null);
  useEffect(() => {
    if (focusRow === null) return;
    box.current?.querySelector<HTMLInputElement>(`[aria-label="Value ${focusRow + 1}"]`)?.focus();
    setFocusRow(null);
  }, [focusRow, rows]);
  const addMissing = (key: string) => {
    const kept = rows.filter((r) => r.key.trim() || r.value.trim());
    setRows([...kept, { key, value: "" }]);
    setFocusRow(kept.length);
  };

  const save = () => {
    const kept = rows.map((r) => ({ key: r.key.trim(), value: r.value })).filter((r) => r.key || r.value.trim());
    const errs: string[] = [];
    kept.forEach((r, i) => {
      if (!CUSTOM_KEY.test(r.key)) errs.push(`Name ${i + 1}: use lowercase letters, numbers and _ only (up to 40), e.g. event_name.`);
      if (r.value.length > 500) errs.push(`Value ${i + 1} is over 500 characters.`);
    });
    const dup = kept.map((r) => r.key).find((k, i, a) => k && a.indexOf(k) !== i);
    if (dup) errs.push(`"${dup}" is used twice.`);
    // A template that still uses a removed value would fail at send time.
    const keys = new Set(kept.map((r) => r.key));
    for (const t of templates) for (const m of `${t.subject}\n${t.body}\n${t.ctaLabel}`.matchAll(/\{custom\.([a-z0-9_]+)\}/g)) {
      if (!keys.has(m[1])) errs.push(`Template "${t.name}" uses {custom.${m[1]}}. Remove it there first, or keep the value.`);
    }
    setErrors([...new Set(errs)]);
    if (errs.length) return;
    run("custom-values", async () => { await saveOutreachSettings({ customValues: kept }); return "Custom values saved."; });
  };

  return (
    <section ref={box} aria-label="Custom values" className="rounded-xl border border-border bg-card p-4 mb-4 space-y-3">
      <div>
        <h2 className="font-semibold text-foreground">Custom values</h2>
        <p className="text-xs text-muted-foreground">Reusable text for every template. Use one as <code>{"{custom.name}"}</code>, e.g. a phone number or an event name.</p>
      </div>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i} className="grid gap-2 sm:grid-cols-[14rem_1fr_auto] items-center">
            <input aria-label={`Name ${i + 1}`} value={r.key} onChange={setRow(i, "key")} placeholder="event_name" className={`${field} font-mono`} />
            <input aria-label={`Value ${i + 1}`} value={r.value} onChange={setRow(i, "value")} placeholder="Drive Electric Week" className={field} />
            <span className="flex items-center gap-2">
              {CUSTOM_KEY.test(r.key) && <code className="text-xs text-muted-foreground">{`{custom.${r.key}}`}</code>}
              <Button type="button" size="sm" variant="outline" aria-label={`Remove ${r.key || `value ${i + 1}`}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                <X className="w-4 h-4" /></Button>
            </span>
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ul role="alert" className="text-sm text-destructive list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setRows((x) => [...x, { key: "", value: "" }])}><Plus className="w-4 h-4" /> Add value</Button>
        <Button type="button" size="sm" disabled={!!busy} onClick={save}>Save custom values</Button>
      </div>

      {missing.size > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          <h3 id="cv-missing" className="text-sm font-semibold text-amber-900">Used in templates but not set</h3>
          <ul aria-labelledby="cv-missing" className="mt-2 space-y-1.5">
            {[...missing].map(([key, names]) => (
              <li key={key} className="flex flex-wrap items-center gap-2 text-sm text-amber-900">
                <code>{`{custom.${key}}`}</code><span>in {names.join(", ")}</span>
                <Button type="button" size="sm" variant="outline" aria-label={`Add ${key}`} onClick={() => addMissing(key)}><Plus className="w-4 h-4" /> Add</Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="text-left font-semibold text-foreground mb-1">Built-in values</caption>
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th scope="col" className="py-1.5 pr-3">Use</th><th scope="col" className="py-1.5 pr-3">Fills in</th><th scope="col" className="py-1.5">Example</th></tr>
          </thead>
          <tbody>
            {(Object.keys(BUILT_IN_VALUES) as (keyof typeof BUILT_IN_VALUES)[]).map((k) => (
              <tr key={k} className="border-t border-border align-top">
                <td className="py-1.5 pr-3"><code className="text-xs">{`{${k}}`}</code></td>
                <td className="py-1.5 pr-3 text-foreground">{BUILT_IN_VALUES[k][0]}</td>
                <td className="py-1.5 text-muted-foreground">{BUILT_IN_VALUES[k][1]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted-foreground mt-1">These are filled in for each contact automatically. They can't be changed here.</p>
      </div>
    </section>
  );
}

export default OutreachManager;
