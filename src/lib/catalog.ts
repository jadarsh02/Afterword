import { setTimeout as delay } from "node:timers/promises";
import { type Book, type Edition, InputError, record } from "./library";
import { HttpError } from "./server";

let queue: Promise<void> = Promise.resolve();
let lastRequest = 0;
async function catalog(path: string): Promise<Record<string, unknown>> {
  const previous = queue;
  let release!: () => void;
  queue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const contact = process.env.OPEN_LIBRARY_CONTACT_EMAIL;
    const interval = contact ? 400 : 1100;
    await delay(Math.max(0, interval - (Date.now() - lastRequest)));
    lastRequest = Date.now();
    let response: Response;
    try {
      response = await fetch(`https://openlibrary.org${path}`, {
        headers: { "User-Agent": contact ? `Afterword (contact: ${contact})` : "Afterword" },
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      console.error("[afterword:catalog] Catalog request failed.", error instanceof Error ? error.name : "Unknown error");
      throw new HttpError(503, "The book catalog is unavailable. Please retry or add the book manually.");
    }
    if (!response.ok) {
      console.error("[afterword:catalog] Catalog request rejected.", response.status);
      throw new HttpError(503, "The book catalog is unavailable. Please retry or add the book manually.");
    }
    let data: unknown;
    try { data = await response.json(); } catch (error) {
      if (error instanceof SyntaxError) throw new HttpError(502, "The book catalog returned invalid data.");
      throw error;
    }
    return record(data);
  } finally {
    release();
  }
}
function list(value: unknown, max = 100): string[] {
  return Array.isArray(value) ? value.filter((item): item is string =>
    typeof item === "string" && item.length > 0 && item.length <= 200).slice(0, max) : [];
}
export async function searchBooks(query: string): Promise<Book[]> {
  if (query.trim().length < 2 || query.length > 200) throw new InputError("Enter a search of 2–200 characters.");
  const params = new URLSearchParams({
    q: query.trim(), limit: "24",
    fields: "key,title,author_name,first_publish_year,cover_i,subject",
  });
  const data = await catalog(`/search.json?${params}`);
  if (!Array.isArray(data.docs)) throw new HttpError(502, "The book catalog returned invalid search results.");
  const seen = new Set<string>();
  return data.docs.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const doc = record(item);
    if (typeof doc.key !== "string" || !/^\/works\/OL\d+W$/.test(doc.key) ||
        typeof doc.title !== "string" || !doc.title.trim() || doc.title.length > 500 || seen.has(doc.key)) return [];
    seen.add(doc.key);
    return [{
      id: `ol:${doc.key.split("/").pop()}`,
      title: doc.title,
      authors: list(doc.author_name, 20),
      subjects: list(doc.subject),
      ...(typeof doc.cover_i === "number" && Number.isSafeInteger(doc.cover_i) && doc.cover_i > 0 ?
        { cover: `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` } : {}),
      ...(typeof doc.first_publish_year === "number" && Number.isInteger(doc.first_publish_year) &&
          doc.first_publish_year >= -5000 && doc.first_publish_year <= 9999 ? { year: doc.first_publish_year } : {}),
    }];
  });
}
export async function getBookDetails(id: string): Promise<{ description: string; subjects: string[]; editions: Edition[] }> {
  if (!/^OL\d+W$/.test(id)) throw new InputError("Invalid work identifier.");
  const work = await catalog(`/works/${id}.json`);
  const data = await catalog(`/works/${id}/editions.json?limit=12`);
  let description = "";
  if (typeof work.description === "string") description = work.description.slice(0, 20000);
  else if (work.description && typeof work.description === "object") {
    const value = record(work.description).value;
    if (typeof value === "string") description = value.slice(0, 20000);
  }
  if (!Array.isArray(data.entries)) throw new HttpError(502, "The book catalog returned invalid editions.");
  const editions = data.entries.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const edition = record(item);
    if (typeof edition.key !== "string" || !/^\/books\/OL\d+M$/.test(edition.key) ||
        typeof edition.title !== "string" || !edition.title.trim()) return [];
    const language = Array.isArray(edition.languages) ? edition.languages[0] : undefined;
    const languageKey = language && typeof language === "object" ? record(language).key : undefined;
    return [{
      id: edition.key.split("/").pop()!,
      title: edition.title.slice(0, 500),
      publisher: list(edition.publishers, 1)[0],
      published: typeof edition.publish_date === "string" ? edition.publish_date.slice(0, 100) : undefined,
      pages: typeof edition.number_of_pages === "number" && Number.isInteger(edition.number_of_pages) &&
        edition.number_of_pages > 0 && edition.number_of_pages <= 100000 ? edition.number_of_pages : undefined,
      isbn: (list(edition.isbn_13, 1)[0] ?? list(edition.isbn_10, 1)[0])?.slice(0, 30),
      language: typeof languageKey === "string" ? languageKey.split("/").pop()?.slice(0, 100) : undefined,
    }];
  });
  return { description, subjects: list(work.subjects), editions };
}
