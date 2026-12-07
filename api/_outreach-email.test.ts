import { describe, it, expect } from "vitest";
import { renderOutreachEmail, listingUrl, unsubscribeUrl, correctionUrl, DEFAULT_TEMPLATES, templateErrors, mergeTemplates, templatesFrom, templateWarnings, type OutreachTemplate } from "./_outreach-email";
import { SAMPLE_TEMPLATES } from "../src/lib/outreach-samples";
import type { OutreachContact, ListingFacts, OutreachSettings } from "./_outreach-types";

const contact = (over: Partial<OutreachContact> = {}): OutreachContact => ({
  id: "11111111-2222-3333-4444-555555555555",
  name: "Jane Doe",
  role: "EV Program Manager",
  org: "Pacific Gas & Electric",
  org_kind: "utility",
  email: "jane@pge.example",
  state: "CA",
  utility_key: "pge",
  status: "approved",
  step: 0,
  last_sent_at: null,
  unsub_token: "a".repeat(36),
  ...over,
});
const settings: OutreachSettings = {
  dailyCap: 30,
  mailingAddress: "123 Main St, Atlanta, GA 30303",
  senderName: "Electrifying the US",
  replyTo: "team@example.org",
};
const utilityFacts: ListingFacts = { kind: "utility", stateName: "California", programs: ["EV Rebate", "Charger Rebate"], count: 7 };
const ohio: ListingFacts = { kind: "state", stateName: "Ohio", programs: ["Ohio EV Tax Credit"], count: 12 };

