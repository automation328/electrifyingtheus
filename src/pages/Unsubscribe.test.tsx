import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/components/Navbar", () => ({ default: () => null }));
vi.mock("@/components/Footer", () => ({ default: () => null }));
import Unsubscribe from "./Unsubscribe";

const TOKEN = "ab".repeat(18);
const at = (q: string) => render(<MemoryRouter initialEntries={[`/unsubscribe${q}`]}><Unsubscribe /></MemoryRouter>);

describe("Unsubscribe page", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
  });

  it("does nothing until the button is clicked (link scanners open URLs)", () => {
    at(`?t=${TOKEN}`);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /unsubscribe/i })).toBeTruthy();
  });

  it("posts the token and confirms", async () => {
    at(`?t=${TOKEN}`);
    fireEvent.click(screen.getByRole("button", { name: /unsubscribe/i }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/lead");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ formType: "outreach-unsubscribe", token: TOKEN });
    expect(await screen.findByText(/you're unsubscribed/i)).toBeTruthy();
  });

  it("explains a broken link without calling the server", () => {
    at("?t=bad");
    expect(screen.getByText(/link isn't complete/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /unsubscribe/i })).toBeNull();
  });
});
