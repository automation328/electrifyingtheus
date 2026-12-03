// Runtime content layer — merges dynamic Events + Blog posts (submitted via the
// n8n form, stored in Supabase) on top of the curated static arrays. When
// Supabase isn't configured the site falls back to the static content unchanged.

import { eventTitleKey } from "../../event-title-key";
import { supabase } from "@/lib/supabase";
import { EVENTS, slugify, type EventItem } from "@/data/events";
import { BLOG_POSTS, type BlogPost } from "@/data/blog-posts";
import { GALLERY_PHOTOS, GALLERY_VIDEOS, type GalleryPhoto, type GalleryVideo } from "@/data/gallery";
import type { Job } from "@/data/careers";
import type { VideoProvider } from "@/components/VideoEmbed";
import type { VehicleData } from "@/lib/tco-calculator";
import type { CatKey, Incentive, IncentiveOverride } from "@/data/incentives";
import fallbackImg from "@/assets/ev-charging.jpg";
import jobFallbackImg from "@/assets/workforce.jpg";
import { cmsError } from "@/lib/cms-error";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

// ── Supabase row shapes ──────────────────────────────────────────────────────
interface EventRow {
  // Needed so an inline edit on the page knows which row to write back to.
  // fetchEvents selects "*", so this was always present — just untyped.
  id: string;
  event_date: string; // YYYY-MM-DD — the START of the event
  end_date: string | null; // YYYY-MM-DD — last day of a multi-day event, else null
  title: string; type: string | null; location: string | null; region: string | null;
  time: string | null; description: string | null; image: string | null; featured: boolean | null;
  // Where the event's Register buttons go, and what they say. Added in
  // 0013_event_register_link.sql — null on every row that predates it, which is
  // read as "keep the built-in wording and the /contact-us fallback".
  register_url: string | null; register_label: string | null; register_cta_label: string | null;
  // 0016. A published row with hidden = true is a REMOVAL marker for the curated
  // event of the same title + date (see mergeEvents), not a displayable event.
  hidden: boolean | null;
  // 0018. Keeps the event out of the homepage hero carousel only — it still
  // shows in the Events list, the Featured band and the navbar dropdown.
  hero_hidden: boolean | null;
}
interface PostRow {
  // Needed so an inline edit on the page knows which row to write back to.
  // fetchPosts selects "*", so this was always present — just untyped.
  id: string;
  slug: string; title: string; excerpt: string | null; category: string | null;
  date: string | null; published_at: string | null; author: string | null;
  read_time: string | null; image: string | null; featured: boolean | null; content: string | null;
}

// ── Mappers (Supabase row → the shape the UI already renders) ─────────────────
function rowToEvent(r: EventRow): EventItem {
  const d = new Date(`${r.event_date}T00:00:00`);
  const valid = !Number.isNaN(d.getTime());
  return {
    id: r.id,
    month: valid ? MONTHS[d.getMonth()] : "",
    day: valid ? String(d.getDate()).padStart(2, "0") : "",
    year: valid ? d.getFullYear() : new Date().getFullYear(),
    // Passed through as the raw ISO string; eventEndDate() is what validates it
    // (and ignores a range that ends before it starts).
    endDate: r.end_date || undefined,
    title: r.title,
    type: r.type || "Event",
    location: r.location || "",
    region: r.region || r.location || "",
    time: r.time || "",
    description: r.description || "",
    image: r.image || fallbackImg,
    featured: !!r.featured,
    // Blank is the same as absent here: an editor who clears the link box means
    // "no registration link", and `undefined` is what the fallbacks test for.
    registerUrl: r.register_url || undefined,
    registerLabel: r.register_label || undefined,
    registerCtaLabel: r.register_cta_label || undefined,
    hidden: r.hidden === true,
    heroHidden: r.hero_hidden === true,
  };
}

function rowToPost(r: PostRow): BlogPost {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt || "",
    category: r.category || "News",
    date: r.date || (r.published_at ?? ""),
    author: r.author || "Electrifying the US Team",
    readTime: r.read_time || "3 min read",
    image: r.image || fallbackImg,
    featured: !!r.featured,
    content: r.content || "",
  };
}

// ── Sort keys ────────────────────────────────────────────────────────────────
const eventKey = (e: EventItem) =>
  e.year * 10000 + (MONTHS.indexOf(e.month) + 1) * 100 + (Number(e.day) || 0);
