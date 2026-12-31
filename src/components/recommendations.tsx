"use client";

import { useEffect, useMemo, useState } from "react";
import { type Book, type Entry, parseBook, rankRecommendations } from "@/lib/library";
import { BookCard, errorMessage, request } from "./shared";

export default function Recommendations({ sources, entries, onOpen }: {
  sources: Book[]; entries: Entry[]; onOpen: (book: Book) => void;
}) {
  const [candidates, setCandidates] = useState<Book[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const queries = useMemo(() => {
    const themes = [...new Set(sources.flatMap((book) => book.subjects))].slice(0, 2);
    if (themes.length) return themes.map((theme) => `subject:"${theme.replace(/["\\]/g, "").slice(0, 180)}"`);
    return sources[0]?.authors[0] ? [`author:"${sources[0].authors[0].replace(/["\\]/g, "").slice(0, 180)}"`] : [];
  }, [sources]);
  const queryKey = queries.join("\n");
  useEffect(() => {
    const controller = new AbortController();
    async function discover() {
      setCandidates([]);
      setError("");
      setLoading(Boolean(queryKey));
      if (!queryKey) return;
      try {
        const found: Book[] = [];
        for (const query of queryKey.split("\n")) {
          const data = await request(`/api/books?q=${encodeURIComponent(query)}`, { signal: controller.signal });
          if (!Array.isArray(data.books)) throw new Error("Invalid catalog results.");
          found.push(...data.books.map(parseBook));
        }
        if (!controller.signal.aborted) setCandidates(found);
      } catch (failure) {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void discover();
    return () => controller.abort();
  }, [queryKey]);
  const results = rankRecommendations(candidates, sources, entries);
  return <section aria-label="Book recommendations">
    {loading ? <p className="muted" role="status">Finding your next chapter…</p> : null}
    {error ? <p className="error" role="alert">{error}</p> : null}
    {!loading && !error && !results.length ? <div className="empty small-empty">
      <h3>{sources.length ? "No close matches yet" : "Your taste is the starting point"}</h3>
      <p>{sources.length ? "There isn’t enough matching catalog metadata to suggest books confidently." : "Finish and rate a few books 4 stars or more to unlock personal recommendations."}</p>
    </div> : null}
    <div className="book-grid">{results.map(({ book, reason }) =>
      <BookCard key={book.id} book={book} onOpen={onOpen} label={reason} />)}</div>
  </section>;
}
