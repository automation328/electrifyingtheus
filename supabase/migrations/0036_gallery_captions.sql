-- WCAG 1.2.2: captions for videos uploaded through the CMS.
-- A WebVTT URL for a file video's <track>. Same-origin paths (/media/captions/…)
-- or any CORS-enabled URL (the player adds crossorigin for other origins).
alter table public.site_gallery add column if not exists captions text;