/**
 * The key that decides whether a database row and a curated event are the SAME
 * event — which drives adoption, slug inheritance, and removal markers (0016).
 *
 * The day MUST be normalised. rowToEvent pads it (`padStart(2, "0")`), while
 * the curated array in data/events.ts writes it however the author typed it —
 * six entries use a bare "1", "5", "6", "7", "8", "9". So a marker for
 * "Fleet Charging and Meet-Up" on 9 Sep produced key …|2026-SEP-09 while the
 * event it was meant to delete produced …|2026-SEP-9, they never matched, and
 * the event stayed on the live site while the CMS showed it as REMOVED.
 *
 * The CMS looked right because CollectionManager.keyOf builds its key from
 * event_date, which is already padded — two key functions that have to agree
 * and didn't. Keep them agreeing.
 *
 * Title is trimmed for the same reason: a stray trailing space is invisible in
 * the CMS and silently breaks the match.
 */
// Title without its " - City, ST" suffix (event-title-key.ts), so a renamed row
// still pairs with the built-in event it replaces.
const eventDedupe = (e: EventItem) =>
  `${eventTitleKey(e.title)}|${e.year}-${e.month}-${String(Number(e.day) || 0).padStart(2, "0")}`;

// ── Fetchers ─────────────────────────────────────────────────────────────────
export async function fetchEvents(): Promise<EventItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("site_events").select("*").eq("status", "published").order("event_date", { ascending: true });
  if (error) throw cmsError("site_events", error);
  if (!data) return [];
  return (data as EventRow[]).map(rowToEvent);
}

/**
 * Registration URLs claimed by event rows the site does not show — drafts,
 * archived rows, and removal markers (0030).
 *
 * Subtracted from the external feed on the Events page. Without it, archiving an
 * imported event UN-hides its feed twin: the feed dedupe keys on the source id
 * of the events it can see, so a row leaving the visible set takes its
 * suppression with it. Eleven events were live that way.
 *
 * Failure is not fatal here. A missing view (a database that has not run 0030
 * yet) or a transient error must not take the Events page down over a dedupe
 * refinement — the page falls back to the old behaviour, which is a feed event
 * showing when it should not, not an empty page.
 */
export async function fetchFeedSuppressions(): Promise<string[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("event_feed_suppressions").select("register_url");
  if (error || !data) return [];
  return (data as { register_url: string | null }[])
    .map((r) => r.register_url)
    .filter((u): u is string => !!u);
}

export async function fetchPosts(): Promise<BlogPost[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("site_blog_posts").select("*").eq("status", "published").order("published_at", { ascending: false });
  if (error) throw cmsError("site_blog_posts", error);
  if (!data) return [];
  return (data as PostRow[]).map(rowToPost);
}

// A stable detail-page slug for a DB event (which carries none from the row), so
// its "More info" link works. Self-consistent — EventDetail looks it up in this
// same merged list.
const fallbackSlug = (e: EventItem) => `${slugify(e.title)}-${e.month.toLowerCase()}-${e.day}-${e.year}`;

/**
 * The site_events row to INSERT when an editor makes the first inline change to
 * a curated event (one that lives in data/events.ts and has no row yet).
 *
 * event_date is rebuilt from the item's month/day/year with the same MONTHS
 * constant rowToEvent used to take it apart, so the round trip is symmetrical —
 * a wrong date here would move the event and change its detail-page slug.
 */
export function eventAdoptRow(e: EventItem): Record<string, unknown> {
  const mi = MONTHS.indexOf(e.month);
  const mm = String(mi >= 0 ? mi + 1 : 1).padStart(2, "0");
  const dd = String(Number(e.day) || 1).padStart(2, "0");
  return {
    event_date: `${e.year}-${mm}-${dd}`,
    // Carried across so adopting a multi-day event does not silently flatten it
    // back to a single day. null, not "", because the column is a date.
    end_date: e.endDate ?? null,
    title: e.title,
    type: e.type,
    location: e.location,
    region: e.region,
    time: e.time,
    description: e.description,
    image: e.image,
    featured: !!e.featured,
    // 0018, and carried for the same reason as end_date. 23 of the ~25 curated
    // events set heroHidden; dropping it on adoption would move the event onto
    // the homepage carousel the first time somebody edited its time or blurb.
    hero_hidden: !!e.heroHidden,
    // Carried for the same reason as end_date: the adopted row REPLACES the
    // curated one in mergeEvents. A curated event's registration link survives
    // today only because mergeEvents falls back on a title+date match — rename
    // the event and that match is gone, taking the link with it.
    register_url: e.registerUrl ?? null,
    register_label: e.registerLabel ?? null,
    register_cta_label: e.registerCtaLabel ?? null,
    status: "published",
  };
}

