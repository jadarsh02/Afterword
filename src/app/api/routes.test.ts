import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSession, respond, HttpError } from "@/lib/server";
import { InputError } from "@/lib/library";
import { GET as getLibrary, POST as postLibrary } from "./library/route";
import { POST as connect, DELETE as disconnect } from "./access/route";
import { GET as search } from "./books/route";
import { GET as details } from "./books/[id]/route";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => jar.token ? { value: jar.token } : undefined }) }));
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));
beforeEach(() => {
  vi.stubEnv("AFTERWORD_ACCESS_SECRET", "a".repeat(64));
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-key");
  jar.token = undefined;
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function mutation(path: string, body: unknown, origin = "https://afterword.test") {
  return new NextRequest(`https://afterword.test/api/${path}`, {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
describe("HTTP access boundaries", () => {
  it("sets a private cookie only after a valid same-origin personal link", async () => {
    const response = await connect(mutation("access", { token: "a".repeat(64) }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=strict/i);
    expect(await response.json()).toEqual({ connected: true });
    expect((await connect(mutation("access", { token: "wrong" }))).status).toBe(401);
    expect((await connect(mutation("access", { token: "a".repeat(64) }, "https://evil.test"))).status).toBe(403);
  });
  it("disconnects only through a same-origin request", async () => {
    const response = await disconnect(mutation("access", {}));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Expires=");
    expect((await disconnect(mutation("access", {}, "https://evil.test"))).status).toBe(403);
  });
  it("protects both reads and writes, validates payloads, and returns conflict errors", async () => {
    expect((await getLibrary()).status).toBe(401);
    expect((await postLibrary(mutation("library", { entries: [], revision: 0 }))).status).toBe(401);
    jar.token = createSession();
    const fetcher = vi.fn().mockResolvedValue(new Response('[{"revision":0,"entries":[]}]'));
    vi.stubGlobal("fetch", fetcher);
    expect((await getLibrary()).status).toBe(200);
    expect((await postLibrary(mutation("library", { entries: [] }))).status).toBe(400);
    expect((await postLibrary(mutation("library", { entries: [], revision: 0 }, "https://evil.test"))).status).toBe(403);
    fetcher.mockResolvedValue(new Response('[{"revision":1,"entries":[]}]'));
    expect((await postLibrary(mutation("library", { entries: [], revision: 0 }))).status).toBe(200);
    fetcher.mockResolvedValue(new Response("[]"));
    expect((await postLibrary(mutation("library", { entries: [], revision: 0 }))).status).toBe(409);
  });
  it("exposes public catalog search/details, not private collection data", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{"docs":[]}'));
    vi.stubGlobal("fetch", fetcher);
    expect((await search(new Request("https://afterword.test/api/books?q=fox"))).status).toBe(200);
    expect((await search(new Request("https://afterword.test/api/books"))).status).toBe(400);
    fetcher.mockImplementation((url: string) => Promise.resolve(new Response(url.includes("editions") ? '{"entries":[]}' : "{}")));
    expect((await details(new Request("https://afterword.test"), { params: Promise.resolve({ id: "OL1W" }) })).status).toBe(200);
  });
  it("returns explicit errors and safely logs unexpected failures", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await respond(async () => { throw new HttpError(503, "Unavailable"); })).status).toBe(503);
    expect((await respond(async () => { throw new InputError("Invalid"); })).status).toBe(400);
    const response = await respond(async () => { throw new Error("sensitive details"); });
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("sensitive");
    expect(logger).toHaveBeenCalledWith("[afterword] Unexpected server failure.", "Error");
  });
});
