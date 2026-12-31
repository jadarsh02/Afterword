// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import SearchInput from "./search-input";
import { type Book } from "@/lib/library";

const books: Book[] = [
  { id: "ol:OL1W", title: "Forest Story", authors: ["Alex Reader"], subjects: [], cover: "https://covers.openlibrary.org/b/id/1-M.jpg" },
  { id: "ol:OL2W", title: "Forest Night", authors: ["Jo Writer"], subjects: [] },
];
let fetcher: ReturnType<typeof vi.fn>;

function SearchHarness({ onSelect = vi.fn(), onSearch = vi.fn() }: {
  onSelect?: (book: Book) => void; onSearch?: (event: React.FormEvent, cached: Book[] | null) => void;
}) {
  const [query, setQuery] = useState("");
  return <SearchInput query={query} onQueryChange={setQuery} onSelect={onSelect} onSearch={onSearch} searching={false} />;
}

beforeEach(() => {
  vi.useFakeTimers();
  fetcher = vi.fn().mockResolvedValue(Response.json({ books }));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe("book search suggestions", () => {
  it("debounces requests, shows covers and authors, and opens a keyboard-selected book", async () => {
    const onSelect = vi.fn();
    render(<SearchHarness onSelect={onSelect} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "F" } });
    await advance(400);
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Fo" } });
    await advance(200);
    fireEvent.change(input, { target: { value: "Forest" } });
    await advance(349);
    expect(fetcher).not.toHaveBeenCalled();
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText("Forest Story cover")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Forest Story.*Alex Reader/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Forest Night.*Jo Writer/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(books[1]);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("ignores outdated responses and reuses results on refocus", async () => {
    let resolveOld!: (response: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveOld = resolve; }));
    render(<SearchHarness />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Forest" } });
    await advance(350);
    fireEvent.change(input, { target: { value: "Night" } });
    await advance(350);
    await act(async () => { resolveOld(Response.json({ books: [books[0]] })); });
    expect(screen.getByRole("option", { name: /Forest Night/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.focus(input);
    await advance(400);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("shows loading, empty and error states and allows retry", async () => {
    let resolve!: (response: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
    render(<SearchHarness />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Missing" } });
    await advance(350);
    expect(screen.getByText("Finding suggestions…")).toBeTruthy();
    await act(async () => { resolve(Response.json({ books: [] })); });
    expect(screen.getByText(/No suggestions found/)).toBeTruthy();
    fetcher.mockResolvedValueOnce(Response.json({ error: "Catalog offline" }, { status: 503 }));
    fireEvent.change(input, { target: { value: "Another" } });
    await advance(350);
    expect(screen.getByText(/Catalog offline/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry suggestions" }));
    await advance(350);
    expect(screen.getByRole("option", { name: /Forest Story/ })).toBeTruthy();
    fireEvent.error(screen.getByAltText("Forest Story cover"));
    expect(screen.getByAltText("Forest Story cover").style.display).toBe("none");
  });

  it("preserves normal form submission and cancels pending suggestions", async () => {
    const onSearch = vi.fn((event: React.FormEvent, cached: Book[] | null) => { event.preventDefault(); void cached; });
    render(<SearchHarness onSearch={onSearch} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Forest" } });
    fireEvent.submit(input.closest("form")!);
    await advance(400);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses cached suggestions for regular search and opens the clicked book", async () => {
    const onSearch = vi.fn((event: React.FormEvent, cached: Book[] | null) => { event.preventDefault(); void cached; });
    const onSelect = vi.fn();
    render(<SearchHarness onSearch={onSearch} onSelect={onSelect} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Forest" } });
    await advance(350);
    fireEvent.submit(input.closest("form")!);
    expect(onSearch.mock.calls[0][1]).toEqual(books);
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole("option", { name: /Forest Story/ }));
    expect(onSelect).toHaveBeenCalledWith(books[0]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("reopens cached suggestions with the keyboard and dismisses outside clicks", async () => {
    const onSelect = vi.fn();
    render(<SearchHarness onSelect={onSelect} />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Forest" } });
    await advance(350);
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBeTruthy();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(books[1]);
    fireEvent.focus(input);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("reopens uncached suggestions with the keyboard and dismisses when focus leaves", async () => {
    render(<SearchHarness />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Forest" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await advance(350);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.blur(input, { relatedTarget: screen.getByRole("button", { name: "Search books" }) });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