/**
 * The live detail path for a raw site_events row — using the SAME rule the site
 * uses, by calling the same functions rather than restating them.
 *
 * This matters: a DB event whose title + date match a curated one ADOPTS the
 * curated slug (see mergeEvents below). Re-deriving the slug anywhere else
 * would link to /events/<generated> for exactly those events, and 404.
 */
export function eventFromRow(row: Parameters<typeof rowToEvent>[0]): EventItem {
  const e = rowToEvent(row);
  const curated = EVENTS.find((x) => eventDedupe(x) === eventDedupe(e));
  return { ...e, slug: e.slug || curated?.slug || fallbackSlug(e) };
}

export function eventDetailPath(row: Parameters<typeof rowToEvent>[0]): string {
  return `/events/${eventFromRow(row).slug}`;
}

// ── Merge dynamic + curated static (dynamic wins on conflicts) ────────────────
export function mergeEvents(dynamic: EventItem[]): EventItem[] {
  const staticByKey = new Map(EVENTS.map((e) => [eventDedupe(e), e]));
  // 0016 — removal markers. A published row with hidden=true is not an event:
  // it exists to delete the curated one with the same title + date, which is
  // otherwise impossible (the filter at the bottom of this function re-appends
  // every curated event that no published row matched). Both the marker and its
  // curated target are dropped.
  const removed = new Set(dynamic.filter((e) => e.hidden).map(eventDedupe));
  dynamic = dynamic.filter((e) => !e.hidden);
  // Ensure every dynamic event has a working detail link. When a DB event
  // overrides a curated one (same title + date), it ADOPTS the curated slug +
  // register link so its dedicated /events/<slug> page keeps working after an
  // edit; a brand-new DB event gets a generated slug.
  const dyn = dynamic.map((e) => {
    const s = staticByKey.get(eventDedupe(e));
    return {
      ...e,
      slug: e.slug || s?.slug || fallbackSlug(e),
      registerUrl: e.registerUrl || s?.registerUrl,
      registerLabel: e.registerLabel || s?.registerLabel,
      registerCtaLabel: e.registerCtaLabel || s?.registerCtaLabel,
      // Inherit the curated flags too — site_events has no column for them, and
      // the curated row is dropped by the dedupe below, so anything not carried
      // here is lost. `ours` is what keeps one of our own events on the site
      // after its date (isActive, data/events.ts:83); without it an adopted
      // event silently disappears the day after it runs. `heroHidden` keeps
      // events out of the homepage carousel — 23 of ~25 curated events set it,
      // so losing it promotes them into the hero instead.
      ours: e.ours ?? s?.ours,
      // `||`, not `??`. site_events.hero_hidden is NOT NULL (0018), so every row
      // now answers false rather than undefined — and every row that adopted a
      // curated event BEFORE 0018 existed answers false too. With `??` those
      // adopted events would lose the curated heroHidden they have today and be
      // promoted into the homepage carousel. Either side saying "hide" wins.
      heroHidden: e.heroHidden || s?.heroHidden,
      external: e.external ?? s?.external,
    };
  });
  const seen = new Set(dyn.map(eventDedupe));
  const merged = [...dyn, ...EVENTS.filter((e) => {
    const k = eventDedupe(e);
    return !seen.has(k) && !removed.has(k);
  })];
  return merged.sort((a, b) => eventKey(a) - eventKey(b));
}

export function mergePosts(dynamic: BlogPost[]): BlogPost[] {
  const seen = new Set(dynamic.map((p) => p.slug));
  // Dynamic (newest submissions) first, then the curated catalog in its set order.
  return [...dynamic, ...BLOG_POSTS.filter((p) => !seen.has(p.slug))];
}

// ── Gallery (site_gallery) ───────────────────────────────────────────────────
interface GalleryRow {
  kind: string; title: string | null; album: string | null;
  url: string; poster: string | null; provider: string | null;
  /** WebVTT captions URL (0036). */
  captions?: string | null;
}

export function galleryRowToVideo(r: GalleryRow): GalleryVideo {
  const provider = (r.provider || "file") as VideoProvider;
  const isEmbed = provider === "youtube" || provider === "vimeo" || provider === "drive";
  return {
    provider,
    title: r.title || r.album || "Video",
    id: isEmbed ? r.url : undefined,
    src: isEmbed ? undefined : r.url,
    poster: r.poster || undefined,
    ...(r.captions ? { captions: r.captions } : {}),
  };
}

