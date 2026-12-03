import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/submitLead", () => ({ submitLead: vi.fn() }));

import Footer from "./Footer";

// Screen-reader pass on the live site: the footer's section headings were h4
// (and the newsletter h3) straight after a page's h2, so 80 pages skipped a
// level. They are the footer's own top-level sections: h2.
describe("Footer headings", () => {
  it("uses h2 for every footer section", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Footer /></MemoryRouter></QueryClientProvider>);
    const levels = screen.getAllByRole("heading").map((h) => h.tagName);
    expect(levels.length).toBeGreaterThan(1);
    expect(new Set(levels)).toEqual(new Set(["H2"]));
  });
});
