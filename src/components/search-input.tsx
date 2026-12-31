"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type Book, parseBook } from "@/lib/library";
import { Cover, errorMessage, request } from "./shared";

type SuggestionState = "idle" | "loading" | "ready" | "error";
export type PendingSearch = { query: string; controller: AbortController; promise: Promise<Book[]> };

export default function SearchInput({ query, onQueryChange, onSelect, onSearch, searching }: {
  query: string;
  onQueryChange: (value: string) => void;
  onSelect: (book: Book) => void;
  onSearch: (event: React.FormEvent, cached: Book[] | null, pending: PendingSearch | null) => void;
  searching: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SuggestionState>("idle");
  const [books, setBooks] = useState<Book[]>([]);
  const [error, setError] = useState("");
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const cache = useRef<{ query: string; books: Book[] } | null>(null);
  const pendingSearch = useRef<PendingSearch | null>(null);
  const claimedSearch = useRef<AbortController | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();
  const trimmed = query.trim();
  const showPanel = open && trimmed.length >= 2;
  const suggestions = books.slice(0, 6);

  useEffect(() => {
    if (!showPanel || cache.current?.query === trimmed) return;
    const controller = new AbortController();
    let pending: PendingSearch | null = null;
    const timer = setTimeout(async () => {
      setState("loading");
      const promise = request(`/api/books?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal }).then((data) => {
        if (!Array.isArray(data.books)) throw new Error("Invalid catalog results.");
        return data.books.map(parseBook);
      });
      pending = { query: trimmed, controller, promise };
      pendingSearch.current = pending;
      try {
        const found = await promise;
        if (!controller.signal.aborted && claimedSearch.current !== controller) {
          cache.current = { query: trimmed, books: found };
          setBooks(found);
          setState("ready");
        }
      } catch (failure) {
        if (!controller.signal.aborted && claimedSearch.current !== controller) {
          setError(errorMessage(failure));
          setState("error");
        }
      } finally {
        if (pendingSearch.current === pending) pendingSearch.current = null;
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      if (claimedSearch.current !== controller) {
        if (pendingSearch.current === pending) pendingSearch.current = null;
        controller.abort();
      }
    };
  }, [showPanel, trimmed, retry]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => {
    if (showPanel && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [showPanel, active, listId]);

  function choose(book: Book) {
    setOpen(false);
    setActive(-1);
    onSelect(book);
  }

  return <form className="search-form" onSubmit={(event) => {
    const pending = pendingSearch.current?.query === trimmed ? pendingSearch.current : null;
    if (pending) claimedSearch.current = pending.controller;
    setOpen(false);
    setActive(-1);
    onSearch(event, cache.current?.query === trimmed ? cache.current.books : null, pending);
  }}>
    <div className="search-input-wrap" ref={container} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <label><span className="sr-only">Search books by title, author, or ISBN</span>
        <input value={query} onChange={(event) => {
          const value = event.target.value;
          const cached = cache.current?.query === value.trim() ? cache.current : null;
          setBooks(cached?.books ?? []);
          setState(cached ? "ready" : "idle");
          setError("");
          setActive(-1);
          setOpen(true);
          onQueryChange(value);
        }} onFocus={() => {
          const cached = cache.current?.query === trimmed ? cache.current : null;
          setBooks(cached?.books ?? []);
          setState(cached ? "ready" : "idle");
          setActive(-1);
          setOpen(true);
        }} onKeyDown={(event) => {
          if (event.key === "Escape" && showPanel) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          } else if (!open && trimmed.length >= 2 && event.key === "ArrowDown") {
            event.preventDefault();
            const cached = cache.current?.query === trimmed ? cache.current : null;
            setBooks(cached?.books ?? []);
            setState(cached ? "ready" : "idle");
            setActive(cached?.books.length ? 0 : -1);
            setOpen(true);
          } else if (showPanel && suggestions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setActive((current) => event.key === "ArrowDown" ?
              (current + 1) % suggestions.length : (current <= 0 ? suggestions.length - 1 : current - 1));
          } else if (event.key === "Enter" && showPanel && active >= 0 && suggestions[active]) {
            event.preventDefault();
            choose(suggestions[active]);
          }
        }} minLength={2} maxLength={200} required placeholder="Search by title, author, or ISBN…"
          type="search" role="combobox" aria-autocomplete="list" aria-expanded={showPanel}
          aria-controls={showPanel ? listId : undefined}
          aria-activedescendant={showPanel && active >= 0 ? `${listId}-${active}` : undefined} />
      </label>
      {showPanel && <div className="suggestion-panel">
        {(state === "idle" || state === "loading") && <p className="suggestion-message" role="status">Finding suggestions…</p>}
        {state === "error" && <div className="suggestion-message" role="status">
          <span>{error} You can still search normally.</span>
          <button type="button" className="text-button" onClick={() => { setState("idle"); setRetry((value) => value + 1); }}>Retry suggestions</button>
        </div>}
        {state === "ready" && !suggestions.length && <p className="suggestion-message" role="status">No suggestions found. Try another search or add a book manually.</p>}
        <div id={listId} role="listbox" aria-label="Book suggestions">
          {state === "ready" && suggestions.map((book, index) => <button key={book.id} type="button" role="option"
            id={`${listId}-${index}`} aria-selected={active === index} className="suggestion-option"
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(book)}>
            <Cover book={book} />
            <span className="suggestion-copy"><strong>{book.title}</strong><small>{book.authors.join(", ") || "Author unavailable"}</small></span>
          </button>)}
        </div>
      </div>}
    </div>
    <button className="primary" type="submit" disabled={searching}>{searching ? "Searching…" : "Search books"}</button>
  </form>;
}
