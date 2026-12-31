import { describe, expect, it } from "vitest";
import {
  parseBackup,
  parseEntries,
  rankRecommendations,
  type Book,
  type Entry,
} from "./library";

const book: Book = {
  id: "ol:OL45804W",
  title: "A favorite story",
  authors: ["An Author"],
  subjects: ["Fantasy", "Friendship"],
};

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    book,
    status: "want-to-read",
    rating: null,
    review: "",
    startedOn: "",
    finishedOn: "",
    moments: [],
    ...overrides,
  };
}

describe("collection validation", () => {
  it("requires a half-star rating for finished books but not a review", () => {
    expect(() => parseEntries([entry({ status: "finished" })])).toThrow(
      /rating/i,
    );
    expect(() =>
      parseEntries([entry({ status: "finished", rating: 3.2 })]),
    ).toThrow(/rating/i);
    expect(
      parseEntries([entry({ status: "finished", rating: 4.5 })])[0].review,
    ).toBe("");
  });

  it("preserves reviews and moments when changing reading status", () => {
    const saved = entry({
      rating: 4,
      review: "A beautiful ending",
      moments: [
        {
          id: "moment-1",
          title: "The ending",
          reflection: "It stayed with me.",
          quotation: "",
          reference: "Chapter 9",
          spoiler: true,
        },
      ],
    });
    expect(parseEntries([saved])[0]).toEqual(saved);
  });

  it.each([
    [entry({ rating: 0 })],
    [entry({ review: "x".repeat(10001) })],
    [entry({ startedOn: "2026-02-30" })],
    [entry({ startedOn: "2026-06-01", finishedOn: "2026-05-01" })],
    [entry({ book: { ...book, cover: "javascript:alert(1)" } })],
    [entry(), entry()],
    [{ ...entry(), status: "unknown" }],
    [{ ...entry(), moments: [{ id: "missing-fields" }] }],
    [{ ...entry(), book: { ...book, id: "../../secret" } }],
  ])("rejects malformed entries: %j", (...values) => {
    expect(() => parseEntries(values)).toThrow();
  });

  it("rejects invalid and duplicate moments and empty reflections/quotations", () => {
    const moment = {
      id: "one",
      title: "",
      reflection: "A thought",
      quotation: "",
      reference: "",
      spoiler: false,
    };
    expect(() =>
      parseEntries([entry({ moments: [moment, moment] })]),
    ).toThrow(/duplicate/i);
    expect(() =>
      parseEntries([entry({ moments: [{ ...moment, reflection: "" }] })]),
    ).toThrow(/reflection|quotation/i);
  });

  it("validates limits, required fields, and real calendar dates", () => {
    expect(() => parseEntries(null)).toThrow();
    expect(() => parseEntries(Array(1001).fill(entry()))).toThrow();
    expect(() => parseEntries([{ ...entry(), book: null }])).toThrow();
    expect(() => parseEntries([entry({ book: { ...book, title: "" } })])).toThrow();
    expect(() => parseEntries([entry({ finishedOn: "2026-13-01" })])).toThrow();
    expect(() => parseEntries([entry({ moments: Array(101).fill({}) })])).toThrow();
    expect(() => parseEntries([{ ...entry(), book: { ...book, authors: [5] } }])).toThrow();
    expect(parseEntries([entry({ startedOn: "2024-02-29" })])).toHaveLength(1);
  });
});

describe("backup import", () => {
  it("imports complete moments and reviews from versioned backups", () => {
    const entries = [entry({ status: "finished", rating: 5, review: "Loved it" })];
    expect(parseBackup({ version: 1, entries })).toEqual(entries);
  });

  it("rejects unsupported versions and invalid collections", () => {
    expect(() => parseBackup({ version: 2, entries: [] })).toThrow(/version/i);
    expect(() => parseBackup({ version: 1, entries: [entry({ status: "finished" })] })).toThrow();
    expect(() => parseBackup(null)).toThrow();
  });
});

describe("recommendations", () => {
  const similar: Book = { ...book, id: "ol:OL100W", title: "Another story" };
  it("ranks shared subjects and authors, deduplicates, and explains matches", () => {
    const authorMatch: Book = {
      ...book, id: "ol:OL200W", subjects: [],
    };
    const results = rankRecommendations(
      [authorMatch, similar, similar, { ...similar, id: "ol:OL300W", authors: [], subjects: ["Cooking"] }],
      [book],
      [],
    );
    expect(results.map((result) => result.book.id)).toEqual([
      similar.id, authorMatch.id,
    ]);
    expect(results[0].reason).toMatch(/Fantasy|Friendship/);
    expect(results[1].reason).toMatch(/author/i);
  });

  it("excludes finished and dropped books and the source book", () => {
    expect(rankRecommendations([book, similar], [book], [
      entry({ book: similar, status: "did-not-finish" }),
    ])).toEqual([]);
  });

  it("uses highly rated books for personal recommendations, not disliked books", () => {
    expect(rankRecommendations([similar], [], [
      entry({ status: "finished", rating: 2 }),
    ])).toEqual([]);
    expect(rankRecommendations([similar], [], [
      entry({ status: "finished", rating: 4 }),
    ])[0].book.id).toBe(similar.id);
  });
});