describe("renderOutreachEmail", () => {
  it("asks a listed utility whether its programs are correct", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings);
    expect(e.subject).toBe("Is Pacific Gas & Electric's EV rebate listed correctly?");
    expect(e.text).toContain("EV Rebate");
    expect(e.text).toContain("Charger Rebate");
  });

  it("offers to add a utility the site doesn't list yet", () => {
    const e = renderOutreachEmail(contact({ org: "AEP Ohio", state: "OH", utility_key: null }), 1, ohio, settings);
    expect(e.text).toContain("We list 12 programs in Ohio, but nothing from AEP Ohio yet");
    expect(e.subject).toBe("Is AEP Ohio's EV program missing from our Ohio listings?");
  });

  it("asks a coordinator what is missing in their state", () => {
    const e = renderOutreachEmail(contact({ org: "Clean Fuels Ohio", org_kind: "clean_cities", state: "OH", utility_key: null }), 1, ohio, settings);
    expect(e.text).toContain("We list 12 programs in Ohio. Is anything missing?");
    expect(e.subject).toBe("Ohio EV incentives: is anything missing?");
  });

  it("never says \"0 programs\" or \"1 programs\" (36 states have nothing listed yet)", () => {
    const none: ListingFacts = { kind: "state", stateName: "Kansas", programs: [], count: 0 };
    const one: ListingFacts = { kind: "state", stateName: "Maryland", programs: ["MD Excise Credit"], count: 1 };
    const coord = renderOutreachEmail(contact({ org: "KC Clean Cities", org_kind: "clean_cities", state: "KS", utility_key: null }), 1, none, settings);
    const util = renderOutreachEmail(contact({ org: "Evergy", state: "KS", utility_key: null }), 1, none, settings);
    expect(coord.text).toContain("We don't list any Kansas programs yet.");
    expect(util.text).toContain("We don't list any Kansas programs yet, including from Evergy.");
    for (const e of [coord, util]) expect(e.text).not.toMatch(/\b0 programs/);
    const single = renderOutreachEmail(contact({ org: "MD Clean Cities", org_kind: "clean_cities", state: "MD", utility_key: null }), 1, one, settings);
    expect(single.text).toContain("We list 1 program in Maryland.");
  });

  it("keeps follow-ups short, threaded and with the footer", () => {
    const first = renderOutreachEmail(contact(), 1, utilityFacts, settings);
    for (const step of [2, 3] as const) {
      const e = renderOutreachEmail(contact({ step: step - 1 }), step, utilityFacts, settings);
      expect(e.subject).toBe(`Following up: ${first.subject}`);
      expect(e.text.length).toBeLessThan(600);
      expect(e.text).toContain(settings.mailingAddress);
    }
  });

  it("always carries the mailing address, the unsubscribe link and one-click headers", () => {
    const c = contact();
    for (const [step, facts] of [[1, utilityFacts], [1, ohio], [2, ohio], [3, ohio]] as const) {
      const e = renderOutreachEmail(c, step, facts, settings);
      for (const body of [e.text, e.html]) {
        expect(body).toContain("123 Main St, Atlanta, GA 30303");
        expect(body).toContain(unsubscribeUrl(c));
      }
      // Mail apps POST here server-side (RFC 8058); the SPA page would swallow it.
      expect(e.headers["List-Unsubscribe"]).toBe(`<https://electrifyingtheus.com/api/lead?unsub=${c.unsub_token}>`);
      expect(e.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    }
  });

  it("tags site links for click tracking", () => {
    const c = contact();
    expect(listingUrl(c)).toContain(
      `utm_source=outreach&utm_medium=email&utm_campaign=verify-listing&utm_content=${c.id}`,
    );
    expect(unsubscribeUrl(c)).toBe(`https://electrifyingtheus.com/unsubscribe?t=${"a".repeat(36)}`);
  });

  it("wraps every email in the newsletter frame: banner, about paragraph, gray footer with unsubscribe", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings);
    expect(e.html).toContain('src="https://electrifyingtheus.com/email-banner.jpg"');
    expect(e.html).toContain("brand-agnostic partnership");
    expect(e.html).toContain("Learn more at");
    expect(e.html).toContain(unsubscribeUrl(contact()).replace(/&/g, "&amp;"));
    expect(e.html).toContain('href="https://www.instagram.com/electrifyingtheus_/"');
    expect(e.html).toContain('src="https://electrifyingtheus.com/email-icons/instagram.png"');
    expect(e.html).toContain('href="https://www.tiktok.com/@electrifyingtheus_"');
  });

  it("refuses to render without a mailing address", () => {
    expect(() => renderOutreachEmail(contact(), 1, utilityFacts, { ...settings, mailingAddress: "  " })).toThrow(/mailing address/i);
  });

  it("escapes HTML from scraped fields", () => {
    const e = renderOutreachEmail(contact({ org: "<b>X</b>" }), 1, utilityFacts, settings);
    expect(e.html).toContain("&lt;b&gt;");
    expect(e.html).not.toContain("<b>X");
  });

  it("greets the organisation when there is no name", () => {
    expect(renderOutreachEmail(contact({ name: "" }), 1, utilityFacts, settings).text.startsWith("Hello Pacific Gas & Electric team,")).toBe(true);
    expect(renderOutreachEmail(contact(), 1, utilityFacts, settings).text.startsWith("Hi Jane,")).toBe(true);
  });
});

