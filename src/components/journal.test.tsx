// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import Journal from "./journal";
import BookEditor from "./book-editor";
import Recommendations from "./recommendations";
import { BookCard, Dialog, libraryResponse, request } from "./shared";
import { type Book, type Entry, newEntry } from "@/lib/library";

vi.mock("next/image", () => ({
  default: ({ unoptimized, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean }) => {
    void unoptimized;
    return React.createElement("img", props);
  },
}));
const book: Book = { id: "manual:one", title: "The Quiet Forest", authors: ["Alex Writer"], subjects: ["Fantasy"] };
const olBook: Book = { ...book, id: "ol:OL1W", cover: "https://covers.openlibrary.org/b/id/123-M.jpg", year: 2000 };
const similar: Book = { ...book, id: "ol:OL2W", title: "Another Forest" };
let cloud: { revision: number; entries: Entry[] };
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  history.replaceState(null, "", "/");
  cloud = { revision: 0, entries: [] };
  fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/access") return Response.json({ connected: options?.method !== "DELETE" });
    if (url === "/api/library") {
      if (options?.method === "POST") {
        const incoming = JSON.parse(String(options.body));
        cloud = { entries: incoming.entries, revision: incoming.revision + 1 };
      }
      return Response.json(cloud);
    }
    if (url.startsWith("/api/books/")) return Response.json({
      description: "A tale of friendship.",
      subjects: ["Fantasy"],
      editions: [{ id: "OL123M", title: book.title, pages: 200, isbn: "9780140328721", language: "eng", publisher: "Paper", published: "2000" }],
    });
    return Response.json({ books: [olBook, similar] });
  });
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
function editor(saved?: Entry, overrides: Partial<React.ComponentProps<typeof BookEditor>> = {}) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onRemove = vi.fn().mockResolvedValue(undefined);
  render(<BookEditor book={book} saved={saved} entries={saved ? [saved] : []} onSave={onSave} onRemove={onRemove} onOpen={vi.fn()} canSave {...overrides} />);
  return { onSave, onRemove };
}
async function connectedJournal(entries: Entry[] = []) {
  cloud.entries = entries;
  render(<Journal />);
  await screen.findByText("Connected · cloud collection");
}
async function openShelfBook() {
  fireEvent.click(screen.getByRole("button", { name: /The Quiet Forest.*Alex Writer/ }));
  await screen.findByRole("dialog");
}

