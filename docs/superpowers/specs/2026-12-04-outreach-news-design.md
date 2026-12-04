# Outreach: news inside the listing email

Date: 2026-12-04 · Status: draft for owner approval · Extends `2026-12-03-outreach-design.md`

## Intent

Listing emails to utility and EV contacts can carry a short "what's new" section with articles from the site's `/news` page, so a contact sees the site is active and useful, not only a correction request. Not a newsletter: no separate send, no subscriber list, no new audience.

## Decided by the owner

- **News inside the listing email**, not a separate newsletter send and not a newsletter invitation.
- **Hand-picked per batch, latest 2 as default.** When previewing a batch, the editor ticks up to 3 articles; nothing ticked means the 2 newest.
- **Only templates with a `{news}` placeholder** get the section. Built-in templates and existing custom templates are unchanged.
- **Approach 1: the browser sends the picks**, the same way listing facts are sent today (`cleanFacts`).

## Approaches considered

1. **Browser sends the picked articles (chosen).** Picker uses the same list `/news` shows (CMS `site_blog_posts` merged with the curated `src/data/blog-posts.ts`, hidden posts dropped). Preview/send carry up to 3 `{ slug, title, summary }`; the server validates, caps and escapes them and builds each link itself. No migration. Trade-off: text comes from the editor's browser (trusted editors; same model as listing facts).
2. Server looks articles up itself. Only CMS posts are reachable server-side; the curated list imports Vite image assets the API can't load. More work and duplication.
3. Store news in the template. Rejected: the owner wants per-batch picks.

## Behaviour

- **Placeholder:** `{news}` is a block placeholder like `{programs}`: body only, on its own paragraph in plain-text templates, allowed anywhere in HTML bodies. Listed in the placeholder buttons and the Custom values "Built-in values" table.
- **Rendering:** a list of the picked articles, each as its title linked to `https://electrifyingtheus.com/news/<slug>?utm_source=outreach&utm_medium=email&utm_campaign=news` plus a one-line summary.
  - Plain text: `• Title` then the summary, then the link on its own line.
  - HTML: a `<ul>` with each item's title as a link and the summary in muted text. No images, because mail apps often block them and they add weight.
  - The template author writes any heading ("What's new") around the placeholder.
- **No news:** if there are no picks and no published articles, `{news}` renders nothing and the paragraph is dropped (as `{programs}` does with no programs).
- **Template editor preview:** fills `{news}` with the 2 newest articles.
- **Batch preview:** when the chosen template contains `{news}`, a "News for this batch" picker appears, listing the 10 newest articles with checkboxes, max 3. The default is the 2 newest pre-ticked. Changing the picks makes the preview stale (like a body edit), so Send waits for "Update preview". Send uses exactly the picks the preview showed.
- **Server validation:** at most 3 items. Slug must match `^[a-z0-9-]{1,120}$` or the item is dropped. Title is capped at 140 characters and summary at 200, with whitespace collapsed. Text is escaped in HTML. The link is always built from the site base and the slug, never taken from the request.
- **Suggestions:** news links count toward the "more than 2 links" suggestion, which then says the count includes news.
- **Samples:** one new HTML sample, "Design: Listing + news", uses `{listing_paragraph}` then a "What's new" heading and `{news}`.

## Non-goals

- A newsletter send, subscriber lists, or GHL changes.
- Images or event listings in the section. Events could be a later `{events}` placeholder.
- Click tracking per news article. UTM tags only, so site analytics can see the visits.
- Changing built-in templates.

## Constraints

- No emails are sent while building or testing. Sending stays paused.
- No migration, no install and no env change.
- Outreach work stays uncommitted until the owner asks.

## Left to the builder

The picker's exact layout, the wording of the empty-news state, and where the summary text comes from (the article's excerpt, cut at a word boundary).
