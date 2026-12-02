// Media gallery data. Photos are real, watermarked event photos bundled under
// src/assets/gallery (auto-imported below — drop more etu-*.jpg files there and
// they appear automatically). Videos embed from YouTube/Vimeo or a self-hosted
// (e.g. Supabase Storage) URL.

import type { VideoProvider } from "@/components/VideoEmbed";

export interface GalleryPhoto {
  src: string;
  alt: string;
  caption?: string;
}

export interface GalleryVideo {
  title: string;
  provider?: VideoProvider;
  /** YouTube/Vimeo id (for provider youtube|vimeo). */
  id?: string;
  /** File URL for self-hosted video (provider "file"), e.g. a Supabase Storage URL. */
  src?: string;
  /** Optional .vtt captions for self-hosted video. */
  captions?: string;
  /** Poster — auto for YouTube; required for Vimeo/self-hosted. */
  poster?: string;
  /** When set, the card links to this route instead of playing inline — used for
   *  videos that have their own page (e.g. the webinar replay). */
  href?: string;
}

// Eager-import every watermarked photo in src/assets/gallery as a URL string.
// Sorted by filename (etu-01, etu-02, …) so order is stable.
const photoModules = import.meta.glob("../assets/gallery/*.jpg", {
  eager: true,
  import: "default",
}) as Record<string, string>;

export const GALLERY_PHOTOS: GalleryPhoto[] = Object.keys(photoModules)
  .sort()
  .map((path) => ({
    src: photoModules[path],
    alt: "Electrifying the US community event",
    caption: "Electrifying the US",
  }));

export const GALLERY_VIDEOS: GalleryVideo[] = [
  // Self-hosted testimonial (served from /public/media).
  {
    provider: "file",
    title: "Why I switched to electric",
    src: "/media/testimonial-1.mp4",
    captions: "/media/testimonial-1.vtt",
    poster: "/media/testimonial-1-poster.jpg",
  },
  // Webinar replay — the card links to the replay page rather than playing here,
  // so visitors land on the full write-up. This card always carries the newest
  // episode; earlier parts stay linked from that page.
  {
    provider: "youtube",
    id: "tU5cQuVvmrA",
    title: "Webinar Part 3: From The Pump To The Plug",
    poster: "https://i.ytimg.com/vi/tU5cQuVvmrA/maxresdefault.jpg",
    href: "/from-pump-to-plug-part-3",
  },
  {
    provider: "file",
    title: "Real savings, real drivers",
    src: "/media/testimonial-2.mp4",
    captions: "/media/testimonial-2.vtt",
    poster: "/media/testimonial-2-poster.jpg",
  },

  // Self-hosted example — upload an MP4 to a Supabase Storage public bucket and
  // paste its URL + a poster image. Uncomment to use:
  // {
  //   provider: "file",
  //   title: "Ride & Drive — Atlanta recap",
  //   src: "https://<ref>.supabase.co/storage/v1/object/public/gallery/atlanta-recap.mp4",
  //   poster: GALLERY_PHOTOS[0]?.src,
  // },
];