describe("templates", () => {
  const tpl = (over: Partial<OutreachTemplate> = {}): OutreachTemplate => ({
    id: "news", name: "News", kind: "first", subject: "News for {org}",
    body: "{greeting}\n\nWe added a map for {state}. {listing_line}.\n\n{programs}\n\nThanks, {first_name}.",
    cta: "listing", ctaLabel: "See the map", ...over,
  });

  it("the built-ins reproduce the default emails exactly", () => {
    const c = contact();
    for (const [step, id] of [[1, "verify"], [2, "follow-up"], [3, "last-note"]] as const) {
      for (const f of [utilityFacts, ohio]) {
        const t = DEFAULT_TEMPLATES.find((x) => x.id === id)!;
        expect(renderOutreachEmail(c, step, f, settings, t)).toEqual(renderOutreachEmail(c, step, f, settings));
      }
    }
  });

  it("fills placeholders per contact", () => {
    const e = renderOutreachEmail(contact({ org: "AEP Ohio", state: "OH", utility_key: null }), 1, ohio, settings, tpl());
    expect(e.subject).toBe("News for AEP Ohio");
    expect(e.text).toContain("Hi Jane,");
    expect(e.text).toContain("We added a map for Ohio. We list 12 programs in Ohio.");
    expect(e.text).toContain("• Ohio EV Tax Credit");
    expect(e.text).toContain("Thanks, Jane.");
    expect(e.text).toContain(`See the map: ${listingUrl(contact({ state: "OH" }))}`);
    expect(e.text).not.toContain("&correct=1");
  });

  it("keeps the footer, unsubscribe and headers whatever the template says", () => {
    const e = renderOutreachEmail(contact(), 1, ohio, settings, tpl({ body: "Short.", cta: "none" }));
    for (const b of [e.text, e.html]) {
      expect(b).toContain(settings.mailingAddress);
      expect(b).toContain(unsubscribeUrl(contact()));
    }
    expect(e.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(e.text).not.toContain(correctionUrl(contact()));
  });

  it("escapes HTML typed into a template", () => {
    const e = renderOutreachEmail(contact(), 1, ohio, settings, tpl({ body: "<script>x</script>", subject: "Hi" }));
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.html).not.toContain("<script>x");
  });

  it("rejects unknown placeholders, empty fields and a {programs} sharing a paragraph", () => {
    expect(templateErrors(tpl())).toEqual([]);
    expect(templateErrors(tpl({ body: "Hi {frist_name}" }))).toEqual(["Unknown placeholder {frist_name}"]);
    expect(templateErrors(tpl({ subject: " " }))).toContain("Subject is empty");
    expect(templateErrors(tpl({ body: "See {programs} here" }))).toContain("{programs} must be on its own paragraph");
    expect(() => renderOutreachEmail(contact(), 1, ohio, settings, tpl({ subject: "{oops}" }))).toThrow("Unknown placeholder {oops}");
  });

  it("merges stored templates over the built-ins and flags them", () => {
    const edited = { ...DEFAULT_TEMPLATES[0], subject: "Changed" };
    const m = mergeTemplates([edited, tpl()]);
    expect(m.map((t) => t.id)).toEqual(["verify", "follow-up", "last-note", "listing-news", "news"]);
    expect(m[0]).toMatchObject({ subject: "Changed", builtIn: true, edited: true });
    expect(m[1]).toMatchObject({ builtIn: true, edited: false });
    expect(m[3]).toMatchObject({ builtIn: true, edited: false });
    expect(m[4]).toMatchObject({ builtIn: false });
  });

  it("drops malformed stored templates instead of failing", () => {
    expect(templatesFrom([tpl(), { id: 3 }, null, { ...tpl({ id: "bad" }), kind: "weird" }]).map((t) => t.id)).toEqual(["news"]);
    expect(templatesFrom("nope")).toEqual([]);
  });
});

