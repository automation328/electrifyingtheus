import { describe, it, expect } from "vitest";
import { blocksToHtml, blocksFrom, blocksFromText, newEmailBlock, BLOCK_TYPES, type EmailBlock } from "./_email-blocks";
import { renderOutreachEmail, templateErrors, templatesFrom, cleanNews } from "./_outreach-email";
import type { OutreachContact, OutreachTemplate } from "./_outreach-types";

const contact: OutreachContact = { id: "c1", name: "Jane Doe", role: "", org: "Evergy <Co>", org_kind: "utility", email: "j@e.org",
  state: "KS", utility_key: null, status: "approved", step: 0, last_sent_at: null, unsub_token: "a".repeat(36) };
const facts = { kind: "state" as const, stateName: "Kansas", programs: ["Rebate A"], count: 1 };
const settings = { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org" };

describe("email builder blocks", () => {
  it("compiles every block type to inline-styled HTML that passes template checks", () => {
    const blocks = BLOCK_TYPES.map(newEmailBlock).map((b) => (b.type === "image" ? { ...b, src: "https://x.org/a.png", alt: "Car" } : b));
    const html = blocksToHtml(blocks);
    expect(html).toContain("<h1 style=");
    expect(html).toContain("<img src=\"https://x.org/a.png\" alt=\"Car\"");
    expect(html).toContain("<hr style=");
    expect(html).toContain("{listing_paragraph}");
    const t: OutreachTemplate = { id: "b", name: "B", kind: "first", subject: "Hi {org}", format: "html", body: html, blocks, cta: "none", ctaLabel: "" };
    expect(templateErrors(t)).toEqual([]);
    const e = renderOutreachEmail(contact, 1, facts, settings, t);
    expect(e.html).toContain("Evergy &lt;Co&gt;"); // placeholder values are escaped by the renderer
    expect(e.html).toContain("Hi Jane,");
    expect(e.text).toContain("We list 1 program in Kansas");
  });

  it("escapes typed text, allows **bold** and [links](https://…), and drops unsafe links", () => {
    const b: EmailBlock = { id: "t", type: "text", text: "<script>x</script> **bold** [site](https://a.org/?q=1&r=2) [bad](javascript:alert(1))", align: "left" };
    const html = blocksToHtml([b]);
    expect(html).not.toContain("<script>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('<a href="https://a.org/?q=1&amp;r=2"');
    expect(html).not.toContain('href="javascript');
    expect(blocksToHtml([{ id: "b", type: "button", label: "Go", url: "javascript:alert(1)", align: "left", color: "#000000" }])).toBe("");
    expect(blocksToHtml([{ id: "b", type: "button", label: "Book", url: "{custom.booking}", align: "center", color: "#123456" }])).toContain('href="{custom.booking}"');
  });

  it("keeps only well-formed blocks from storage, and the server recompiles the body from them", () => {
    const stored = blocksFrom([{ type: "heading", text: "Hi", size: "huge", align: "middle", color: "red" }, { type: "video" }, null, { type: "spacer", height: 9999 }]);
    expect(stored).toMatchObject([{ type: "heading", size: "large", align: "left", color: "#16202c" }, { type: "spacer", height: 120 }]);
    const [t] = templatesFrom([{ id: "x", name: "X", kind: "first", subject: "S", format: "html", body: "<p>tampered</p>", cta: "none", ctaLabel: "",
      blocks: [{ id: "a1", type: "text", text: "Real", align: "left" }] }]);
    expect(t.body).toContain("Real");
    expect(t.body).not.toContain("tampered");
    expect(t.blocks).toHaveLength(1);
  });

  it("puts the picked news articles in the email, linked to the site with UTM tags, and drops the section when there are none", () => {
    const blocks: EmailBlock[] = [{ id: "n1", type: "news", heading: "What's new" }];
    const t: OutreachTemplate = { id: "b", name: "B", kind: "first", subject: "S", format: "html", body: blocksToHtml(blocks), blocks, cta: "none", ctaLabel: "" };
    const news = [{ slug: "ohio-rebate", title: "Ohio adds <a> rebate", summary: "Up to $2,500.", image: "/assets/ohio.jpg" }];
    const e = renderOutreachEmail(contact, 1, facts, settings, t, news);
    expect(e.html).toContain('href="https://electrifyingtheus.com/news/ohio-rebate?utm_source=outreach&amp;utm_medium=email&amp;utm_campaign=news"');
    expect(e.html).toContain("Ohio adds &lt;a&gt; rebate");
    expect(e.html).toContain("What's new");
    expect(e.html).toContain('<img src="https://electrifyingtheus.com/assets/ohio.jpg" alt="Ohio adds &lt;a&gt; rebate"');
    expect(e.text).toContain("Ohio adds <a> rebate (https://electrifyingtheus.com/news/ohio-rebate?");
    expect(renderOutreachEmail(contact, 1, facts, settings, t, []).html).not.toContain("news-item");

    const text: OutreachTemplate = { ...t, format: "text", blocks: undefined, body: "{greeting}\n\n{news}\n\nThanks" };
    const plain = renderOutreachEmail(contact, 1, facts, settings, text, news);
    expect(plain.text).toContain("• Ohio adds <a> rebate\nUp to $2,500.\nhttps://electrifyingtheus.com/news/ohio-rebate?");
    expect(plain.html).toContain("news-item");
    expect(renderOutreachEmail(contact, 1, facts, settings, text, []).text).toMatch(/Hi Jane,\n\nThanks/);
    expect(templateErrors({ ...text, subject: "News: {news}" })).toContain("{news} can only go in the body");
  });

  it("keeps only safe news items: 3 at most, real slugs, capped text", () => {
    const out = cleanNews([
      { slug: "a", title: "  One   two ", summary: "x".repeat(500) }, { slug: "../evil", title: "Bad" }, { slug: "b", title: "" },
      { slug: "c", title: "C" }, { slug: "d", title: "D" }, { slug: "e", title: "E" },
    ]);
    expect(out.map((n) => n.slug)).toEqual(["a", "c", "d"]);
    expect(out[0]).toMatchObject({ title: "One two" });
    expect(cleanNews([{ slug: "a", title: "A", image: "javascript:alert(1)" }, { slug: "b", title: "B", image: "https://x.org/b.jpg" }]).map((n) => n.image)).toEqual([undefined, "https://x.org/b.jpg"]);
    expect(out[0].summary).toHaveLength(200);
    expect(cleanNews("nope")).toEqual([]);
  });

  it("turns an existing plain-text body into blocks, keeping placeholders", () => {
    const b = blocksFromText("{greeting}\n\n{listing_paragraph}\n\nThanks!");
    expect(b.map((x) => x.type)).toEqual(["text", "listing", "text"]);
    expect(b[0]).toMatchObject({ text: "{greeting}" });
  });
});
