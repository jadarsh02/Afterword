export const statuses = ["want-to-read", "reading", "finished", "did-not-finish"] as const;
export type Status = (typeof statuses)[number];
export const statusLabels: Record<Status, string> = {
  "want-to-read": "Want to read",
  reading: "Currently reading",
  finished: "Finished",
  "did-not-finish": "Did not finish",
};

export type Edition = {
  id: string;
  title: string;
  publisher?: string;
  published?: string;
  pages?: number;
  isbn?: string;
  language?: string;
};
export type Book = {
  id: string;
  title: string;
  authors: string[];
  subjects: string[];
  cover?: string;
  year?: number;
  description?: string;
  edition?: Edition;
};
export type Moment = {
  id: string;
  title: string;
  reflection: string;
  quotation: string;
  reference: string;
  spoiler: boolean;
};
export type Entry = {
  book: Book;
  status: Status;
  rating: number | null;
  review: string;
  startedOn: string;
  finishedOn: string;
  moments: Moment[];
};
export type Library = { revision: number; entries: Entry[] };
export type Recommendation = { book: Book; reason: string };

export class InputError extends Error {}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError("Expected an object.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) {
    throw new InputError(`${label} must ${required ? "not be empty and " : ""}be text of at most ${max} characters.`);
  }
  return value;
}
function strings(value: unknown, label: string, max = 100): string[] {
  if (!Array.isArray(value) || value.length > max) throw new InputError(`Invalid ${label}.`);
  return value.map((item) => text(item, label, 200, true));
}
function date(value: unknown, label: string): string {
  const result = text(value, label, 10);
  if (!result) return result;
  const parsed = new Date(`${result}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== result) {
    throw new InputError(`${label} must be a valid calendar date.`);
  }
  return result;
}
function optionalText(value: unknown, label: string, max: number) {
  return value === undefined ? undefined : text(value, label, max);
}
export function parseBook(value: unknown): Book {
  const data = record(value);
  const id = text(data.id, "Book identifier", 100, true);
  if (!/^(ol:OL\d+W|manual:[a-zA-Z0-9-]{1,80})$/.test(id)) throw new InputError("Invalid book identifier.");
  let cover: string | undefined;
  if (data.cover !== undefined) {
    cover = text(data.cover, "Cover URL", 500);
    if (!/^https:\/\/covers\.openlibrary\.org\/b\/(?:id|isbn)\/[0-9Xx-]+-[SML]\.jpg$/.test(cover)) {
      throw new InputError("Invalid cover URL.");
    }
  }
  let edition: Edition | undefined;
  if (data.edition !== undefined) {
    const item = record(data.edition);
    const editionId = text(item.id, "Edition identifier", 30, true);
    if (!/^OL\d+M$/.test(editionId)) throw new InputError("Invalid edition identifier.");
    const pages = item.pages;
    if (pages !== undefined && (!Number.isInteger(pages) || typeof pages !== "number" || pages < 1 || pages > 100000)) {
      throw new InputError("Invalid page count.");
    }
    edition = {
      id: editionId,
      title: text(item.title, "Edition title", 500, true),
      publisher: optionalText(item.publisher, "Publisher", 500),
      published: optionalText(item.published, "Publication date", 100),
      isbn: optionalText(item.isbn, "ISBN", 30),
      language: optionalText(item.language, "Language", 100),
      pages: pages as number | undefined,
    };
  }
  if (data.year !== undefined &&
      (typeof data.year !== "number" || !Number.isInteger(data.year) || data.year < -5000 || data.year > 9999)) {
    throw new InputError("Invalid publication year.");
  }
  return {
    id,
    title: text(data.title, "Title", 500, true),
    authors: strings(data.authors, "Authors", 20),
    subjects: strings(data.subjects, "Subjects"),
    cover,
    year: data.year as number | undefined,
    description: optionalText(data.description, "Description", 20000),
    edition,
  };
}
function parseMoment(value: unknown): Moment {
  const data = record(value);
  const id = text(data.id, "Moment identifier", 100, true);
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new InputError("Invalid moment identifier.");
  const reflection = text(data.reflection, "Reflection", 10000);
  const quotation = text(data.quotation, "Quotation", 1000);
  if (!reflection.trim() && !quotation.trim()) throw new InputError("Add a reflection or short quotation.");
  if (typeof data.spoiler !== "boolean") throw new InputError("Invalid spoiler setting.");
  return {
    id,
    title: text(data.title, "Moment title", 200),
    reflection,
    quotation,
    reference: text(data.reference, "Chapter/page reference", 200),
    spoiler: data.spoiler,
  };
}
export function parseEntries(value: unknown): Entry[] {
  if (!Array.isArray(value) || value.length > 1000) throw new InputError("A collection must contain at most 1,000 books.");
  const seen = new Set<string>();
  return value.map((item) => {
    const data = record(item);
    const book = parseBook(data.book);
    if (seen.has(book.id)) throw new InputError("Duplicate book in collection.");
    seen.add(book.id);
    if (!statuses.includes(data.status as Status)) throw new InputError("Invalid reading status.");
    const status = data.status as Status;
    const rating = data.rating;
    if (rating !== null && (typeof rating !== "number" || rating < 0.5 || rating > 5 || !Number.isInteger(rating * 2))) {
      throw new InputError("Rating must be between 0.5 and 5, in half-star steps.");
    }
    if (status === "finished" && rating === null) throw new InputError("A rating is required to mark a book Finished.");
    const startedOn = date(data.startedOn, "Start date");
    const finishedOn = date(data.finishedOn, "Finish date");
    if (startedOn && finishedOn && startedOn > finishedOn) throw new InputError("Finish date cannot precede start date.");
    if (!Array.isArray(data.moments) || data.moments.length > 100) throw new InputError("A book can have at most 100 moments.");
    const moments = data.moments.map(parseMoment);
    if (new Set(moments.map((moment) => moment.id)).size !== moments.length) throw new InputError("Duplicate moment identifier.");
    return { book, status, rating: rating as number | null, review: text(data.review, "Review", 10000), startedOn, finishedOn, moments };
  });
}
export function parseBackup(value: unknown): Entry[] {
  const data = record(value);
  if (data.version !== 1) throw new InputError("Unsupported backup version. Expected version 1.");
  return parseEntries(data.entries);
}
export function newEntry(book: Book): Entry {
  return { book, status: "want-to-read", rating: null, review: "", startedOn: "", finishedOn: "", moments: [] };
}
export function rankRecommendations(candidates: Book[], sources: Book[], entries: Entry[]): Recommendation[] {
  const seeds = sources.length ? sources : entries.filter((entry) =>
    entry.status === "finished" && (entry.rating ?? 0) >= 4).map((entry) => entry.book);
  if (!seeds.length) return [];
  const excluded = new Set([
    ...seeds.map((book) => book.id),
    ...entries.filter((entry) => entry.status === "finished" || entry.status === "did-not-finish").map((entry) => entry.book.id),
  ]);
  const subjects = new Set(seeds.flatMap((book) => book.subjects.map((subject) => subject.toLowerCase())));
  const authors = new Set(seeds.flatMap((book) => book.authors.map((author) => author.toLowerCase())));
  const seen = new Set<string>();
  return candidates.flatMap((book) => {
    if (excluded.has(book.id) || seen.has(book.id)) return [];
    seen.add(book.id);
    const shared = book.subjects.filter((subject) => subjects.has(subject.toLowerCase()));
    const authorMatch = book.authors.some((author) => authors.has(author.toLowerCase()));
    const score = shared.length * 2 + (authorMatch ? 1 : 0);
    return score ? [{
      book,
      score,
      reason: shared.length ? `Shared themes: ${shared.slice(0, 2).join(", ")}.` : "By an author you enjoyed.",
    }] : [];
  }).sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title))
    .slice(0, 12).map(({ book, reason }) => ({ book, reason }));
}