describe("HTML templates (code editor)", () => {
  const html = (over: Partial<OutreachTemplate> = {}): OutreachTemplate => ({
    id: "html-one", name: "HTML one", kind: "first", subject: "Hi {org}", format: "html",
    body: '<h2 style="color:#0b5fd4">Hello {org}</h2>\n<p>{listing_line}.</p>\n{programs}', cta: "correction", ctaLabel: "", ...over,
  });

  it("puts the editor's HTML in the email, with values escaped", () => {
    const e = renderOutreachEmail(contact({ org: "A&B <Power>" }), 1, utilityFacts, settings, html());
    expect(e.html).toContain('<h2 style="color:#0b5fd4">Hello A&amp;B &lt;Power&gt;</h2>');
    expect(e.html).toContain("<li>EV Rebate</li>");
    expect(e.html).not.toContain("<p style=\"margin:0 0 14px\">&lt;h2");
  });

  it("derives a readable plain-text part from the HTML", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings, html());
    expect(e.text).toContain("Hello Pacific Gas & Electric");
    expect(e.text).toContain("We list 7 programs in California.");
    expect(e.text).toContain("• EV Rebate");
    expect(e.text).not.toMatch(/<\/?(h2|p|li|ul)\b/);
  });

  it("keeps the footer, unsubscribe link and headers whatever the HTML says", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings, html({ body: "<p>Only this</p>" }));
    expect(e.html).toContain(settings.mailingAddress);
    expect(e.html).toContain(unsubscribeUrl(contact()));
    expect(e.text).toContain(unsubscribeUrl(contact()));
    expect(e.headers["List-Unsubscribe"]).toBeTruthy();
  });

  it("strips scripts, event handlers and javascript: links", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings,
      html({ body: '<p onclick="x()">Hi</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><iframe src="https://e.x"></iframe>' }));
    expect(e.html).not.toMatch(/<script|onclick|javascript:|<iframe/i);
    expect(e.html).toContain("<p>Hi</p>");
  });

  it("lets block placeholders sit inside HTML, and still rejects unknown ones", () => {
    expect(templateErrors(html({ body: "<div>{programs}</div>" }))).toEqual([]);
    expect(templateErrors(html({ body: "<p>{nope}</p>" }))).toContain("Unknown placeholder {nope}");
  });

  it("keeps format through storage", () => {
    expect(templatesFrom([html()])[0].format).toBe("html");
    expect(templatesFrom([{ ...html(), format: "bogus" }])[0].format).toBe("text");
  });
});

describe("custom values", () => {
  const s = { ...settings, customValues: [{ key: "phone", value: "(555) 010-0100" }, { key: "event_name", value: "Drive <Electric> Week" }] };
  const t: OutreachTemplate = { id: "cv", name: "CV", kind: "first", subject: "About {custom.event_name}",
    body: "{greeting}\n\nCall us at {custom.phone}.", cta: "none", ctaLabel: "" };

  it("fills {custom.key} in subject and body, escaped in HTML", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, s, t);
    expect(e.subject).toBe("About Drive <Electric> Week");
    expect(e.text).toContain("Call us at (555) 010-0100.");
    const h = renderOutreachEmail(contact(), 1, utilityFacts, s, { ...t, body: "{custom.event_name}" });
    expect(h.html).toContain("Drive &lt;Electric&gt; Week");
  });

  it("rejects a custom value that isn't defined", () => {
    expect(templateErrors(t, ["phone"])).toContain("Unknown placeholder {custom.event_name}");
    expect(templateErrors(t, ["phone", "event_name"])).toEqual([]);
    expect(() => renderOutreachEmail(contact(), 1, utilityFacts, settings, t)).toThrow(/custom\.phone/);
  });
});

describe("review fixes (templates)", () => {
  it("keeps follow-ups to one link in HTML too", () => {
    const e = renderOutreachEmail(contact(), 2, utilityFacts, settings);
    expect(e.html).not.toContain(">See the listing<");
  });
  it("rejects stray or misspelled braces in text templates", () => {
    const t: OutreachTemplate = { id: "x", name: "X", kind: "first", subject: "Hi { org }", body: "{greeting\n\nHello", cta: "none", ctaLabel: "" };
    expect(templateErrors(t).some((x) => /Stray \{ or \}/.test(x))).toBe(true);
  });
});

describe("add-your-program link", () => {
  it("opens the form in 'add' mode for a utility we don't list", () => {
    const e = renderOutreachEmail(contact({ org: "AEP Ohio", state: "OH", utility_key: null }), 1, ohio, settings);
    expect(e.text).toMatch(/Add your program: \S+&kind=add/);
    expect(renderOutreachEmail(contact(), 1, utilityFacts, settings).text).not.toContain("kind=add");
  });
});

