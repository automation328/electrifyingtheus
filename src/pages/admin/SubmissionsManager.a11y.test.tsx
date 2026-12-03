import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/admin-api", () => ({
  listSubmissions: vi.fn(async () => ({ rows: [], total: 0, counts: { contact: 3, "listing-correction": 1 } })),
  getSubmission: vi.fn(),
}));

import SubmissionsManager from "./SubmissionsManager";

// Live CMS audit: the selected filter was shown by colour only, and its count
// (opacity-70 on primary) failed contrast (1.4.3, 4.1.2).
describe("SubmissionsManager filters", () => {
  it("exposes which filter is selected and keeps counts at full contrast", async () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><SubmissionsManager /></QueryClientProvider></MemoryRouter>);
    const all = await screen.findByRole("button", { name: /^all/i });
    expect(all).toHaveAttribute("aria-pressed", "true");
    for (const b of screen.getAllByRole("button").filter((x) => x.hasAttribute("aria-pressed"))) {
      expect(b.querySelector(".opacity-70")).toBeNull();
    }
    expect(screen.getAllByRole("button").filter((x) => x.getAttribute("aria-pressed") === "false").length).toBeGreaterThan(0);
  });
});