export async function fetchGallery(): Promise<{ photos: GalleryPhoto[]; videos: GalleryVideo[] }> {
  if (!supabase) return { photos: [], videos: [] };
  const { data, error } = await supabase
    .from("site_gallery").select("*").eq("status", "published")
    .order("sort", { ascending: true }).order("created_at", { ascending: false });
  if (error) throw cmsError("site_gallery", error);
  if (!data) return { photos: [], videos: [] };
  const rows = data as GalleryRow[];
  const photos: GalleryPhoto[] = rows
    .filter((r) => r.kind !== "video")
    .map((r) => ({ src: r.url, alt: r.title || r.album || "Gallery photo", caption: r.title || r.album || undefined }));
  const videos: GalleryVideo[] = rows
    .filter((r) => r.kind === "video")
    .map(galleryRowToVideo);
  return { photos, videos };
}

/**
 * What a gallery entry is, for the purpose of spotting the same media twice.
 * `galleryStaticRows` writes `url: v.id ?? v.src` for a video and `url: p.src`
 * for a photo, and `fetchGallery` maps that url back to `id` or `src`, so this
 * is the one value a curated entry and its row copy are guaranteed to share.
 */
const videoKey = (v: GalleryVideo): string => v.id ?? v.src ?? "";

/**
 * Merge the published rows with the curated seed, dropping the curated copy of
 * anything a row already carries.
 *
 * A curated entry can also exist as a row: the CMS "import" button writes the
 * seed into site_gallery and strips the `__static` marker on the way in
 * (CollectionManager.tsx:162), so the copy is indistinguishable from an upload.
 * Without this filter both render and the gallery shows every seeded video and
 * photo twice.
 *
 * The row wins, which is the same precedence mergeEvents uses: an editor can
 * change a row in the CMS, and cannot change the constant without a deploy.
 */
export function mergeGallery(
  dynamic: { photos: GalleryPhoto[]; videos: GalleryVideo[] },
): { photos: GalleryPhoto[]; videos: GalleryVideo[] } {
  const rowVideos = new Set(dynamic.videos.map(videoKey));
  const rowPhotos = new Set(dynamic.photos.map((p) => p.src));
  return {
    photos: [...dynamic.photos, ...GALLERY_PHOTOS.filter((p) => !rowPhotos.has(p.src))],
    videos: [
      ...dynamic.videos.map(withCuratedHref),
      ...GALLERY_VIDEOS.filter((v) => !rowVideos.has(videoKey(v))),
    ],
  };
}

/**
 * `site_gallery` has no column for `href`, the route a replay card links to
 * instead of opening the lightbox — it only lives in the curated seed. Importing
 * a curated video into the CMS therefore used to strip the link and turn the
 * webinar card back into a lightbox, because the row wins the merge above.
 *
 * So carry the curated `href` onto the row that is the same video. Everything
 * else still comes from the row, and a row matching nothing curated is untouched.
 */
const curatedByKey = new Map(GALLERY_VIDEOS.map((v) => [videoKey(v), v]));

// Same for `captions` (WCAG 1.2.2): a row with no captions of its own (rows
// imported before 0036 added the column) keeps the curated .vtt track.
function withCuratedHref(v: GalleryVideo): GalleryVideo {
  const c = curatedByKey.get(videoKey(v));
  const href = v.href ?? c?.href;
  const captions = v.captions ?? c?.captions;
  return href || captions ? { ...v, ...(href ? { href } : {}), ...(captions ? { captions } : {}) } : v;
}

// ── Jobs (site_jobs) ─────────────────────────────────────────────────────────
interface JobRow {
  title: string; company: string | null; department: string | null;
  location: string | null; type: string | null; description: string | null;
  description_full: string | null; image: string | null;
  apply_url: string | null; apply_email: string | null; featured: boolean | null;
}

function rowToJob(r: JobRow): Job {
  return {
    title: r.title,
    company: r.company || "Electrifying the US",
    department: r.department || "EV Industry",
    location: r.location || "Remote · U.S.",
    type: r.type || "Full-time",
    description: r.description || "",
    descriptionFull: r.description_full || r.description || "",
    image: r.image || jobFallbackImg,
    featured: !!r.featured,
    applyUrl: r.apply_url || undefined,
    applyEmail: r.apply_email || undefined,
  };
}

export async function fetchJobs(): Promise<Job[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("site_jobs").select("*").eq("status", "published")
    .order("sort", { ascending: true }).order("created_at", { ascending: false });
  if (error) throw cmsError("site_jobs", error);
  if (!data) return [];
  return (data as JobRow[]).map(rowToJob);
}