describe("second review fixes", () => {
  it("an unclosed comment or style in an HTML body can't hide the footer", async () => {
    const { cleanEmailHtml } = await import("./_outreach-email");
    expect(cleanEmailHtml("<p>Hi</p><!-- note")).toBe("<p>Hi</p>");
    expect(cleanEmailHtml("<p>Hi</p><style>body{display:none}")).toBe("<p>Hi</p>");
    expect(cleanEmailHtml("<p>Hi</p><!-- a --><p>there</p>")).toBe("<p>Hi</p><p>there</p>");
    expect(cleanEmailHtml("<title>x</title><p>Hi</p>")).toBe("<p>Hi</p>");
  });
});

describe("stray braces in HTML bodies", () => {
  const html = (body: string): OutreachTemplate => ({ id: "h", name: "H", kind: "first", cta: "listing", ctaLabel: "See it", subject: "Hi {org}", body, format: "html" });
  it("catches a misspelt placeholder in HTML text", () => {
    expect(templateErrors(html("<p>Hi {first name},</p>"))).toContain("Stray { or } (a placeholder is misspelled or not closed)");
  });
  it("still allows CSS braces in style blocks and attributes", () => {
    expect(templateErrors(html("<style>p{color:red}</style><p>Hi {org}</p>"))).toEqual([]);
  });
});

