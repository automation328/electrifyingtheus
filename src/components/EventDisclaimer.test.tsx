import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import EventDisclaimer from "./EventDisclaimer";

// Live heading-outline check: the notice sits right under the event's h1, and
// the accordion's default h3 skipped a level on every event page.
describe("EventDisclaimer", () => {
  it("is a level-2 heading", () => {
    render(<EventDisclaimer />);
    expect(screen.getByRole("heading", { name: /third-party event notice/i }).tagName).toBe("H2");
  });
});
