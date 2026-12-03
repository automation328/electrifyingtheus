import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/components/Navbar", () => ({ default: () => <nav /> }));
vi.mock("@/components/Footer", () => ({ default: () => <footer /> }));

import Calculator from "./Calculator";

// Live heading-outline check: the vehicle cards were h3 straight after the h1.
describe("Calculator headings", () => {
  it("never skips a level after the h1", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Calculator /></MemoryRouter></QueryClientProvider>);
    const levels = screen.getAllByRole("heading").map((h) => Number(h.tagName.slice(1)));
    levels.forEach((l, i) => { if (i) expect(l, `heading ${i}`).toBeLessThanOrEqual(levels[i - 1] + 1); });
  });
});
