import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import UserMenu from "./UserMenu";

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: { username: "规划师" }, logout: vi.fn() }),
}));
vi.mock("./SettingsModal", () => ({ default: () => null }));

function mountMenu() {
  render(<MemoryRouter><UserMenu /><button type="button">下一项</button></MemoryRouter>);
  return screen.getByRole("button", { name: /规划师/ });
}

describe("workspace account menu keyboard navigation", () => {
  it("focuses the first action on opening and restores the trigger on Escape", () => {
    const trigger = mountMenu();
    fireEvent.click(trigger, { detail: 1 });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "设置" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("opens with ArrowDown and wraps navigation between the account actions", () => {
    const trigger = mountMenu();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const settings = screen.getByRole("menuitem", { name: "设置" });
    const logout = screen.getByRole("menuitem", { name: "退出登录" });
    expect(document.activeElement).toBe(settings);
    fireEvent.keyDown(settings, { key: "ArrowUp" });
    expect(document.activeElement).toBe(logout);
    fireEvent.keyDown(logout, { key: "ArrowDown" });
    expect(document.activeElement).toBe(settings);
  });

  it("dismisses when keyboard focus leaves the menu and preserves the new focus", () => {
    const trigger = mountMenu();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const next = screen.getByRole("button", { name: "下一项" });
    act(() => next.focus());
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(next);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});