describe("builder: wrapper, preview text, warnings", () => {
  const t = (over: Partial<OutreachTemplate> = {}): OutreachTemplate =>
    ({ id: "x", name: "X", kind: "first", subject: "Quick check for {org}", body: "{greeting}\n\nIs our page right?", cta: "correction", ctaLabel: "", ...over });
  const evergy = contact({ org: "Evergy", name: "Jane Doe", state: "KS", utility_key: "evergy" });
  const kansas: ListingFacts = { kind: "utility", stateName: "Kansas", programs: ["Evergy EV rebate"], count: 4 };

  it("wraps the email in a real document: language, charset, viewport and title", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings, t({ subject: "Is <this> right?" }));
    expect(e.html).toMatch(/^<!doctype html><html lang="en"><head><meta charset="utf-8">/);
    expect(e.html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(e.html).toContain("<title>Is &lt;this&gt; right?</title></head>");
  });

  it("drops the hidden copy of the unsubscribe link (the visible link and the headers stay)", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings, t());
    expect(e.html).not.toMatch(/<span style="display:none">/);
    expect(e.html).toContain(">Unsubscribe</a>");
    expect(e.headers["List-Unsubscribe"]).toMatch(/^<https:/);
  });

  it("puts optional preview text first in the HTML, hidden, with placeholders filled", () => {
    const e = renderOutreachEmail(contact(), 1, utilityFacts, settings, t({ preheader: "A 1-minute check for {org}" }));
    const body = e.html.slice(e.html.indexOf("<body"));
    const pre = body.indexOf("A 1-minute check for Pacific Gas &amp; Electric");
    expect(pre).toBeGreaterThan(0);
    expect(pre).toBeLessThan(body.indexOf("<table"));
    expect(body.slice(0, pre)).toMatch(/display:none/);
    expect(e.text).not.toContain("1-minute check");
    expect(renderOutreachEmail(contact(), 1, utilityFacts, settings, t()).html).not.toContain("max-height:0");
  });

  it("checks preview text like the subject", () => {
    expect(templateErrors(t({ preheader: "x".repeat(151) }))).toContain("Preview text is over 150 characters");
    expect(templateErrors(t({ preheader: "{programs}" }))).toContain("{programs} can only go in the body");
    expect(templateErrors(t({ preheader: "Hi {nope}" }))).toContain("Unknown placeholder {nope}");
    expect(templateErrors(t({ preheader: "Hi {org" }))).toContain("Stray { or } (a placeholder is misspelled or not closed)");
  });

  it("keeps preview text when templates are loaded from settings", () => {
    expect(templatesFrom([{ ...t({ preheader: "Hello" }) }])[0].preheader).toBe("Hello");
    expect(templatesFrom([{ ...t(), preheader: 5 }])[0].preheader).toBeUndefined();
  });

  describe("templateWarnings", () => {
    const warn = (over: Partial<OutreachTemplate>, custom: { key: string; value: string }[] = []) => {
      const tpl = t(over);
      return templateWarnings(tpl, renderOutreachEmail(evergy, tpl.kind === "first" ? 1 : 2, kansas, { ...settings, customValues: custom }, tpl), custom);
    };

    it("finds nothing to flag in the built-in templates and the samples", () => {
      for (const tpl of [...DEFAULT_TEMPLATES, ...SAMPLE_TEMPLATES]) expect(warn(tpl), tpl.name).toEqual([]);
    });
    it("flags a long subject for the contact being previewed", () => {
      expect(warn({ subject: "A very long subject line for {org} that keeps going well past what inboxes show" }).join()).toMatch(/subject is \d+ characters/i);
    });
    it("flags a fake reply or forward prefix", () => {
      expect(warn({ subject: "Re: your listing" }).join()).toMatch(/"Re:"/);
      expect(warn({ subject: "FWD: your listing" }).join()).toMatch(/"Re:"/);
    });
    it("flags shouting and spam phrases", () => {
      expect(warn({ subject: "URGENT ACTION NEEDED for {org}" }).join()).toMatch(/capital/i);
      expect(warn({ body: "{greeting}\n\nPlease look!!" }).join()).toMatch(/!!/);
      expect(warn({ body: "{greeting}\n\nAct now, it's 100% free." }).join()).toMatch(/spam filters/i);
    });
    it("doesn't call normal acronyms shouting, even across fields", () => {
      expect(warn({ body: "{greeting}\n\nDo you fund NEVI EV DC fast chargers?" })).toEqual([]);
      expect(warn({ subject: "Your charger rebate for EV", preheader: "DC FAST chargers too" })).toEqual([]);
      expect(warn({ body: "{greeting}\n\nPLEASE ACT NOW." }).join()).toMatch(/capital/i);
    });
    it("flags a long body", () => {
      expect(warn({ body: `{greeting}\n\n${"word ".repeat(210)}` }).join()).toMatch(/\d+ words/);
    });
    it("flags more than 2 links in the body", () => {
      const body = '<p>{greeting}</p><p><a href="https://a.org">A</a> <a href="https://b.org">B</a> <a href="https://c.org">C</a></p>';
      expect(warn({ format: "html", body }).join()).toMatch(/3 links/);
      expect(warn({ body: "{greeting}\n\nSee https://a.org and https://b.org and https://c.org" }).join()).toMatch(/3 links/);
    });
    it("flags vague link text, images without alt text and links that will be removed", () => {
      expect(warn({ format: "html", body: '<p>{greeting}</p><p><a href="https://a.org">Click here</a></p>' }).join()).toMatch(/click here/i);
      expect(warn({ format: "html", body: '<p>{greeting}</p><img src="https://a.org/x.png">' }).join()).toMatch(/alt text/i);
      expect(warn({ format: "html", body: '<p>{greeting}</p><img src="https://a.org/x.png" alt="">' })).toEqual([]);
      expect(warn({ format: "html", body: '<p>{greeting}</p><a href="javascript:alert(1)">x</a>' }).join()).toMatch(/removed/i);
    });
    it("flags a <style> block, which is removed before sending", () => {
      expect(warn({ format: "html", body: "<style>p{color:red}</style><p>{greeting}</p>" }).join()).toMatch(/<style>/);
    });
    it("flags an email Gmail would clip", () => {
      const big = t({ format: "html", body: "<p>{greeting}</p>" });
      const e = renderOutreachEmail(evergy, 1, kansas, settings, big);
      expect(templateWarnings(big, { ...e, html: e.html + " ".repeat(110_000) }).join()).toMatch(/Gmail/);
    });
    it("flags a custom value that is blank", () => {
      expect(warn({ body: "{greeting}\n\nCall {custom.phone}." }, [{ key: "phone", value: " " }]).join()).toMatch(/\{custom\.phone\} is blank/);
    });
  });
});
