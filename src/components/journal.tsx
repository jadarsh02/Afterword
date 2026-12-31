"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type Book, type Entry, type Library, parseBackup, parseBook, statuses, statusLabels, type Status } from "@/lib/library";
import BookEditor from "./book-editor";
import Recommendations from "./recommendations";
import SearchInput, { type PendingSearch } from "./search-input";
import ThemeSelector from "./theme-selector";
import { BookCard, Dialog, errorMessage, libraryResponse, request } from "./shared";

type Tab = "collection" | "search" | "discover";
export default function Journal() {
  const [tab, setTab] = useState<Tab>("collection");
  const [library, setLibrary] = useState<Library | null>(null);
  const [connection, setConnection] = useState("Connecting to your reading journal…");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Book | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Book[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [filter, setFilter] = useState<Status | "all">("all");
  const [collectionQuery, setCollectionQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [minRating, setMinRating] = useState(0);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [manual, setManual] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualAuthor, setManualAuthor] = useState("");
  const [manualGenres, setManualGenres] = useState("");
  const [manualDescription, setManualDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const writeLock = useRef(false);
  const bootstrap = useRef<Promise<Library> | null>(null);
  const entries = useMemo(() => library?.entries ?? [], [library]);
  const seeds = useMemo(() => entries.filter((entry) => entry.status === "finished" && (entry.rating ?? 0) >= 4)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 3).map((entry) => entry.book), [entries]);
  const genres = useMemo(() => [...new Set(entries.flatMap((entry) => entry.book.subjects))].sort(), [entries]);
  const visible = entries.filter((entry) =>
    (filter === "all" || entry.status === filter) &&
    (!genre || entry.book.subjects.includes(genre)) &&
    (!minRating || (entry.status === "finished" && (entry.rating ?? 0) >= minRating)) &&
    `${entry.book.title} ${entry.book.authors.join(" ")}`.toLowerCase().includes(collectionQuery.toLowerCase()));

  useEffect(() => {
    let cancelled = false;
    if (!bootstrap.current) {
      bootstrap.current = (async () => {
        const token = new URLSearchParams(location.hash.slice(1)).get("access");
        if (token !== null) {
          history.replaceState(null, "", `${location.pathname}${location.search}`);
          await request("/api/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
        }
        return libraryResponse(await request("/api/library"));
      })();
    }
    void bootstrap.current.then((data) => {
      if (!cancelled) { setLibrary(data); setConnection("Connected · cloud collection"); }
    }).catch((failure: unknown) => {
      if (!cancelled) { setError(errorMessage(failure)); setConnection("Collection not connected"); }
    });
    return () => { cancelled = true; searchAbort.current?.abort(); };
  }, []);

  async function refresh() {
    setError(""); setBusy(true);
    try {
      const data = libraryResponse(await request("/api/library"));
      setLibrary(data); setConnection("Connected · cloud collection"); setNotice("Collection refreshed from the cloud.");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function persist(next: Entry[]) {
    if (!library) throw new Error("Your cloud collection is not connected. Open your personal link and complete the database setup.");
    if (writeLock.current) throw new Error("Another save is in progress. Please wait.");
    writeLock.current = true; setBusy(true); setNotice("");
    try {
      const data = libraryResponse(await request("/api/library", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: next, revision: library.revision }),
      }));
      setLibrary(data); setNotice("Your collection is saved.");
    } finally { writeLock.current = false; setBusy(false); }
  }
  async function search(event: React.FormEvent, cached: Book[] | null, pending: PendingSearch | null) {
    event.preventDefault();
    searchAbort.current?.abort();
    if (cached) {
      setSearchError(""); setSearching(false); setResults(cached); setSearched(true);
      return;
    }
    const controller = pending?.controller ?? new AbortController();
    searchAbort.current = controller;
    setSearching(true); setSearchError(""); setSearched(false); setResults([]);
    try {
      let found: Book[];
      if (pending) found = await pending.promise;
      else {
        const data = await request(`/api/books?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!Array.isArray(data.books)) throw new Error("Invalid catalog results.");
        found = data.books.map(parseBook);
      }
      if (!controller.signal.aborted) { setResults(found); setSearched(true); }
    } catch (failure) { if (!controller.signal.aborted) setSearchError(errorMessage(failure)); }
    finally { if (!controller.signal.aborted) setSearching(false); }
  }
  function exportBackup() {
    if (!library) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = `afterword-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importBackup(file: File) {
    setError("");
    try {
      if (file.size > 2_000_000) throw new Error("Backup is too large. The limit is 2 MB.");
      const imported = parseBackup(JSON.parse(await file.text()));
      const duplicates = imported.filter((entry) => entries.some((current) => current.book.id === entry.book.id)).length;
      if (!confirm(`Import ${imported.length} books? ${duplicates} existing book(s) will be replaced by the backup versions. Other books will be kept.`)) return;
      const merged = new Map(entries.map((entry) => [entry.book.id, entry]));
      imported.forEach((entry) => merged.set(entry.book.id, entry));
      await persist([...merged.values()]);
      setNotice("Backup imported and saved to the cloud.");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { if (importInput.current) importInput.current.value = ""; }
  }
  function createManual(event: React.FormEvent) {
    event.preventDefault();
    try {
      const book = parseBook({
        id: `manual:${crypto.randomUUID()}`, title: manualTitle.trim(),
        authors: manualAuthor.trim() ? [manualAuthor.trim()] : [],
        subjects: manualGenres.split(",").map((genre) => genre.trim()).filter(Boolean),
        description: manualDescription,
      });
      setManual(false); setSelected(book); setError("");
      setManualTitle(""); setManualAuthor(""); setManualGenres(""); setManualDescription("");
    } catch (failure) { setError(errorMessage(failure)); }
  }
  async function disconnect() {
    if (!confirm("Disconnect this browser? Your cloud collection remains saved. Use your original personal link to reconnect.")) return;
    try {
      await request("/api/access", { method: "DELETE" });
      setLibrary(null); setConnection("Collection not connected"); setNotice("Disconnected. Browser editor drafts remain on this device."); setError("");
    } catch (failure) { setError(errorMessage(failure)); }
  }
  const finished = entries.filter((entry) => entry.status === "finished").length;
  const momentCount = entries.reduce((count, entry) => count + entry.moments.length, 0);
  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <button className="brand" onClick={() => setTab("collection")} aria-label="Afterword home"><span className="brand-mark">a.</span><span>afterword<span className="brand-dot">.</span></span></button>
      <nav aria-label="Main navigation">
        {(["collection", "search", "discover"] as Tab[]).map((item) => <button key={item} aria-current={tab === item ? "page" : undefined} onClick={() => setTab(item)}>
          {item === "collection" ? "My collection" : item === "search" ? "Find a book" : "Discover"}</button>)}
      </nav>
      <div className="header-settings"><ThemeSelector /><span className={`connection ${library ? "connected" : ""}`}><span aria-hidden="true" />{connection}</span></div>
    </header>
    <main id="main">
      <section className="hero">
        <div className="hero-copy"><span className="eyebrow">A LITTLE HOME FOR YOUR READING LIFE</span>
          <h1>The story ends.<br /><em>Your thoughts begin.</em></h1>
          <p>Keep the books you love, the words that moved you,<br className="desktop-break" /> and the little moments that stay.</p>
          <button className="primary" onClick={() => setTab("search")}>Find your next chapter <span aria-hidden="true">↗</span></button>
        </div>
        <div className="hero-art" aria-hidden="true"><div className="orbit" /><div className="art-book book-one"><small>A PERSONAL JOURNAL</small><span>Stories<br />that<br /><em>stay.</em></span><i>AFTERWORD</i></div><div className="art-book book-two"><small>BETWEEN THE PAGES</small><span>One more<br /><em>chapter.</em></span><i>YOUR READING LIFE</i></div><span className="art-star">✦</span><span className="art-caption">every book leaves a little something</span></div>
      </section>
      <section className="stats" aria-label="Collection overview">
        <div><strong>{entries.length}</strong><span>books on your shelf</span></div>
        <div><strong>{finished}</strong><span>stories finished</span></div>
        <div><strong>{momentCount}</strong><span>moments kept</span></div>
        <p>Not just what you read.<br /><em>What you remember.</em></p>
      </section>
      {error && <div className="error banner" role="alert">{error}
        {!library && <p>Search is available without a connection. To save and sync, configure the server and open your private link: <code>your-site/#access=YOUR_SECRET</code>. Do not share that link publicly.</p>}
      </div>}
      {notice && <p className="success banner" role="status">{notice}</p>}
      {tab === "collection" && <section className="collection-section">
        <div className="section-heading"><div><span className="eyebrow">YOUR OWN LITTLE LIBRARY</span><h2>My collection <span className="count">{entries.length}</span></h2></div>
          <div className="actions tools"><button className="text-button" onClick={() => void refresh()} disabled={busy}>Refresh</button>
            <button className="text-button" onClick={exportBackup} disabled={!library || busy}>Export</button>
            <button className="text-button" onClick={() => importInput.current?.click()} disabled={!library || busy}>Import</button>
            <input className="sr-only" aria-label="Import collection backup" ref={importInput} type="file" accept=".json,application/json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBackup(file); }} />
            <button className="secondary" onClick={() => setTab("search")}>+ Add a book</button></div>
        </div>
        <div className="shelf-tabs" aria-label="Filter collection by status">
          <button className={filter === "all" ? "active" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All books</button>
          {statuses.map((status) => <button key={status} className={filter === status ? "active" : ""} aria-pressed={filter === status} onClick={() => setFilter(status)}>{statusLabels[status]} <small>{entries.filter((entry) => entry.status === status).length}</small></button>)}
        </div>
        <div className="filters">
          <label className="filter-search"><span className="sr-only">Filter by title or author</span><input value={collectionQuery} onChange={(event) => setCollectionQuery(event.target.value)} placeholder="Find a book on your shelf…" /></label>
          <label><span className="sr-only">Filter by genre</span><select value={genre} onChange={(event) => setGenre(event.target.value)}><option value="">All genres</option>{genres.map((genre) => <option key={genre}>{genre}</option>)}</select></label>
          <label><span className="sr-only">Filter by minimum rating</span><select value={minRating} onChange={(event) => setMinRating(Number(event.target.value))}><option value={0}>All ratings</option>{[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating}+ stars</option>)}</select></label>
          <div className="view-toggle"><button aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => setView("grid")}>▦</button><button aria-label="List view" aria-pressed={view === "list"} onClick={() => setView("list")}>☰</button></div>
        </div>
        {!visible.length && <div className="empty"><span className="empty-symbol" aria-hidden="true">✧</span><h3>{entries.length ? "No books on this shelf just yet" : "Every reading life starts with a book"}</h3>
          <p>{entries.length ? "Try a different filter, or make room for another story." : "Search for something you’ve read, something you’re reading, or something you can’t wait to begin."}</p>
          <button className="secondary" onClick={() => setTab("search")}>Find your first book →</button></div>}
        <div className={`book-grid ${view === "list" ? "book-list" : ""}`}>{visible.map((entry) => <BookCard key={entry.book.id} book={entry.book} onOpen={setSelected}
          label={`${statusLabels[entry.status]}${entry.status === "finished" ? ` · ${entry.rating} ★` : ""}${entry.moments.length ? ` · ${entry.moments.length} moments` : ""}`} />)}</div>
      </section>}
      {tab === "search" && <section>
        <div className="section-heading"><div><span className="eyebrow">SO MANY STORIES, SO LITTLE TIME</span><h2>Find a book</h2></div><button className="secondary" onClick={() => setManual(true)}>+ Add manually</button></div>
        <SearchInput query={query} onQueryChange={setQuery} onSelect={setSelected}
          onSearch={(event, cached, pending) => void search(event, cached, pending)} searching={searching} />
        <p className="muted">Book details and covers from <a href="https://openlibrary.org" target="_blank" rel="noreferrer">Open Library</a>. Not every book or edition is available.</p>
        {searchError && <p className="error" role="alert">{searchError}</p>}
        {searching && <p role="status" className="muted">Looking through the shelves…</p>}
        {searched && <p className="muted" role="status">{results.length} books found. Select a cover to see details and add it to your collection.</p>}
        {!searching && !results.length && <div className="empty"><span className="empty-symbol" aria-hidden="true">⌕</span><h3>{searched ? "We couldn’t find that story" : "What are you looking for?"}</h3><p>{searched ? "Try the author, another spelling, or an ISBN—or add the book manually." : "An old favorite? A new beginning? Start with a title or an author."}</p></div>}
        <div className="book-grid">{results.map((book) => <BookCard key={book.id} book={book} onOpen={setSelected} label={entries.find((entry) => entry.book.id === book.id) ? "On your shelf" : undefined} />)}</div>
      </section>}
      {tab === "discover" && <section><span className="eyebrow">LET ONE GOOD BOOK LEAD TO ANOTHER</span><h2>Your next chapter</h2><p className="muted">Suggestions inspired by books you finished and rated 4 stars or more. Based on subjects and authors, not AI.</p><Recommendations sources={seeds} entries={entries} onOpen={setSelected} /></section>}
    </main>
    <footer><span className="footer-brand">afterword.</span><p>For stories that stay with you.</p><div>
      <a href="https://openlibrary.org" target="_blank" rel="noreferrer">Catalog: Open Library ↗</a>
      {library && <button className="text-button" onClick={() => void disconnect()}>Disconnect this device</button>}
    </div></footer>
    {selected && <Dialog title={selected.title} onClose={() => setSelected(null)}>
      <BookEditor key={selected.id} book={selected} saved={entries.find((entry) => entry.book.id === selected.id)} entries={entries}
        canSave={library !== null && !busy} onOpen={setSelected}
        onSave={async (entry) => {
          const existing = entries.some((current) => current.book.id === entry.book.id);
          await persist(existing ? entries.map((current) => current.book.id === entry.book.id ? entry : current) : [...entries, entry]);
        }} onRemove={async (id) => { await persist(entries.filter((entry) => entry.book.id !== id)); setSelected(null); }} />
    </Dialog>}
    {manual && <Dialog title="Add a book manually" onClose={() => setManual(false)}>
      <h2>A story of your own</h2><p className="muted">Can’t find it in the catalog? Give it a place on your shelf.</p>
      <form onSubmit={createManual}>
        <label>Book title<input value={manualTitle} required maxLength={500} onChange={(event) => setManualTitle(event.target.value)} /></label>
        <label>Author<input value={manualAuthor} maxLength={200} onChange={(event) => setManualAuthor(event.target.value)} /></label>
        <label>Genres or themes <span className="muted">(comma-separated)</span><input value={manualGenres} maxLength={1000} onChange={(event) => setManualGenres(event.target.value)} /></label>
        <label>Description <span className="muted">(optional)</span><textarea rows={4} maxLength={20000} value={manualDescription} onChange={(event) => setManualDescription(event.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit">Continue to book details</button>
      </form>
    </Dialog>}
  </div>;
}
