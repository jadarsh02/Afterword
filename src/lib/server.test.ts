import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, validateSession, verifyAccess, checkOrigin, readJson, HttpError } from "./server";
import { loadLibrary, saveLibrary } from "./storage";
import { searchBooks, getBookDetails } from "./catalog";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
beforeEach(() => {
  vi.stubEnv("AFTERWORD_ACCESS_SECRET", "a".repeat(64));
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-server-key");
  vi.stubEnv("OPEN_LIBRARY_CONTACT_EMAIL", "test@example.org");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("personal-link access", () => {
  it("checks exact secrets and rejects missing or invalid configuration", () => {
    expect(verifyAccess("a".repeat(64))).toBe(true);
    expect(verifyAccess("b".repeat(64))).toBe(false);
    expect(verifyAccess("short")).toBe(false);
    expect(verifyAccess(null)).toBe(false);
    vi.stubEnv("AFTERWORD_ACCESS_SECRET", "short");
    expect(() => verifyAccess("short")).toThrow(/configured/i);
  });
  it("accepts valid sessions, rejects tampering, expiry, future times and rotated secrets", () => {
    const now = 1700000000000;
    const token = createSession(now);
    expect(validateSession(token, now + 1000)).toBe(true);
    expect(validateSession(token + "x", now)).toBe(false);
    expect(validateSession(undefined, now)).toBe(false);
    expect(validateSession("invalid", now)).toBe(false);
    expect(validateSession(token, now + 8 * 86400000)).toBe(false);
    expect(validateSession(token, now - 1000)).toBe(false);
    vi.stubEnv("AFTERWORD_ACCESS_SECRET", "b".repeat(64));
    expect(validateSession(token, now)).toBe(false);
  });
  it("requires same-origin mutation requests", () => {
    expect(() => checkOrigin(new Request("https://afterword.test/api/library", {
      headers: { origin: "https://afterword.test" },
    }))).not.toThrow();
    expect(() => checkOrigin(new Request("https://afterword.test/api/library", {
      headers: { origin: "https://evil.test" },
    }))).toThrow(/origin/i);
    expect(() => checkOrigin(new Request("https://afterword.test/api/library"))).toThrow();
  });
  it("limits request bodies and rejects invalid JSON", async () => {
    expect(await readJson(new Request("https://test.test", { method: "POST", body: '{"ok":true}' }))).toEqual({ ok: true });
    await expect(readJson(new Request("https://test.test", { method: "POST", body: "broken" }))).rejects.toThrow(/JSON/i);
    await expect(readJson(new Request("https://test.test", { method: "POST", body: "x".repeat(100), }), 10)).rejects.toThrow(/large/i);
    await expect(readJson(new Request("https://test.test", { method: "POST", headers: { "content-length": "100" }, body: "{}" }), 10)).rejects.toThrow(/large/i);
  });
});

describe("cloud collection", () => {
  it("loads validated cloud data without caching or exposing credentials", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ revision: 0, entries: [] }])));
    vi.stubGlobal("fetch", fetcher);
    expect(await loadLibrary()).toEqual({ revision: 0, entries: [] });
    expect(fetcher.mock.calls[0][1].cache).toBe("no-store");
    expect(fetcher.mock.calls[0][1].headers.apikey).toBe("test-server-key");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });
  it("uses compare-and-swap revisions and reports conflicting updates", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ revision: 2, entries: [] }])));
    vi.stubGlobal("fetch", fetcher);
    expect(await saveLibrary([], 1)).toEqual({ revision: 2, entries: [] });
    expect(fetcher.mock.calls[0][0]).toContain("revision=eq.1");
    fetcher.mockResolvedValue(new Response("[]"));
    await expect(saveLibrary([], 1)).rejects.toMatchObject({ status: 409 });
  });
  it("surfaces unavailable, malformed, missing, and unconfigured storage", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadLibrary()).rejects.toThrow(/unavailable/i);
    fetcher.mockResolvedValue(new Response("[]"));
    await expect(loadLibrary()).rejects.toThrow(/schema/i);
    fetcher.mockResolvedValue(new Response(JSON.stringify([{ revision: "bad", entries: [] }])));
    await expect(loadLibrary()).rejects.toThrow(/invalid/i);
    fetcher.mockResolvedValue(new Response("not-json"));
    await expect(loadLibrary()).rejects.toBeInstanceOf(HttpError);
    fetcher.mockRejectedValue(new Error("network"));
    await expect(loadLibrary()).rejects.toThrow(/unavailable/i);
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    await expect(loadLibrary()).rejects.toThrow(/configured/i);
  });
  it("rejects invalid revisions before making requests", async () => {
    await expect(saveLibrary([], -1)).rejects.toThrow(/revision/i);
    await expect(saveLibrary([], 1.2)).rejects.toThrow(/revision/i);
    vi.stubEnv("SUPABASE_URL", "http://unsafe.test");
    await expect(loadLibrary()).rejects.toThrow(/configured/i);
  });
});

describe("book catalog", () => {
  it("normalizes search results and deduplicates works", async () => {
    const doc = { key: "/works/OL45804W", title: "Fantastic Mr Fox", author_name: ["Roald Dahl"], subject: ["Children"], cover_i: 123, first_publish_year: 1970 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ docs: [doc, doc, { key: "invalid" }] }))));
    expect(await searchBooks("fox")).toEqual([{
      id: "ol:OL45804W", title: "Fantastic Mr Fox", authors: ["Roald Dahl"], subjects: ["Children"],
      cover: "https://covers.openlibrary.org/b/id/123-M.jpg", year: 1970,
    }]);
  });
  it("rejects short searches and external failures instead of inventing results", async () => {
    await expect(searchBooks(" ")).rejects.toThrow(/search/i);
    await expect(searchBooks("x".repeat(201))).rejects.toThrow();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 429 })));
    await expect(searchBooks("fox")).rejects.toThrow(/unavailable/i);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
    await expect(searchBooks("fox")).rejects.toThrow(/invalid/i);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(searchBooks("fox")).rejects.toThrow(/unavailable/i);
  });
  it("loads descriptions and edition-specific metadata", async () => {
    const fetcher = vi.fn().mockImplementation((url: string) => Promise.resolve(
      new Response(JSON.stringify(url.includes("editions") ? {
        entries: [{ key: "/books/OL123M", title: "Fox", publishers: ["Puffin"], publish_date: "2001", number_of_pages: 96, isbn_13: ["9780140328721"], languages: [{ key: "/languages/eng" }] }],
      } : { description: { value: "A clever fox." }, subjects: ["Animals"] })),
    ));
    vi.stubGlobal("fetch", fetcher);
    expect(await getBookDetails("OL45804W")).toEqual({
      description: "A clever fox.",
      subjects: ["Animals"],
      editions: [{ id: "OL123M", title: "Fox", publisher: "Puffin", published: "2001", pages: 96, isbn: "9780140328721", language: "eng" }],
    });
    await expect(getBookDetails("../../etc")).rejects.toThrow();
  });
});
