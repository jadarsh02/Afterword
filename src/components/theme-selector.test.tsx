// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ThemeSelector from "./theme-selector";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-theme");
});

describe("theme preference", () => {
  it("defaults to system, saves explicit choices, and returns to system", () => {
    render(<ThemeSelector />);
    const selector = screen.getByLabelText("Color theme");
    expect(selector).toHaveProperty("value", "system");
    fireEvent.change(selector, { target: { value: "dark" } });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("afterword:theme")).toBe("dark");
    fireEvent.change(selector, { target: { value: "light" } });
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.change(selector, { target: { value: "system" } });
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem("afterword:theme")).toBe("system");
  });

  it("restores a saved theme and reports storage failures", async () => {
    localStorage.setItem("afterword:theme", "dark");
    render(<ThemeSelector />);
    await waitFor(() => expect(screen.getByLabelText("Color theme")).toHaveProperty("value", "dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    fireEvent.change(screen.getByLabelText("Color theme"), { target: { value: "light" } });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("status").textContent).toMatch(/could not save/i);
  });

  it("reports blocked storage without preventing a theme change", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<ThemeSelector />);
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Could not load your saved theme preference.");
    fireEvent.change(screen.getByLabelText("Color theme"), { target: { value: "dark" } });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ignores an invalid saved theme", async () => {
    localStorage.setItem("afterword:theme", "invalid");
    const read = vi.spyOn(Storage.prototype, "getItem");
    render(<ThemeSelector />);
    await waitFor(() => expect(read).toHaveBeenCalledWith("afterword:theme"));
    expect(screen.getByLabelText("Color theme")).toHaveProperty("value", "system");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it.each(["light", "system"] as const)("restores a saved %s preference", async (saved) => {
    localStorage.setItem("afterword:theme", saved);
    const read = vi.spyOn(Storage.prototype, "getItem");
    render(<ThemeSelector />);
    await waitFor(() => expect(read).toHaveBeenCalledWith("afterword:theme"));
    expect(screen.getByLabelText("Color theme")).toHaveProperty("value", saved);
    expect(document.documentElement.getAttribute("data-theme")).toBe(saved === "system" ? null : saved);
  });

  it("reports storage failures even when a browser throws a non-Error value", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw "blocked"; });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw "blocked"; });
    render(<ThemeSelector />);
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Could not load your saved theme preference.");
    fireEvent.change(screen.getByLabelText("Color theme"), { target: { value: "dark" } });
    expect(screen.getByRole("status").textContent).toMatch(/could not save/i);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
