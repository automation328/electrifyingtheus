import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NotFound from "./NotFound";

// WCAG 2.4.2: the 404 page used to keep the site's generic title.
describe("NotFound", () => {
  it("names the page in the browser title", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/nope"]}><NotFound /></MemoryRouter></QueryClientProvider>);
    expect(document.title).toMatch(/^Page not found/);
  });
});
