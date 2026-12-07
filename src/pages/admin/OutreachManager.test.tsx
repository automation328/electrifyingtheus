import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import OutreachManager from "./OutreachManager";
import * as api from "@/lib/admin-api";

const row = (id: string, name: string) => ({
  id, name, role: "", org: "Org", org_kind: "utility", email: `${id}@x.org`, state: "OH", utility_key: null,
  status: "approved", step: 0, last_sent_at: null, unsub_token: "a".repeat(36), source: "s", source_url: "https://x.org", clicked_at: null, notes: "",
});

vi.mock("@/lib/admin-api", () => ({
  outreachList: vi.fn(async () => ({
    rows: [row("c1", "Ann"), row("c2", "Bob")], counts: { approved: 2 }, sentToday: 0,
    settings: { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "", customValues: [{ key: "phone", value: "555-0100" }] },
    templates: [
      { id: "verify", name: "Verify your listing", kind: "first", subject: "{listing_subject}", body: "{greeting}\n\n{listing_paragraph}", cta: "correction", ctaLabel: "", builtIn: true, edited: false },
      { id: "follow-up", name: "First follow-up", kind: "follow-up", subject: "Following up: {listing_subject}", body: "{greeting}\n\nBumping.", cta: "correction", ctaLabel: "", builtIn: true, edited: false },
    ],
  })),
  outreachPreview: vi.fn(async (ids: string[]) => ({
    send: ids, excluded: [], remainingToday: 30, sample: { subject: "Hi", html: "<p>Hi</p>", text: "Hi", headers: {} },
  })),
  outreachSend: vi.fn(async () => ({ sent: 1, failed: [], excluded: [] })),
  outreachSearch: vi.fn(async () => ({
    results: [
      { source: "clean-cities", org: "KC Clean Cities", org_kind: "clean_cities", name: "Drew", role: "Coordinator", email: "drew@kc.org", website: null, phone: null, city: null, state: "KS", source_url: "https://cleancities.energy.gov/x", status: null },
      { source: "clean-cities", org: "Known Org", org_kind: "clean_cities", name: "Kim", role: "", email: "kim@k.org", website: null, phone: null, city: null, state: "KS", source_url: "https://cleancities.energy.gov/x", status: "contact" },
      { source: "dealers", org: "Joe's Ford", org_kind: "dealer", name: "", role: "", email: null, website: "https://joesford.example", phone: "316", city: "Wichita", state: "KS", source_url: "https://www.openstreetmap.org/node/1", status: null },
    ],
    errors: [{ source: "utilities", error: "Enter a city to find its utility." }],
  })),
  outreachFindInbox: vi.fn(async () => ({ emails: ["sales@joesford.example"], checked: ["https://joesford.example"] })),
  outreachImportRows: vi.fn(async () => ({ imported: 2, skipped: 0, invalid: 0 })),
  outreachMarkReplied: vi.fn(async () => ({ marked: 1, skipped: 0, notFound: ["who@y.org"] })),
  outreachTestSend: vi.fn(async () => ({ sent: 1, failed: [] })),
  outreachAdd: vi.fn(), outreachUpdate: vi.fn(), outreachApprove: vi.fn(async () => ({ approved: 2 })), outreachSuppress: vi.fn(), outreachImport: vi.fn(async () => ({ imported: 1, skipped: 0, nextOffset: null })), outreachCheck: vi.fn(),
  listRows: vi.fn(async () => [{ id: "s1", key: "outreach", value: { mailingAddress: "1 Main St", dailyCap: 30 } }]),
  insertRow: vi.fn(), updateRow: vi.fn(async () => ({})),
}));

