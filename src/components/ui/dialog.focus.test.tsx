import { describe, it, expect } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

// WCAG 2.4.3: a dialog opened from a plain button (controlled, no DialogTrigger)
// must hand focus back to that button when it closes. Radix only returns focus
// to a DialogTrigger, so the video lightbox dropped focus on <body>.
function Controlled() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open video</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent><DialogTitle>Video</DialogTitle><button>Inside</button></DialogContent>
      </Dialog>
    </>
  );
}

describe("DialogContent focus return", () => {
  it("returns focus to the element that opened a controlled dialog", async () => {
    render(<Controlled />);
    const opener = screen.getByRole("button", { name: "Open video" });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByRole("dialog");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});