// ── Vehicles (site_vehicles) — boot-time overlay onto the static catalog ──────
interface VehicleDbRow {
  status: string; hidden: boolean | null; vehicle_id: string; name: string; type: string;
  msrp: number | null; mpg: number | null; mpge: number | null; kwh_per_100mi: number | null;
  maintenance_cost_per_mile: number | null; insurance_annual: number | null; depreciation_rate: number | null;
  category: string | null; image: string | null; body_style: string | null; size_class: number | null;
  seats: number | null; drivetrain: string | null; range_mi: number | null;
  performance: boolean | null; luxury: boolean | null;
}

function rowToVehicle(r: VehicleDbRow): VehicleData {
  const v: VehicleData = {
    id: r.vehicle_id,
    name: r.name,
    type: r.type === "gas" ? "gas" : "ev",
    msrp: Number(r.msrp) || 0,
    maintenanceCostPerMile: Number(r.maintenance_cost_per_mile) || 0,
    insuranceAnnual: Number(r.insurance_annual) || 0,
    depreciationRate: Number(r.depreciation_rate) || 0,
    category: r.category || "Sedan",
  };
  if (r.mpg != null) v.mpg = Number(r.mpg);
  if (r.mpge != null) v.mpge = Number(r.mpge);
  if (r.kwh_per_100mi != null) v.kwhPer100mi = Number(r.kwh_per_100mi);
  if (r.image) v.image = r.image;
  if (r.body_style) v.bodyStyle = r.body_style as VehicleData["bodyStyle"];
  if (r.size_class != null) v.sizeClass = Number(r.size_class);
  if (r.seats != null) v.seats = Number(r.seats);
  if (r.drivetrain) v.drivetrain = r.drivetrain as VehicleData["drivetrain"];
  if (r.range_mi != null) v.rangeMi = Number(r.range_mi);
  if (r.performance) v.performance = true;
  if (r.luxury) v.luxury = true;
  return v;
}

/** Published vehicle overrides + the ids of static vehicles to remove. */
export async function fetchVehicleOverrides(): Promise<{ published: VehicleData[]; hiddenIds: string[] }> {
  if (!supabase) return { published: [], hiddenIds: [] };
  const { data, error } = await supabase
    .from("site_vehicles").select("*").eq("status", "published")
    .order("sort", { ascending: true });
  if (error) throw cmsError("site_vehicles", error);
  if (!data) return { published: [], hiddenIds: [] };
  const rows = data as VehicleDbRow[];
  return {
    published: rows.filter((r) => !r.hidden).map(rowToVehicle),
    hiddenIds: rows.filter((r) => r.hidden).map((r) => r.vehicle_id),
  };
}

// ── Incentives (site_incentives) — boot-time overlay onto the curated sets ─────
interface IncentiveDbRow {
  status: string; hidden: boolean | null; scope: string; state: string | null; category: string | null;
  name: string; jurisdiction: string | null; amount: string | null;
  income: boolean | null; used: boolean | null; description: string | null; link: string | null;
  // 0014. verified_at is deliberately absent: it is an editor-facing freshness
  // signal for the CMS list, and has no business reaching the public page.
  valid_from: string | null; valid_to: string | null; status_note: string | null;
}

const CATS = new Set(["vehicle", "charging", "electricity", "perks"]);

function rowToIncentiveOverride(r: IncentiveDbRow): IncentiveOverride {
  const incentive: Incentive = {
    name: r.name,
    jurisdiction: r.jurisdiction || "",
    desc: r.description || "",
    link: r.link || "",
  };
  if (r.amount) incentive.amount = r.amount;
  if (r.income) incentive.income = true;
  if (r.used) incentive.used = true;
  if (r.valid_from) incentive.validFrom = r.valid_from;
  if (r.valid_to) incentive.validTo = r.valid_to;
  if (r.status_note) incentive.statusNote = r.status_note;
  const scope = r.scope === "federal" || r.scope === "utility" ? r.scope : "state";
  const category = r.category && CATS.has(r.category) ? (r.category as CatKey) : null;
  return { scope, state: r.state, category, hidden: !!r.hidden, incentive };
}

export async function fetchIncentiveOverrides(): Promise<IncentiveOverride[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("site_incentives").select("*").eq("status", "published")
    .order("sort", { ascending: true });
  if (error) throw cmsError("site_incentives", error);
  if (!data) return [];
  return (data as IncentiveDbRow[]).map(rowToIncentiveOverride);
}
