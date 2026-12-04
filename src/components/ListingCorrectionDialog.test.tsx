import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/submitLead", () => ({ submitLead: vi.fn(async () => true) }));
import { submitLead } from "@/lib/submitLead";
import ListingCorrectionDialog from "./ListingCorrectionDialog";

const ID = "11111111-2222-3333-4444-555555555555";
const open = () => render(<ListingCorrectionDialog state="OH" contactId={ID} open onOpenChange={() => {}} />);

describe("ListingCorrectionDialog", () => {
  beforeEach(() => vi.mocked(submitLead).mockClear());

  it("labels every field", () => {
    open();
    for (const name of [/program name/i, /what should change/i, /your email/i, /your name/i, /organization/i]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    expect(screen.getByRole("radio", { name: /something is wrong/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /add our program/i })).toBeTruthy();
  });

  it("announces missing required fields and does not submit", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
    expect(submitLead).not.toHaveBeenCalled();
  });

  it("submits a listing-correction tied to the outreach contact", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: /add our program/i }));
    fireEvent.change(screen.getByLabelText(/program name/i), { target: { value: "AEP EV Rebate" } });
    fireEvent.change(screen.getByLabelText(/what should change/i), { target: { value: "$500 for home chargers" } });
    fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "jane@aep.example" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(submitLead).toHaveBeenCalledTimes(1));
    expect(submitLead).toHaveBeenCalledWith("listing-correction", expect.objectContaining({
      kind: "add", state: "OH", program: "AEP EV Rebate", details: "$500 for home chargers",
      email: "jane@aep.example", outreachContact: ID,
    }));
    expect(await screen.findByText(/thanks/i)).toBeTruthy();
  });
});

describe("opened from an 'Add your program' link", () => {
  it("starts in add mode", () => {
    render(<ListingCorrectionDialog state="OH" contactId={ID} open initialKind="add" onOpenChange={() => {}} />);
    expect(screen.getByRole("radio", { name: /add/i })).toBeChecked();
  });
});