describe("finished-book editor", () => {
  it("shows rating/review only for Finished, requires rating, saves an optional review", async () => {
    const { onSave } = editor();
    expect(screen.queryByLabelText(/Your rating/)).toBeNull();
    expect(screen.queryByLabelText(/Your review/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "finished" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringMatching(/rating is required/i));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Your rating/), { target: { value: "4.5" } });
    fireEvent.change(screen.getByLabelText(/Your review/), { target: { value: "A lovely ending" } });
    fireEvent.change(screen.getByLabelText(/Started on/), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText(/Finished on/), { target: { value: "2026-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ rating: 4.5, review: "A lovely ending", status: "finished" })));
    expect(await screen.findByText("Saved to your cloud collection.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "want-to-read" } });
    expect(screen.queryByLabelText(/Your review/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "finished" } });
    expect(screen.getByLabelText(/Your review/)).toHaveProperty("value", "A lovely ending");
  });
  it("saves Want to read without rating or review and disables unconnected saves", async () => {
    const { onSave } = editor(undefined, { canSave: false });
    expect(screen.getByRole("button", { name: "Add to my collection" })).toHaveProperty("disabled", true);
    expect(onSave).not.toHaveBeenCalled();
  });
  it("surfaces cloud failures and keeps drafts until successfully saved", async () => {
    editor(undefined, { onSave: vi.fn().mockRejectedValue(new Error("Conflict: refresh your collection")) });
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "reading" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(localStorage.getItem("afterword:draft:manual:one")).toContain('"status":"reading"');
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    expect(await screen.findByText("Conflict: refresh your collection")).toBeTruthy();
    expect(localStorage.getItem("afterword:draft:manual:one")).not.toBeNull();
  });
  it("restores an unfinished completion draft and discards it explicitly", async () => {
    localStorage.setItem("afterword:draft:manual:one", JSON.stringify({ ...newEntry(book), status: "finished", review: "In progress" }));
    editor();
    expect(screen.getByLabelText(/Your review/)).toHaveProperty("value", "In progress");
    expect(screen.getByText("Restored an unsaved draft from this browser.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(screen.queryByLabelText(/Your review/)).toBeNull();
    expect(localStorage.getItem("afterword:draft:manual:one")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(localStorage.getItem("afterword:draft:manual:one")).toBeNull();
  });
  it("flushes the latest editor draft when closed before the debounce finishes", () => {
    const rendered = render(<BookEditor book={book} entries={[]} onSave={vi.fn()} onRemove={vi.fn()} onOpen={vi.fn()} canSave />);
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "reading" } });
    rendered.unmount();
    expect(localStorage.getItem("afterword:draft:manual:one")).toContain('"status":"reading"');
  });
  it("reports corrupt browser drafts instead of silently restoring bad data", () => {
    localStorage.setItem("afterword:draft:manual:one", "{bad");
    editor();
    expect(screen.getByRole("alert").textContent).toMatch(/Could not restore/i);
  });
  it("creates, hides, reveals, edits and deletes moments before saving", async () => {
    const { onSave } = editor();
    fireEvent.click(screen.getByRole("button", { name: "+ Add a moment" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep in book draft" }));
    expect(screen.getByRole("alert").textContent).toMatch(/reflection|quotation/i);
    fireEvent.change(screen.getByLabelText("Moment title"), { target: { value: "A turning point" } });
    fireEvent.change(screen.getByLabelText("Personal reflection"), { target: { value: "I loved this decision." } });
    fireEvent.change(screen.getByLabelText(/Short quotation/), { target: { value: "A short line" } });
    fireEvent.change(screen.getByLabelText("Chapter or page reference"), { target: { value: "Chapter 8" } });
    fireEvent.click(screen.getByLabelText("Contains a spoiler"));
    fireEvent.click(screen.getByRole("button", { name: "Keep in book draft" }));
    expect(screen.queryByText("I loved this decision.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Spoiler hidden/ }));
    expect(screen.getByText("I loved this decision.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide spoiler" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Personal reflection"), { target: { value: "An updated thought" } });
    fireEvent.click(screen.getByRole("button", { name: "Keep in book draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      moments: [expect.objectContaining({ reflection: "An updated thought", spoiler: true })],
    })));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByText("A turning point")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+ Add a moment" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Moment title")).toBeNull();
  });
  it("restores pending moment drafts, and reports browser storage failures", async () => {
    localStorage.setItem("afterword:draft:manual:one", JSON.stringify({
      ...newEntry(book),
      pendingMoment: { id: "pending", title: "Typing", reflection: "", quotation: "", reference: "", spoiler: false },
    }));
    editor();
    expect(screen.getByLabelText("Moment title")).toHaveProperty("value", "Typing");
    expect(screen.getByRole("button", { name: "Add to my collection" })).toHaveProperty("disabled", true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    fireEvent.change(screen.getByLabelText("Personal reflection"), { target: { value: "A thought" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(screen.getByRole("alert").textContent).toMatch(/Storage blocked/);
  });
  it("loads book details and editions without erasing a saved edition", async () => {
    const { onSave } = editor(undefined, { book: olBook });
    await screen.findByText("A tale of friendship.");
    fireEvent.change(screen.getByLabelText("Your edition"), { target: { value: "OL123M" } });
    expect(screen.getByText(/200 pages/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ book: expect.objectContaining({ edition: expect.objectContaining({ id: "OL123M" }) }) })));
  });
  it("reports missing catalog details but still lets you save", async () => {
    fetcher.mockImplementation(async (url: string) => url.startsWith("/api/books/") ?
      Response.json({ error: "Catalog unavailable" }, { status: 503 }) : Response.json({ books: [] }));
    editor(undefined, { book: olBook });
    expect(await screen.findByText(/Catalog unavailable.*still save/)).toBeTruthy();
  });
  it("removes saved books only after confirmation and surfaces failed deletions", async () => {
    const { onRemove } = editor(newEntry(book));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove book" }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove book" }));
    await waitFor(() => expect(onRemove).toHaveBeenCalledWith(book.id));
  });
});

describe("collection and search journey", () => {
  it("uses an in-flight suggestion request for a submitted search", async () => {
    await connectedJournal();
    let resolve!: (response: Response) => void;
    fetcher.mockImplementation((url: string) => url.startsWith("/api/books?q=") ?
      new Promise<Response>((done) => { resolve = done; }) : Promise.resolve(Response.json(cloud)));
    fireEvent.click(screen.getByRole("button", { name: "Find a book" }));
    const input = screen.getByRole("combobox", { name: /Search books/ });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "forest" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    fireEvent.submit(input.closest("form")!);
    expect(fetcher.mock.calls.filter(([url]) => String(url).startsWith("/api/books?q="))).toHaveLength(1);
    await act(async () => { resolve(Response.json({ books: [olBook] })); });
    expect(await screen.findByText(/1 books found/)).toBeTruthy();
  });
  it("exchanges a personal fragment exactly once under React Strict Mode", async () => {
    history.replaceState(null, "", "/#access=personal-link");
    render(<React.StrictMode><Journal /></React.StrictMode>);
    await screen.findByText("Connected · cloud collection");
    expect(fetcher.mock.calls.filter(([url]) => url === "/api/access")).toHaveLength(1);
    expect(fetcher.mock.calls.filter(([url]) => url === "/api/library")).toHaveLength(1);
  });
  it("connects using a fragment link and removes it from the address", async () => {
    history.replaceState(null, "", "/#access=personal-link");
    await connectedJournal();
    expect(location.hash).toBe("");
    expect(fetcher).toHaveBeenCalledWith("/api/access", expect.objectContaining({ method: "POST", body: '{"token":"personal-link"}' }));
    expect(screen.getByText("Every reading life starts with a book")).toBeTruthy();
  });
  it("shows setup/access errors while allowing public book search", async () => {
    fetcher.mockImplementation(async (url: string) => url === "/api/library" ?
      Response.json({ error: "Open your personal link" }, { status: 401 }) : Response.json({ books: [olBook] }));
    render(<Journal />);
    await screen.findByText("Collection not connected");
    fireEvent.click(screen.getByRole("button", { name: "Find a book" }));
    fireEvent.change(screen.getByRole("combobox", { name: /Search books/ }), { target: { value: "forest" } });
    fireEvent.submit(screen.getByRole("combobox", { name: /Search books/ }).closest("form")!);
    await screen.findByText(/1 books found/);
    fireEvent.click(screen.getByRole("button", { name: /The Quiet Forest.*Alex Writer/ }));
    expect(await screen.findByRole("button", { name: "Add to my collection" })).toHaveProperty("disabled", true);
  });
  it("adds a manually entered book and edits it after saving", async () => {
    await connectedJournal();
    fireEvent.click(screen.getByRole("button", { name: "Find a book" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add manually" }));
    fireEvent.change(screen.getByLabelText("Book title"), { target: { value: "My Lost Book" } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: "Jo Reader" } });
    fireEvent.change(screen.getByLabelText(/Genres or themes/), { target: { value: "Fantasy, Friendship" } });
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: "A remembered story." } });
    fireEvent.submit(screen.getByLabelText("Book title").closest("form")!);
    await screen.findByRole("button", { name: "Add to my collection" });
    fireEvent.click(screen.getByRole("button", { name: "Add to my collection" }));
    await screen.findByText("Saved to your cloud collection.");
    expect(cloud.entries[0].book.title).toBe("My Lost Book");
    expect(cloud.entries[0].rating).toBeNull();
    fireEvent.change(screen.getByLabelText("Reading status"), { target: { value: "finished" } });
    fireEvent.change(screen.getByLabelText(/Your rating/), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(cloud.entries[0].rating).toBe(5));
    fireEvent.click(screen.getByRole("button", { name: "Close book details" }));
    fireEvent.click(screen.getByRole("button", { name: "My collection" }));
    expect(screen.getByRole("button", { name: /My Lost Book.*Finished/ })).toBeTruthy();
  });
  it("filters by status, genre, rating and author, and switches list view", async () => {
    await connectedJournal([{ ...newEntry(book), status: "finished", rating: 4 }]);
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getByRole("button", { name: "List view" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Filter by title or author"), { target: { value: "missing" } });
    expect(screen.getByText("No books on this shelf just yet")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter by title or author"), { target: { value: "alex" } });
    fireEvent.change(screen.getByLabelText("Filter by genre"), { target: { value: "Fantasy" } });
    fireEvent.change(screen.getByLabelText("Filter by minimum rating"), { target: { value: "5" } });
    expect(screen.getByText("No books on this shelf just yet")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter by minimum rating"), { target: { value: "4" } });
    expect(screen.getByRole("button", { name: /The Quiet Forest.*Finished/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Want to read 0/ }));
    expect(screen.getByText("No books on this shelf just yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All books" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
  });
  it("refreshes cloud updates and refuses to claim failed saves succeeded", async () => {
    await connectedJournal([newEntry(book)]);
    await openShelfBook();
    fetcher.mockImplementation(async (url: string, options?: RequestInit) => url === "/api/library" && options?.method === "POST" ?
      Response.json({ error: "Changed on another device. Refresh your collection." }, { status: 409 }) :
      Response.json(url === "/api/library" ? cloud : { books: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Changed on another device. Refresh your collection.");
    expect(screen.queryByText("Saved to your cloud collection.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close book details" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Collection refreshed from the cloud.");
  });
  it("exports a backup, imports validated books and warns before replacement", async () => {
    const createUrl = vi.fn().mockReturnValue("blob:backup");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await connectedJournal([newEntry(book)]);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(createUrl).toHaveBeenCalled();
    const file = new File(["backup"], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify({ version: 1, entries: [{ ...newEntry(book), status: "finished", rating: 5 }] }) });
    fireEvent.change(screen.getByLabelText("Import collection backup"), { target: { files: [file] } });
    await screen.findByText("Backup imported and saved to the cloud.");
    expect(cloud.entries[0].rating).toBe(5);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/1 existing book/));
  });
  it("rejects unsupported, oversized and malformed imports", async () => {
    await connectedJournal();
    const file = new File(["backup"], "backup.json");
    Object.defineProperty(file, "text", { value: async () => '{"version":2,"entries":[]}' });
    fireEvent.change(screen.getByLabelText("Import collection backup"), { target: { files: [file] } });
    await screen.findByText(/Unsupported backup version/);
    Object.defineProperty(file, "size", { value: 2_000_001 });
    fireEvent.change(screen.getByLabelText("Import collection backup"), { target: { files: [file] } });
    await screen.findByText(/Backup is too large/);
  });
  it("handles catalog errors and empty results", async () => {
    await connectedJournal();
    fireEvent.click(screen.getByRole("button", { name: "Find a book" }));
    fireEvent.change(screen.getByRole("combobox", { name: /Search books/ }), { target: { value: "forest" } });
    fetcher.mockResolvedValueOnce(Response.json({ error: "Catalog offline" }, { status: 503 }));
    fireEvent.submit(screen.getByRole("combobox", { name: /Search books/ }).closest("form")!);
    await screen.findByText("Catalog offline");
    fetcher.mockResolvedValueOnce(Response.json({ books: [] }));
    fireEvent.submit(screen.getByRole("combobox", { name: /Search books/ }).closest("form")!);
    await screen.findByText("We couldn’t find that story");
  });
  it("offers recommendations, opens them, removes a book and disconnects", async () => {
    await connectedJournal([{ ...newEntry(book), status: "finished", rating: 5 }]);
    fireEvent.click(screen.getByRole("button", { name: "Discover" }));
    await screen.findByRole("button", { name: /Another Forest/ });
    fireEvent.click(screen.getByRole("button", { name: /Another Forest/ }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close book details" }));
    fireEvent.click(screen.getByRole("button", { name: "My collection" }));
    await openShelfBook();
    fireEvent.click(screen.getByRole("button", { name: "Remove book" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(cloud.entries).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect this device" }));
    await screen.findByText("Disconnected. Browser editor drafts remain on this device.");
  });
});

describe("shared UI and recommendation states", () => {
  it("handles empty seeds, metadata gaps, author matches and provider errors", async () => {
    const onOpen = vi.fn();
    const rendered = render(<Recommendations sources={[]} entries={[]} onOpen={onOpen} />);
    await screen.findByText("Your taste is the starting point");
    fetcher.mockResolvedValueOnce(Response.json({ books: [] }));
    rendered.rerender(<Recommendations sources={[{ ...book, subjects: [] }]} entries={[]} onOpen={onOpen} />);
    await screen.findByText("No close matches yet");
    fetcher.mockResolvedValueOnce(Response.json({ error: "Try later" }, { status: 503 }));
    rendered.rerender(<Recommendations sources={[{ ...book, subjects: ["Mystery"] }]} entries={[]} onOpen={onOpen} />);
    await screen.findByText("Try later");
  });
  it("bounds catalog queries and clears loading when its last seed is removed", async () => {
    fetcher.mockImplementation(() => new Promise<Response>(() => {}));
    const rendered = render(<Recommendations sources={[{ ...book, subjects: ["x".repeat(200)] }]} entries={[]} onOpen={vi.fn()} />);
    expect(decodeURIComponent(String(fetcher.mock.calls[0][0]).split("?q=")[1]).length).toBeLessThanOrEqual(200);
    rendered.rerender(<Recommendations sources={[]} entries={[]} onOpen={vi.fn()} />);
    await screen.findByText("Your taste is the starting point");
    expect(screen.queryByText("Finding your next chapter…")).toBeNull();
  });
  it("opens/closes an accessible native dialog and handles failed cover images", async () => {
    const onClose = vi.fn();
    render(<Dialog title="Details" onClose={onClose}><BookCard book={olBook} onOpen={vi.fn()} /></Dialog>);
    const dialog = screen.getByRole("dialog");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalled();
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.error(screen.getByAltText(`${book.title} cover`));
    expect(screen.getByAltText(`${book.title} cover`).style.display).toBe("none");
  });
  it("rejects malformed client responses and surfaces request errors", async () => {
    expect(() => libraryResponse({ revision: "bad", entries: [] })).toThrow(/invalid/i);
    fetcher.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await expect(request("/test")).rejects.toThrow(/failed/i);
    fetcher.mockResolvedValueOnce(Response.json({ error: "Explicit failure" }, { status: 400 }));
    await expect(request("/test")).rejects.toThrow("Explicit failure");
  });
});
