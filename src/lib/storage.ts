import { type Entry, type Library, parseEntries, record } from "./library";
import { HttpError } from "./server";

async function database(method: "GET" | "PATCH", revision?: number, entries?: Entry[]): Promise<Library[]> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key) {
    throw new HttpError(503, "Cloud storage is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY, then run the database schema.");
  }
  let response: Response;
  try {
    response = await fetch(`${url}/rest/v1/afterword_library?id=eq.personal&select=revision,entries${method === "PATCH" ? `&revision=eq.${revision}` : ""}`, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: method === "PATCH" ? JSON.stringify({ entries, revision: (revision ?? 0) + 1 }) : undefined,
    });
  } catch (error) {
    console.error("[afterword:storage] Cloud request failed.", error instanceof Error ? error.name : "Unknown error");
    throw new HttpError(503, "Cloud storage is unavailable. Your changes have not been saved.");
  }
  if (!response.ok) {
    console.error("[afterword:storage] Cloud request rejected.", response.status);
    throw new HttpError(503, "Cloud storage is unavailable. Check your project, credentials, and database schema. Your changes have not been saved.");
  }
  let data: unknown;
  try { data = await response.json(); } catch (error) {
    if (error instanceof SyntaxError) throw new HttpError(502, "Cloud storage returned invalid data.");
    throw error;
  }
  if (!Array.isArray(data)) throw new HttpError(502, "Cloud storage returned invalid data.");
  return data.map((item) => {
    const row = record(item);
    if (typeof row.revision !== "number" || !Number.isSafeInteger(row.revision) || row.revision < 0) {
      throw new HttpError(502, "Cloud storage returned an invalid revision.");
    }
    return { revision: row.revision, entries: parseEntries(row.entries) };
  });
}
export async function loadLibrary(): Promise<Library> {
  const rows = await database("GET");
  if (!rows[0]) throw new HttpError(503, "Collection not initialized. Run the Supabase database schema.");
  return rows[0];
}
export async function saveLibrary(entries: Entry[], revision: number): Promise<Library> {
  if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
    throw new HttpError(400, "Invalid collection revision.");
  }
  const rows = await database("PATCH", revision, parseEntries(entries));
  if (!rows[0]) throw new HttpError(409, "Your collection changed on another device. Refresh the collection, then apply your changes again. Your editor draft is kept on this browser.");
  return rows[0];
}