describe("OutreachManager", () => {
  it("sends only to the people in the preview, even if the selection changed after", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Ann" }));
    fireEvent.click(screen.getByRole("button", { name: /preview/i }));
    const sendBtn = await screen.findByRole("button", { name: /send 1 email/i });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Bob" }));
    // Changing the selection invalidates the preview, or Send still targets only Ann.
    if (screen.queryByRole("button", { name: /send \d+ email/i })) fireEvent.click(sendBtn);
    await waitFor(() => {
      for (const [ids] of vi.mocked(api.outreachSend).mock.calls) expect(ids).toEqual(["c1"]);
    });
    expect(screen.queryByRole("button", { name: /send 1 email/i })).toBeNull();
  });

  it("edits the email for this batch: Send waits for a refreshed preview, then sends exactly that", async () => {
    vi.mocked(api.outreachSend).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Ann" }));
    fireEvent.click(screen.getByRole("button", { name: /^preview$/i }));
    const body = await screen.findByLabelText(/^body/i);
    expect(screen.getByLabelText(/^subject/i)).toHaveValue("{listing_subject}");
    fireEvent.change(body, { target: { value: "{greeting}\n\nHello." } });
    expect(screen.getByRole("button", { name: /send 1 email/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /update preview/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /send 1 email/i })).toBeEnabled());
    expect(api.outreachPreview).toHaveBeenLastCalledWith(["c1"], 1, expect.anything(),
      { templateId: "verify", override: { subject: "{listing_subject}", body: "{greeting}\n\nHello." } });
    fireEvent.click(screen.getByRole("button", { name: /send 1 email/i }));
    await waitFor(() => expect(api.outreachSend).toHaveBeenCalledWith(["c1"], 1, expect.anything(),
      { templateId: "verify", override: { subject: "{listing_subject}", body: "{greeting}\n\nHello." } }));
  });

  it("creates a template and saves it with the other outreach settings intact", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template name/i), { target: { value: "Map launch" } });
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "A new map for {state}" } });
    fireEvent.change(screen.getByLabelText(/template body/i), { target: { value: "{greeting}\n\nWe launched a map." } });
    fireEvent.click(screen.getByRole("button", { name: /save template/i }));
    await waitFor(() => expect(api.updateRow).toHaveBeenCalled());
    const [table, id, row] = vi.mocked(api.updateRow).mock.calls[0] as unknown as [string, string, { key: string; value: Record<string, unknown> }];
    expect([table, id, row.key]).toEqual(["site_settings", "s1", "outreach"]);
    expect(row.value).toMatchObject({ mailingAddress: "1 Main St", dailyCap: 30 });
    expect(row.value.templates).toEqual([
      { id: "map-launch", name: "Map launch", kind: "first", subject: "A new map for {state}", body: "{greeting}\n\nWe launched a map.", cta: "correction", ctaLabel: "" },
    ]);
  });

  it("won't save a template with a mistyped placeholder", async () => {
    vi.mocked(api.updateRow).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template name/i), { target: { value: "Oops" } });
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "Hi {frist_name}" } });
    fireEvent.change(screen.getByLabelText(/template body/i), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: /save template/i }));
    const form = screen.getByLabelText(/template name/i).closest("form")!;
    expect(await within(form).findByText(/unknown placeholder \{frist_name\}/i)).toBeInTheDocument();
    expect(api.updateRow).not.toHaveBeenCalled();
  });

  it("previews a template live while it is being written, as a real contact would get it", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "Hi {org}" } });
    fireEvent.change(screen.getByLabelText(/template body/i), { target: { value: "{greeting}\n\nBig news for {state}." } });
    const pane = screen.getByRole("region", { name: /template preview/i });
    expect(within(pane).getByText("Hi Org")).toBeInTheDocument();
    const frame = within(pane).getByTitle(/template email preview/i);
    expect(frame.getAttribute("srcdoc")).toContain("Big news for Ohio.");
    expect(frame.getAttribute("srcdoc")).toContain("Unsubscribe");
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "Hi {frist_name}" } });
    expect(within(pane).getByText(/unknown placeholder \{frist_name\}/i)).toBeInTheDocument();
  });

  it("finds contacts by state and city, finds a missing inbox, and imports the chosen ones", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^find contacts$/i }));
    fireEvent.change(screen.getByLabelText(/^state$/i), { target: { value: "ks" } });
    fireEvent.change(screen.getByLabelText(/^city/i), { target: { value: "Wichita" } });
    fireEvent.click(screen.getByRole("button", { name: /^search$/i }));
    await screen.findByText("KC Clean Cities");
    expect(api.outreachSearch).toHaveBeenCalledWith({ state: "KS", city: "Wichita", sources: ["clean-cities", "utilities", "chargers", "dealers"], radius: 15 });
    expect(screen.getByText(/enter a city to find its utility/i)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /select known org/i })).toBeNull(); // already a contact
    fireEvent.click(screen.getByRole("checkbox", { name: /select kc clean cities/i }));
    fireEvent.click(screen.getByRole("button", { name: /find inbox for joe's ford/i }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /select joe's ford/i }));
    fireEvent.click(screen.getByRole("button", { name: /import 2 selected/i }));
    await waitFor(() => expect(api.outreachImportRows).toHaveBeenCalled());
    const rows = vi.mocked(api.outreachImportRows).mock.calls[0][0] as { email: string; source: string }[];
    expect(rows.map((r) => [r.email, r.source])).toEqual([["drew@kc.org", "clean-cities"], ["sales@joesford.example", "dealers"]]);
  });

  it("previews the email at mobile and desktop width", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "Hi {org}" } });
    const pane = screen.getByRole("region", { name: /template preview/i });
    const desktop = within(pane).getByRole("button", { name: "Desktop" });
    const mobile = within(pane).getByRole("button", { name: "Mobile" });
    expect(desktop).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(mobile);
    expect(mobile).toHaveAttribute("aria-pressed", "true");
    expect(within(pane).getByTitle(/template email preview/i).style.width).toBe("375px");
  });

  it("designs an email in the visual builder: adds, edits, reorders and deletes blocks, previews and saves", async () => {
    vi.mocked(api.updateRow).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /design email/i }));
    expect((screen.getByLabelText(/^format$/i) as HTMLSelectElement).value).toBe("builder");
    const list = screen.getByRole("list", { name: /email blocks/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4); // starter: heading, greeting, listing, closing line
    fireEvent.change(screen.getByLabelText(/template name/i), { target: { value: "Spring news" } });

    fireEvent.click(screen.getByRole("button", { name: /add button block/i }));
    fireEvent.change(screen.getByLabelText(/button text/i), { target: { value: "Book a call" } });
    fireEvent.change(screen.getByLabelText(/^link \(/i), { target: { value: "https://cal.example/etu" } });
    const frame = () => within(screen.getByRole("region", { name: /template preview/i })).getByTitle(/template email preview/i).getAttribute("srcdoc") ?? "";
    expect(frame()).toContain('href="https://cal.example/etu"');
    expect(frame()).toContain("Book a call");
    expect(frame()).toContain("EV incentives in Ohio"); // heading's {state} filled for the preview contact

    // The new button is last; move it up one, past the closing text.
    fireEvent.click(screen.getByRole("button", { name: /move button block 5 up/i }));
    expect(within(list).getAllByRole("listitem")[3]).toHaveTextContent(/button/i);
    fireEvent.click(screen.getByRole("button", { name: /delete heading block 1/i }));
    expect(frame()).not.toContain("EV incentives in Ohio");

    fireEvent.click(screen.getByRole("button", { name: /save template/i }));
    await waitFor(() => expect(api.updateRow).toHaveBeenCalled());
    const saved = (vi.mocked(api.updateRow).mock.calls[0][2] as { value: { templates: { format?: string; body: string; blocks?: { type: string }[] }[] } }).value.templates[0];
    expect(saved).toMatchObject({ format: "html" });
    expect(saved.blocks?.map((x) => x.type)).toEqual(["text", "listing", "button", "text"]);
    expect(saved.body).toContain("Book a call");
  });

  it("switches a plain-text template into the builder, keeping its words and placeholders", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template body/i), { target: { value: "{greeting}\n\n{listing_paragraph}\n\nThanks!" } });
    fireEvent.change(screen.getByLabelText(/^format$/i), { target: { value: "builder" } });
    const items = within(screen.getByRole("list", { name: /email blocks/i })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([expect.stringMatching(/text.*\{greeting\}/i), expect.stringMatching(/listing/i), expect.stringMatching(/thanks!/i)]);
  });

  it("picks the news articles for a batch: 2 newest by default, a change needs a fresh preview, Send uses what was previewed", async () => {
    vi.mocked(api.outreachPreview).mockClear(); vi.mocked(api.outreachSend).mockClear();
    const orig = vi.mocked(api.outreachList).getMockImplementation()!;
    const base = await orig({});
    vi.mocked(api.outreachList).mockImplementation(async () => ({ ...base, templates: [...(base.templates ?? []),
      { id: "with-news", name: "With news", kind: "first", subject: "Hi", body: "{greeting}\n\n{news}", cta: "correction", ctaLabel: "", builtIn: false, edited: false }] }));
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByLabelText(/select ann/i));
    fireEvent.change(screen.getByLabelText(/^template$/i), { target: { value: "with-news" } });
    fireEvent.click(screen.getByRole("button", { name: /^preview$/i }));
    const picker = await screen.findByRole("group", { name: /news for this batch/i });
    const boxes = within(picker).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.filter((b) => b.checked)).toHaveLength(2);
    const sentNews = vi.mocked(api.outreachPreview).mock.calls[0][3]?.news ?? [];
    expect(sentNews).toHaveLength(2);

    fireEvent.click(boxes[2]); // a third article: preview is now out of date
    expect(screen.getByRole("button", { name: /send 1 email/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /update preview/i }));
    await waitFor(() => expect(vi.mocked(api.outreachPreview)).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.outreachPreview).mock.calls[1][3]?.news).toHaveLength(3);
    expect(boxes[3].disabled).toBe(true); // 3 is the limit
    await waitFor(() => expect(screen.getByRole("button", { name: /send 1 email/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /send 1 email/i }));
    await waitFor(() => expect(api.outreachSend).toHaveBeenCalled());
    expect(vi.mocked(api.outreachSend).mock.calls[0][3]?.news?.map((n) => n.slug)).toEqual(vi.mocked(api.outreachPreview).mock.calls[1][3]?.news?.map((n) => n.slug));
    vi.mocked(api.outreachList).mockImplementation(orig);
  });

  it("sends a test of the template being edited to a typed address", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /design email/i }));
    fireEvent.change(screen.getByLabelText(/send a test to/i), { target: { value: "me@x.org" } });
    fireEvent.click(screen.getByRole("button", { name: /send test/i }));
    expect(await screen.findByText(/test sent to me@x.org/i)).toBeInTheDocument();
    const [tpl, contact, , to] = vi.mocked(api.outreachTestSend).mock.calls[0];
    expect(tpl).toMatchObject({ format: "html", blocks: expect.any(Array) });
    expect(contact).toMatchObject({ org: "Org", state: "OH" });
    expect(to).toBe("me@x.org");
  });

  it("writes a template in HTML with the code editor and previews it", async () => {
    vi.mocked(api.updateRow).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    fireEvent.click(screen.getByRole("button", { name: /new template/i }));
    fireEvent.change(screen.getByLabelText(/template name/i), { target: { value: "Coded" } });
    fireEvent.change(screen.getByLabelText(/template subject/i), { target: { value: "Hi {org}" } });
    fireEvent.change(screen.getByLabelText(/^format$/i), { target: { value: "html" } });
    const code = screen.getByLabelText(/template body \(html\)/i) as HTMLTextAreaElement;
    expect(code.value).toContain("<p>{greeting}</p>");
    fireEvent.change(code, { target: { value: '<h2 style="color:red">Hello {org}</h2><p>Call {custom.phone}</p>' } });
    const frame = within(screen.getByRole("region", { name: /template preview/i })).getByTitle(/template email preview/i);
    expect(frame.getAttribute("srcdoc")).toContain('<h2 style="color:red">Hello Org</h2>');
    expect(frame.getAttribute("srcdoc")).toContain("Call 555-0100");
    fireEvent.click(screen.getByRole("button", { name: /save template/i }));
    await waitFor(() => expect(api.updateRow).toHaveBeenCalled());
    const row = vi.mocked(api.updateRow).mock.calls[0][2] as { value: { templates: { format?: string }[] } };
    expect(row.value.templates[0]).toMatchObject({ id: "coded", format: "html" });
  });

  it("keeps custom values that every template can use", async () => {
    vi.mocked(api.updateRow).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^custom values$/i }));
    const panel = screen.getByRole("region", { name: /custom values/i });
    expect(within(panel).getByDisplayValue("phone")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /add value/i }));
    fireEvent.change(within(panel).getByLabelText("Name 2"), { target: { value: "event_name" } });
    fireEvent.change(within(panel).getByLabelText("Value 2"), { target: { value: "Drive Electric Week" } });
    fireEvent.click(within(panel).getByRole("button", { name: /save custom values/i }));
    await waitFor(() => expect(api.updateRow).toHaveBeenCalled());
    const row = vi.mocked(api.updateRow).mock.calls[0][2] as { value: Record<string, unknown> };
    expect(row.value.customValues).toEqual([{ key: "phone", value: "555-0100" }, { key: "event_name", value: "Drive Electric Week" }]);
    expect(row.value).toMatchObject({ mailingAddress: "1 Main St" });
  });

  it("won't save a custom value name that can't be a placeholder", async () => {
    vi.mocked(api.updateRow).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^custom values$/i }));
    const panel = screen.getByRole("region", { name: /custom values/i });
    fireEvent.change(within(panel).getByLabelText("Name 1"), { target: { value: "Event Name!" } });
    fireEvent.click(within(panel).getByRole("button", { name: /save custom values/i }));
    expect(await within(panel).findByText(/lowercase letters, numbers and _/i)).toBeInTheDocument();
    expect(api.updateRow).not.toHaveBeenCalled();
  });

  it("filters search results by email, type and keyword, and sends the chosen radius", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    const panel = screen.getByRole("region", { name: /find contacts/i });
    fireEvent.change(within(panel).getByLabelText(/^state$/i), { target: { value: "KS" } });
    fireEvent.change(within(panel).getByLabelText(/city \(optional\)/i), { target: { value: "Wichita" } });
    fireEvent.change(within(panel).getByLabelText(/radius/i), { target: { value: "25" } });
    fireEvent.click(within(panel).getByRole("button", { name: /^search$/i }));
    await within(panel).findByText("Joe's Ford");
    expect(vi.mocked(api.outreachSearch).mock.calls.at(-1)![0]).toMatchObject({ radius: 25 });
    fireEvent.click(within(panel).getByLabelText(/only with email/i));
    expect(within(panel).queryByText("Joe's Ford")).toBeNull();
    expect(within(panel).getByText("KC Clean Cities")).toBeInTheDocument();
    fireEvent.click(within(panel).getByLabelText(/only with email/i));
    fireEvent.change(within(panel).getByLabelText(/^type$/i), { target: { value: "dealers" } });
    expect(within(panel).queryByText("KC Clean Cities")).toBeNull();
    expect(within(panel).getByText("Joe's Ford")).toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText(/^type$/i), { target: { value: "" } });
    fireEvent.change(within(panel).getByLabelText(/keyword/i), { target: { value: "known" } });
    expect(within(panel).getByText("Known Org")).toBeInTheDocument();
    expect(within(panel).queryByText("KC Clean Cities")).toBeNull();
  });

  it("only imports picked results that are still shown", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    const panel = screen.getByRole("region", { name: /find contacts/i });
    fireEvent.change(within(panel).getByLabelText(/^state$/i), { target: { value: "KS" } });
    fireEvent.click(within(panel).getByRole("button", { name: /^search$/i }));
    fireEvent.click(await within(panel).findByRole("checkbox", { name: /select kc clean cities/i }));
    expect(within(panel).getByRole("button", { name: /import 1 selected/i })).toBeEnabled();
    fireEvent.change(within(panel).getByLabelText(/^type$/i), { target: { value: "dealers" } });
    expect(within(panel).getByRole("button", { name: /import 0 selected/i })).toBeDisabled();
  });

  it("filters the contact list by state, and imports Clean Cities for one state", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText(/filter by state/i), { target: { value: "OH" } });
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ state: "OH" }));
    fireEvent.click(screen.getByRole("button", { name: /^import$/i }));
    const imp = screen.getByRole("region", { name: /import contacts/i });
    fireEvent.change(within(imp).getByLabelText(/coordinators in state/i), { target: { value: "ga" } });
    fireEvent.click(within(imp).getByRole("button", { name: /import coordinators/i }));
    await waitFor(() => expect(api.outreachImport).toHaveBeenCalledWith({ source: "clean-cities", state: "GA" }));
  });

  it("is clear to keyboard and screen-reader users", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    const templatesBtn = await screen.findByRole("button", { name: /^templates$/i });
    expect(templatesBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(templatesBtn);
    expect(templatesBtn).toHaveAttribute("aria-expanded", "true");
    // The polite live region is there before any message, so messages are announced.
    expect(document.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
    // Replies must reach the team: warn when no reply-to is set.
    expect(screen.getByText(/add a reply-to inbox in settings/i)).toBeInTheDocument();
  });

  it("clears the selection when the filter changes, so hidden contacts aren't emailed", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("checkbox", { name: /select ann/i }));
    const count = () => screen.getByText((_, el) => el?.tagName === "SPAN" && /^\d+ selected$/.test(el.textContent ?? "")).textContent;
    expect(count()).toBe("1 selected");
    fireEvent.click(screen.getByRole("button", { name: /^new/i }));
    expect(count()).toBe("0 selected");
  });

  it("filters the list by organisation type", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText(/filter by type/i), { target: { value: "utility" } });
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ org_kind: "utility" }));
  });

  it("adds a contact without a source page, with a phone number", async () => {
    vi.mocked(api.outreachAdd).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^add contact$/i }));
    const form = screen.getByRole("form", { name: /add contact/i });
    fireEvent.change(within(form).getByLabelText(/organization/i), { target: { value: "Evergy" } });
    fireEvent.change(within(form).getByLabelText(/^email$/i), { target: { value: "ev@evergy.example" } });
    fireEvent.change(within(form).getByLabelText(/phone/i), { target: { value: "316-555-0101" } });
    expect(within(form).getByLabelText(/where you found it/i)).not.toBeRequired();
    fireEvent.click(within(form).getByRole("button", { name: /add contact/i }));
    await waitFor(() => expect(api.outreachAdd).toHaveBeenCalledWith(expect.objectContaining({ org: "Evergy", phone: "316-555-0101", source_url: "" })));
  });

  it("edits a contact's name, organization, email, phone and source", async () => {
    vi.mocked(api.outreachUpdate).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    await screen.findByRole("checkbox", { name: "Select Ann" });
    fireEvent.click(screen.getAllByRole("button", { name: /^edit$/i })[0]);
    const form = screen.getByRole("form", { name: /edit ann/i });
    expect(within(form).getByLabelText(/^email$/i)).toHaveValue("c1@x.org");
    fireEvent.change(within(form).getByLabelText(/^name$/i), { target: { value: "Ann Lee" } });
    fireEvent.change(within(form).getByLabelText(/organization/i), { target: { value: "Evergy" } });
    fireEvent.change(within(form).getByLabelText(/^email$/i), { target: { value: "ann@evergy.example" } });
    fireEvent.change(within(form).getByLabelText(/phone/i), { target: { value: "316-555-0101" } });
    fireEvent.change(within(form).getByLabelText(/where you found it/i), { target: { value: "" } });
    fireEvent.click(within(form).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(api.outreachUpdate).toHaveBeenCalledWith("c1", expect.objectContaining({
      name: "Ann Lee", org: "Evergy", email: "ann@evergy.example", phone: "316-555-0101", source_url: "",
    })));
  });

  it("approves every selected new contact in one click", async () => {
    vi.mocked(api.outreachList).mockResolvedValueOnce({
      rows: [{ ...row("c7", "Nia"), status: "new" }, { ...row("c8", "Oz"), status: "new" }, row("c9", "Pat")], counts: {}, sentToday: 0,
      settings: { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org" }, templates: [],
    } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select all contacts shown" }));
    fireEvent.click(screen.getByRole("button", { name: /approve selected \(2\)/i }));
    await waitFor(() => expect(api.outreachApprove).toHaveBeenCalledWith(["c7", "c8"]));
    expect((await screen.findAllByText("Approved 2 contacts.")).length).toBeGreaterThan(0);
  });

  it("shows a contact's phone, and no Source link when there is no source page", async () => {
    vi.mocked(api.outreachList).mockResolvedValueOnce({
      rows: [{ ...row("c9", "Cal"), phone: "316-555-0101", source_url: null }], counts: {}, sentToday: 0,
      settings: { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org" }, templates: [],
    } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    expect(await screen.findByText(/316-555-0101/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /source/i })).toBeNull();
  });

  it("carries a search result's phone into the import", async () => {
    vi.mocked(api.outreachImportRows).mockClear();
    vi.mocked(api.outreachSearch).mockResolvedValueOnce({ results: [
      { source: "dealers", org: "Tesla Wichita", org_kind: "dealer", name: "", role: "", email: "w@tesla.example", website: null, phone: "+1 316 555 0199", city: "Wichita", state: "KS", source_url: "https://www.openstreetmap.org/node/2", status: null },
    ], errors: [] } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    const panel = screen.getByRole("region", { name: /find contacts/i });
    fireEvent.change(within(panel).getByLabelText(/^state$/i), { target: { value: "KS" } });
    fireEvent.click(within(panel).getByRole("button", { name: /^search$/i }));
    fireEvent.click(await within(panel).findByRole("checkbox", { name: /select tesla wichita/i }));
    fireEvent.click(within(panel).getByRole("button", { name: /import 1 selected/i }));
    await waitFor(() => expect(api.outreachImportRows).toHaveBeenCalledWith([expect.objectContaining({ phone: "+1 316 555 0199" })]));
  });

  it("says in words why a contact edit was refused", async () => {
    vi.mocked(api.outreachUpdate).mockRejectedValueOnce(new Error("duplicate"));
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    await screen.findByRole("checkbox", { name: "Select Ann" });
    fireEvent.click(screen.getAllByRole("button", { name: /^edit$/i })[0]);
    fireEvent.click(within(screen.getByRole("form", { name: /edit ann/i })).getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText(/another contact already has that email/i)).toBeInTheDocument();
  });

  it("filters by last sent and clicked, and sorts by a column", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.change(await screen.findByLabelText(/filter by last sent/i), { target: { value: "7d" } });
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ sent: "7d" }));
    fireEvent.change(screen.getByLabelText(/filter by clicked/i), { target: { value: "yes" } });
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ sent: "7d", clicked: "yes" }));
    const th = () => screen.getByRole("columnheader", { name: /last sent/i });
    const contact = () => screen.getByRole("columnheader", { name: /^contact$/i });
    expect(th()).not.toHaveAttribute("aria-sort");
    fireEvent.click(within(th()).getByRole("button", { name: /last sent/i }));
    await waitFor(() => expect(th()).toHaveAttribute("aria-sort", "descending"));
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ sort: "last_sent", dir: "desc" }));
    fireEvent.click(within(th()).getByRole("button", { name: /last sent/i }));
    await waitFor(() => expect(th()).toHaveAttribute("aria-sort", "ascending"));
    fireEvent.click(within(contact()).getByRole("button", { name: /contact/i }));
    await waitFor(() => expect(contact()).toHaveAttribute("aria-sort", "ascending"));
    expect(th()).not.toHaveAttribute("aria-sort");
  });

  it("finds and adds everything in one click: searches, looks up missing inboxes, imports", async () => {
    vi.mocked(api.outreachImportRows).mockClear();
    vi.mocked(api.outreachFindInbox).mockClear();
    vi.mocked(api.outreachFindInbox).mockResolvedValueOnce({ emails: ["sales@joesford.example"], checked: ["https://joesford.example/contact"], foundOn: "https://joesford.example/contact" } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    const panel = screen.getByRole("region", { name: /find contacts/i });
    fireEvent.change(within(panel).getByLabelText(/^state$/i), { target: { value: "ks" } });
    fireEvent.click(within(panel).getByRole("button", { name: /find & add all/i }));
    await waitFor(() => expect(api.outreachImportRows).toHaveBeenCalledTimes(1));
    expect(api.outreachSearch).toHaveBeenLastCalledWith(expect.objectContaining({ state: "KS" }));
    expect(api.outreachFindInbox).toHaveBeenCalledWith("https://joesford.example");
    const rows = vi.mocked(api.outreachImportRows).mock.calls[0][0];
    // Known Org is already a contact; the rest go in.
    expect(rows.map((r) => r.email)).toEqual(["drew@kc.org", "sales@joesford.example"]);
    expect(rows[1].source_url).toBe("https://joesford.example/contact");
    // Shown, and announced through the live region.
    expect((await screen.findAllByText(/added 2 new contacts.*approve them before sending/i)).length).toBeGreaterThan(0);
  });

  it("asks for a state before finding and adding", async () => {
    vi.mocked(api.outreachSearch).mockClear();
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    fireEvent.click(within(screen.getByRole("region", { name: /find contacts/i })).getByRole("button", { name: /find & add all/i }));
    expect(await screen.findByText(/enter a 2-letter state first/i)).toBeInTheDocument();
    expect(api.outreachSearch).not.toHaveBeenCalled();
  });

  it("Find & add all only takes an address on the organisation's own domain, and reports what it skipped", async () => {
    vi.mocked(api.outreachImportRows).mockClear();
    vi.mocked(api.outreachSearch).mockResolvedValueOnce({ results: [
      { source: "dealers", org: "Joe's Ford", org_kind: "dealer", name: "", role: "", email: null, website: "https://www.joesford.example", phone: null, city: "Wichita", state: "KS", source_url: "https://www.openstreetmap.org/node/1", status: null },
      { source: "dealers", org: "Ann's Kia", org_kind: "dealer", name: "", role: "", email: null, website: "https://annskia.example", phone: null, city: "Wichita", state: "KS", source_url: "https://www.openstreetmap.org/node/2", status: null },
      { source: "dealers", org: "Bo's VW", org_kind: "dealer", name: "", role: "", email: null, website: "https://bosvw.example", phone: null, city: "Wichita", state: "KS", source_url: "https://www.openstreetmap.org/node/3", status: null },
    ], errors: [] } as never);
    vi.mocked(api.outreachFindInbox)
      .mockResolvedValueOnce({ emails: ["hello@webagency.example", "sales@joesford.example"], checked: [], foundOn: "https://www.joesford.example/contact" } as never)
      .mockResolvedValueOnce({ emails: ["info@webagency.example", "help@other.example"], checked: [], foundOn: "https://annskia.example" } as never)
      .mockRejectedValueOnce(new Error("fetch_failed"));
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /find contacts/i }));
    const panel = screen.getByRole("region", { name: /find contacts/i });
    fireEvent.change(within(panel).getByLabelText(/^state$/i), { target: { value: "KS" } });
    fireEvent.click(within(panel).getByRole("button", { name: /find & add all/i }));
    await waitFor(() => expect(api.outreachImportRows).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.outreachImportRows).mock.calls[0][0].map((r) => r.email)).toEqual(["sales@joesford.example"]);
    const msg = (await screen.findAllByText(/checked 3 websites/i))[0].textContent!;
    expect(msg).toMatch(/1 need a manual look/i);
    expect(msg).toMatch(/1 could not be read/i);
  });

  it("keeps focus on a sort button while the list reloads", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    await screen.findByRole("checkbox", { name: "Select Ann" });
    const btn = within(screen.getByRole("columnheader", { name: /^state$/i })).getByRole("button");
    btn.focus();
    fireEvent.click(btn);
    await waitFor(() => expect(vi.mocked(api.outreachList).mock.calls.at(-1)![0]).toMatchObject({ sort: "state" }));
    await waitFor(() => expect(screen.getByRole("columnheader", { name: /^state$/i })).toHaveAttribute("aria-sort", "ascending"));
    expect(document.activeElement).toBe(btn);
  });

  it("says when only the newest 500 contacts are shown", async () => {
    vi.mocked(api.outreachList).mockResolvedValueOnce({
      rows: [row("c1", "Ann")], counts: {}, sentToday: 0, truncated: true,
      settings: { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org" }, templates: [],
    } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    expect(await screen.findByText(/showing the newest 500/i)).toBeInTheDocument();
  });

  it("starts a new template from a sample design", async () => {
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
    const panel = screen.getByRole("region", { name: /email templates/i });
    // Choosing doesn't replace the form by itself (arrow keys change a select): "Use sample" does.
    fireEvent.change(within(panel).getByLabelText(/start from a sample/i), { target: { value: "sample-highlight-card" } });
    expect(within(panel).queryByLabelText(/template name/i)).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: /use sample/i }));
    expect(within(panel).getByLabelText(/template name/i)).toHaveValue("Design: Highlight card");
    await waitFor(() => expect(within(panel).getByLabelText(/template name/i)).toHaveFocus());
    expect(within(panel).getByLabelText(/format/i)).toHaveValue("html");
    expect((within(panel).getByLabelText(/template body/i) as HTMLTextAreaElement).value).toContain("{listing_line}");
  });

  it("lists every built-in value, and offers to add custom values templates use but nobody set", async () => {
    vi.mocked(api.outreachList).mockResolvedValueOnce({
      rows: [row("c1", "Ann")], counts: {}, sentToday: 0,
      settings: { dailyCap: 30, mailingAddress: "1 Main St", senderName: "ETU", replyTo: "r@x.org", customValues: [{ key: "phone", value: "555-0100" }] },
      templates: [{ id: "ev", name: "Event invite", kind: "first", subject: "Join us at {custom.event_name}", body: "{greeting}\n\nCall {custom.phone} or see {custom.event_url}.", cta: "none", ctaLabel: "", builtIn: false, edited: false }],
    } as never);
    render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /^custom values$/i }));
    const panel = screen.getByRole("region", { name: /custom values/i });
    const builtIn = within(panel).getByRole("table", { name: /built-in values/i });
    for (const p of ["{greeting}", "{first_name}", "{org}", "{state}", "{program_count}", "{programs}", "{listing_line}", "{listing_paragraph}", "{listing_subject}"]) {
      expect(within(builtIn).getByText(p)).toBeInTheDocument();
    }
    const missing = within(panel).getByRole("list", { name: /used in templates but not set/i });
    expect(within(missing).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("{custom.event_name}"), expect.stringContaining("{custom.event_url}"),
    ]);
    fireEvent.click(within(missing).getByRole("button", { name: /add event_name/i }));
    expect(within(panel).getByLabelText("Name 2")).toHaveValue("event_name");
    expect(within(panel).getByLabelText("Value 2")).toHaveFocus();
  });

  describe("template editor tools", () => {
    const openEditor = async () => {
      render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
      fireEvent.click(await screen.findByRole("button", { name: /^templates$/i }));
      const panel = screen.getByRole("region", { name: /email templates/i });
      fireEvent.click(within(panel).getAllByRole("button", { name: /^edit$/i })[0]);
      return panel;
    };
    const srcDoc = () => screen.getByTitle("Template email preview").getAttribute("srcdoc") ?? "";

    it("inserts a placeholder where the caret was, in the field used last", async () => {
      const panel = await openEditor();
      const subject = within(panel).getByLabelText(/template subject/i) as HTMLInputElement;
      fireEvent.change(subject, { target: { value: "Hi  there" } });
      act(() => subject.focus()); subject.setSelectionRange(3, 3);
      const chips = within(panel).getByRole("group", { name: /insert a placeholder/i });
      expect(within(chips).getByRole("button", { name: "{programs}" })).toBeDisabled(); // block placeholders are body-only
      fireEvent.click(within(chips).getByRole("button", { name: "{org}" }));
      expect(subject).toHaveValue("Hi {org} there");
      const body = within(panel).getByLabelText(/template body/i) as HTMLTextAreaElement;
      act(() => body.focus()); body.setSelectionRange(body.value.length, body.value.length);
      fireEvent.click(within(chips).getByRole("button", { name: "{programs}" }));
      expect(body.value.endsWith("\n\n{programs}")).toBe(true);
      fireEvent.click(within(chips).getByRole("button", { name: "{custom.phone}" }));
      expect(body.value).toContain("{custom.phone}");
    });

    it("has preview text that shows in the preview and is saved", async () => {
      vi.mocked(api.updateRow).mockClear();
      const panel = await openEditor();
      fireEvent.change(within(panel).getByLabelText(/preview text/i), { target: { value: "One minute, {org}" } });
      expect(srcDoc()).toContain("One minute, Org");
      fireEvent.click(within(panel).getByRole("button", { name: /save template/i }));
      await waitFor(() => expect(api.updateRow).toHaveBeenCalled());
      expect(JSON.stringify(vi.mocked(api.updateRow).mock.calls.at(-1))).toContain("One minute, {org}");
    });

    it("shows the plain-text version", async () => {
      const panel = await openEditor();
      fireEvent.click(within(panel).getByRole("button", { name: /^plain text$/i }));
      const pre = within(panel).getByRole("region", { name: /plain-text version/i });
      expect(pre.textContent).toMatch(/Unsubscribe: https:/);
    });

    it("previews as example contacts for the awkward cases", async () => {
      const panel = await openEditor();
      fireEvent.click(within(panel).getByRole("button", { name: /^plain text$/i }));
      const as = within(panel).getByLabelText(/^as$/i);
      fireEvent.change(as, { target: { value: "example-no-name" } });
      expect(within(panel).getByLabelText(/plain-text version/i).textContent).toMatch(/Hello Org team,/);
      fireEvent.change(as, { target: { value: "example-no-programs" } });
      expect(within(panel).getByLabelText(/plain-text version/i).textContent).toMatch(/Wyoming/);
    });

    it("lists suggestions that don't block saving", async () => {
      const panel = await openEditor();
      const tips = within(panel).getByRole("region", { name: /suggestions/i });
      expect(tips).toHaveTextContent(/no suggestions/i);
      fireEvent.change(within(panel).getByLabelText(/template subject/i), { target: { value: "Re: {org} listing" } });
      expect(tips).toHaveTextContent(/"Re:"/);
      expect(within(panel).getByRole("button", { name: /save template/i })).toBeEnabled();
      fireEvent.change(within(panel).getByLabelText(/template subject/i), { target: { value: "Hi {org" } });
      expect(tips).toHaveTextContent(/some checks need the preview/i);
      expect(tips).not.toHaveTextContent(/no suggestions/i);
    });
  });

  describe("follow-ups and replies", () => {
    const previewStep2 = async () => {
      render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
      fireEvent.click(await screen.findByRole("checkbox", { name: "Select Ann" }));
      fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "2" } });
      fireEvent.click(screen.getByRole("button", { name: /^preview$/i }));
      return screen.findByRole("region", { name: /batch preview/i });
    };

    it("asks for an inbox check before sending a follow-up", async () => {
      const region = await previewStep2();
      const send = within(region).getByRole("button", { name: /send 1 email/i });
      expect(send).toBeDisabled();
      fireEvent.click(within(region).getByRole("checkbox", { name: /checked the reply inbox/i }));
      expect(send).toBeEnabled();
    });

    it("marks pasted addresses as replied, then asks for a fresh preview", async () => {
      const region = await previewStep2();
      fireEvent.change(within(region).getByLabelText(/addresses that replied/i), { target: { value: "ann@x.org, who@y.org" } });
      fireEvent.click(within(region).getByRole("button", { name: /mark as replied/i }));
      await waitFor(() => expect(api.outreachMarkReplied).toHaveBeenCalledWith("ann@x.org, who@y.org"));
      expect((await screen.findAllByText(/marked 1 as replied/i)).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/who@y\.org/).length).toBeGreaterThan(0);
      expect(screen.queryByRole("region", { name: /batch preview/i })).toBeNull();
    });

    it("needs no inbox check for the first email", async () => {
      render(<QueryClientProvider client={new QueryClient()}><OutreachManager /></QueryClientProvider>);
      fireEvent.click(await screen.findByRole("checkbox", { name: "Select Ann" }));
      fireEvent.click(screen.getByRole("button", { name: /^preview$/i }));
      expect(await screen.findByRole("button", { name: /send 1 email/i })).toBeEnabled();
    });
  });
});
