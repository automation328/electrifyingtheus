import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/admin-api", () => ({
  listEditors: vi.fn(async () => []),
  addEditor: vi.fn(), setEditorRole: vi.fn(), removeEditor: vi.fn(), inviteEditor: vi.fn(), setEditorPassword: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useEditorAuth: () => ({ status: "editor", editor: { email: "me@x.org", role: "admin" } }) }));

import UsersManager from "./UsersManager";

describe("UsersManager", () => {
  it("keeps the empty-state message out of the list (axe: list)", async () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><UsersManager /></QueryClientProvider></MemoryRouter>);
    const empty = await screen.findByText("No users yet.");
    expect(empty.closest("ul")).toBeNull();
  });
});
