import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AnalyticsView from "./AnalyticsView";
import type { AnalyticsData } from "@/lib/admin-api";

// The chart (recharts) measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

// axe on the live CMS (scrollable-region-focusable, WCAG 2.1.1): the Page views
// list scrolls, so keyboard users must be able to focus it to scroll it.
const data: AnalyticsData = {
  range: "7d",
  totals: { pageviews: 10, clicks: 0, sessions: 1, visitors: 1, knownVisitors: 0, leads: 0, knownViews: 0, anonViews: 10 },
  series: [], visitors: [], topReferrers: [], topCountries: [], topCities: [], topClicks: [], recentKnown: [],
  pages: Array.from({ length: 30 }, (_, i) => ({ key: `/p${i}`, count: 30 - i, visitors: 1 })),
};

describe("AnalyticsView keyboard access", () => {
  it("makes the scrolling Page views list focusable and named", () => {
    render(<AnalyticsView data={data} loading={false} error="" range="7d" onRange={vi.fn()} onRefresh={vi.fn()} fetchJourney={vi.fn(async () => null)} />);
    expect(screen.getByRole("list", { name: "Page views" })).toHaveAttribute("tabindex", "0");
  });
});
