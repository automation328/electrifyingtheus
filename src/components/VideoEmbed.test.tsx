import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import VideoEmbed from "./VideoEmbed";

// A <track> from another origin (a .vtt uploaded through the CMS to Supabase
// Storage) is only loaded when the <video> is fetched with CORS (WCAG 1.2.2).
describe("VideoEmbed captions", () => {
  const play = (captions: string) => {
    const { container } = render(<VideoEmbed title="Interview" provider="file" src="https://cdn.example.com/v.mp4" captions={captions} />);
    fireEvent.click(screen.getByRole("button", { name: /play video: interview/i }));
    return container.querySelector("video")!;
  };

  it("fetches with CORS when the captions are on another origin", () => {
    expect(play("https://cdn.example.com/v.vtt").getAttribute("crossorigin")).toBe("anonymous");
  });

  it("leaves same-origin captions alone", () => {
    expect(play("/media/captions/v.vtt").hasAttribute("crossorigin")).toBe(false);
  });
});
