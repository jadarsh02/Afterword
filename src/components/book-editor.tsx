"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type Book, type Edition, type Entry, type Moment, newEntry, parseEntries, record, statuses, statusLabels, type Status } from "@/lib/library";
import Recommendations from "./recommendations";
import { Cover, errorMessage, request } from "./shared";

function restoreDraft(initial: Entry) {
  try {
    const saved = localStorage.getItem(`afterword:draft:${initial.book.id}`);
    if (!saved) return { entry: initial, restored: false, error: "", moment: null };
    const data = record(JSON.parse(saved));
    if (!statuses.includes(data.status as Status)) throw new Error("Invalid draft status.");
    const valid = parseEntries([{ ...data, status: "want-to-read" }])[0];
    let pending: Moment | null = null;
    if (data.pendingMoment) {
      const candidate = record(data.pendingMoment);
      const validated = parseEntries([{ ...valid, moments: [{ ...candidate, reflection: candidate.reflection || "Draft in progress" }] }])[0].moments[0];
      pending = { ...validated, reflection: typeof candidate.reflection === "string" ? candidate.reflection : "" };
    }
    return { entry: { ...valid, status: data.status as Status }, restored: true, error: "", moment: pending };
  } catch (failure) {
    return { entry: initial, restored: false, error: `Could not restore the browser draft: ${errorMessage(failure)}`, moment: null };
  }
}
export default function BookEditor({ book, saved, entries, onSave, onRemove, onOpen, canSave }: {
  book: Book; saved?: Entry; entries: Entry[]; onSave: (entry: Entry) => Promise<void>;
  onRemove: (id: string) => Promise<void>; onOpen: (book: Book) => void; canSave: boolean;
}) {
  const [initial] = useState(() => restoreDraft(saved ?? newEntry(book)));
  const dirty = useRef(initial.restored);
  const [entry, setEntry] = useState<Entry>(initial.entry);
  const [error, setError] = useState(initial.error);
  const [draftNotice, setDraftNotice] = useState(initial.restored ? "Restored an unsaved draft from this browser." : "");
  const [detailsError, setDetailsError] = useState("");
  const [editions, setEditions] = useState<Edition[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(book.id.startsWith("ol:"));
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [revealed, setRevealed] = useState<string[]>([]);
  const [moment, setMoment] = useState<Moment | null>(initial.moment);
  const sources = useMemo(() => [entry.book], [entry.book]);

  useEffect(() => {
    if (!book.id.startsWith("ol:")) return;
    const controller = new AbortController();
    async function details() {
      try {
        const data = await request(`/api/books/${book.id.slice(3)}`, { signal: controller.signal });
        if (typeof data.description !== "string" || !Array.isArray(data.subjects) || !Array.isArray(data.editions)) {
          throw new Error("Invalid book details.");
        }
        const description = data.description;
        const subjects = data.subjects;
        const validated = parseEntries([{ ...newEntry({ ...book, description, subjects }) }])[0].book;
        const editions = data.editions.map((edition) => parseEntries([newEntry({ ...validated, edition })])[0].book.edition!);
        if (!controller.signal.aborted) {
          setEditions(editions);
          setEntry((current) => ({
            ...current, book: { ...current.book, description: validated.description, subjects: validated.subjects.length ? validated.subjects : current.book.subjects },
          }));
        }
      } catch (failure) {
        if (!controller.signal.aborted) setDetailsError(errorMessage(failure));
      } finally {
        if (!controller.signal.aborted) setDetailsLoading(false);
      }
    }
    void details();
    return () => controller.abort();
  }, [book]);

  useEffect(() => {
    if (!dirty.current) return;
    const writeDraft = () => {
      if (!dirty.current) return;
      try {
        localStorage.setItem(`afterword:draft:${book.id}`, JSON.stringify({ ...entry, pendingMoment: moment }));
        setDraftNotice("Draft saved on this browser. Save to sync across devices.");
      } catch (failure) {
        setError(`Could not save the browser draft: ${errorMessage(failure)}`);
        console.error("[afterword:draft] Browser draft could not be saved.", failure instanceof Error ? failure.name : "Unknown error");
      }
    };
    const timer = setTimeout(writeDraft, 500);
    return () => { clearTimeout(timer); writeDraft(); };
  }, [entry, moment, book.id]);

  function change<K extends keyof Entry>(key: K, value: Entry[K]) {
    dirty.current = true;
    setEntry((current) => ({ ...current, [key]: value }));
    setSavedNotice("");
  }
  function changeMoment<K extends keyof Moment>(key: K, value: Moment[K]) {
    dirty.current = true;
    setMoment((current) => current ? { ...current, [key]: value } : null);
  }
  async function save() {
    setError(""); setSavedNotice(""); setBusy(true);
    try {
      const valid = parseEntries([entry])[0];
      await onSave(valid);
      dirty.current = false;
      setSavedNotice("Saved to your cloud collection.");
      localStorage.removeItem(`afterword:draft:${book.id}`);
      setDraftNotice("");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!confirm("Remove this book and its saved review and moments? Export a backup first if you want to keep them.")) return;
    setBusy(true); setError("");
    try {
      await onRemove(book.id);
      localStorage.removeItem(`afterword:draft:${book.id}`);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  function addMoment() {
    if (!moment) return;
    try {
      const moments = entry.moments.some((item) => item.id === moment.id) ?
        entry.moments.map((item) => item.id === moment.id ? moment : item) : [...entry.moments, moment];
      parseEntries([{ ...entry, status: "want-to-read", moments }]);
      change("moments", moments); setMoment(null); setError("");
    } catch (failure) { setError(errorMessage(failure)); }
  }
  return <>
    <div className="book-detail">
      <Cover book={entry.book} large />
      <div>
        <span className="eyebrow">{entry.book.year ? `FIRST PUBLISHED ${entry.book.year}` : "A NEW CHAPTER"}</span>
        <h2>{entry.book.title}</h2>
        <p className="author">{entry.book.authors.join(", ") || "Author unavailable"}</p>
        <div className="tags">{entry.book.subjects.slice(0, 5).map((subject) => <span key={subject}>{subject}</span>)}</div>
        <p className="description">{entry.book.description || (detailsLoading ? "Loading book details…" : "No description available. Your own reflections can tell the story.")}</p>
        {detailsError && <p className="error" role="alert">{detailsError} You can still save this book.</p>}
      </div>
    </div>
    <div className="editor-section">
      <h3>Your chapter with this book</h3>
      <div className="field-row">
        <label>Reading status<select value={entry.status} onChange={(event) => change("status", event.target.value as Status)}>
          {statuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
        </select></label>
        <label>Your edition<select value={entry.book.edition?.id ?? ""} onChange={(event) =>
          change("book", { ...entry.book, edition: editions.find((edition) => edition.id === event.target.value) ?? (entry.book.edition?.id === event.target.value ? entry.book.edition : undefined) })}>
          <option value="">No edition selected</option>
          {entry.book.edition && !editions.some((edition) => edition.id === entry.book.edition?.id) &&
            <option value={entry.book.edition.id}>{entry.book.edition.title} — saved edition</option>}
          {editions.map((edition) => <option key={edition.id} value={edition.id}>{[edition.publisher, edition.published, edition.language].filter(Boolean).join(" · ") || edition.title}</option>)}
        </select></label>
      </div>
      {entry.book.edition && <p className="muted edition-info">
        {[entry.book.edition.pages ? `${entry.book.edition.pages} pages` : "", entry.book.edition.isbn ? `ISBN ${entry.book.edition.isbn}` : "", entry.book.edition.language].filter(Boolean).join(" · ")}
      </p>}
      {entry.status === "finished" && <>
        <label>Your rating <span className="required">(required to finish)</span>
          <select value={entry.rating ?? ""} onChange={(event) => change("rating", event.target.value ? Number(event.target.value) : null)} required>
            <option value="">Choose a star rating</option>
            {Array.from({ length: 10 }, (_, index) => (index + 1) / 2).map((rating) =>
              <option key={rating} value={rating}>{rating} {rating === 1 ? "star" : "stars"}</option>)}
          </select>
        </label>
        <label>Your review <span className="muted">(optional)</span>
          <textarea rows={5} maxLength={10000} value={entry.review} placeholder="What did this story leave with you?"
            onChange={(event) => change("review", event.target.value)} />
        </label>
      </>}
      <div className="field-row">
        <label>Started on <span className="muted">(optional)</span><input type="date" value={entry.startedOn} onChange={(event) => change("startedOn", event.target.value)} /></label>
        <label>Finished on <span className="muted">(optional)</span><input type="date" value={entry.finishedOn} onChange={(event) => change("finishedOn", event.target.value)} /></label>
      </div>
    </div>
    <div className="editor-section">
      <div className="section-heading"><div><span className="eyebrow">KEEP WHAT STAYS</span><h3>Memorable moments</h3></div>
        <button className="secondary" onClick={() => { dirty.current = true; setMoment({ id: crypto.randomUUID(), title: "", reflection: "", quotation: "", reference: "", spoiler: false }); }}>+ Add a moment</button>
      </div>
      {!entry.moments.length && !moment && <p className="muted">A line, a turning point, a feeling. Make a little room for it here.</p>}
      {entry.moments.map((item) => <article className="moment" key={item.id}>
        <div className="section-heading"><h4>{item.title || "A memorable moment"}</h4><span className="muted">{item.reference}</span></div>
        {item.spoiler && !revealed.includes(item.id) ? <button className="spoiler-button" onClick={() => setRevealed([...revealed, item.id])}>Spoiler hidden — reveal moment</button> :
          <>{item.quotation && <blockquote>{item.quotation}</blockquote>}<p className="preserve-lines">{item.reflection}</p>
            {item.spoiler && <button className="text-button" onClick={() => setRevealed(revealed.filter((id) => id !== item.id))}>Hide spoiler</button>}</>}
        <div className="moment-actions"><button className="text-button" onClick={() => { dirty.current = true; setMoment({ ...item }); }}>Edit</button>
          <button className="text-button danger" onClick={() => { if (confirm("Delete this moment from your draft? Save the book to sync this deletion.")) change("moments", entry.moments.filter((candidate) => candidate.id !== item.id)); }}>Delete</button></div>
      </article>)}
      {moment && <div className="moment-form">
        <label>Moment title <input maxLength={200} value={moment.title} onChange={(event) => changeMoment("title", event.target.value)} placeholder="The part I keep coming back to" /></label>
        <label>Personal reflection<textarea maxLength={10000} rows={3} value={moment.reflection} onChange={(event) => changeMoment("reflection", event.target.value)} /></label>
        <label>Short quotation <span className="muted">(optional, up to 1,000 characters)</span><textarea maxLength={1000} rows={2} value={moment.quotation} onChange={(event) => changeMoment("quotation", event.target.value)} /></label>
        <label>Chapter or page reference<input maxLength={200} value={moment.reference} onChange={(event) => changeMoment("reference", event.target.value)} placeholder="Chapter 8 · p. 124 (your edition)" /></label>
        <label className="checkbox-label"><input type="checkbox" checked={moment.spoiler} onChange={(event) => changeMoment("spoiler", event.target.checked)} />Contains a spoiler</label>
        <div className="actions"><button className="primary" onClick={addMoment}>Keep in book draft</button><button className="secondary" onClick={() => setMoment(null)}>Cancel</button></div>
        <p className="muted">Keep the moment here, then save the book to sync it across devices.</p>
      </div>}
    </div>
    <div className="save-bar">
      {error && <p className="error" role="alert">{error}</p>}
      {savedNotice && <p className="success" role="status">{savedNotice}</p>}
      {draftNotice && <p className="muted" role="status">{draftNotice}</p>}
      {!canSave && <p className="error">Connect your personal link and cloud database before saving.</p>}
      <div className="actions">
        <button className="primary" disabled={busy || !canSave || moment !== null} onClick={() => void save()}>{busy ? "Saving…" : saved ? "Save changes" : "Add to my collection"}</button>
        {saved && <button className="text-button danger" disabled={busy || !canSave} onClick={() => void remove()}>Remove book</button>}
        <button className="text-button" onClick={() => {
          if (!confirm("Discard this browser draft and restore the last saved version?")) return;
          try {
            localStorage.removeItem(`afterword:draft:${book.id}`);
            dirty.current = false;
            setEntry(saved ?? newEntry(book)); setMoment(null); setDraftNotice(""); setError("");
          } catch (failure) { setError(errorMessage(failure)); }
        }}>Discard draft</button>
      </div>
    </div>
    <div className="editor-section"><span className="eyebrow">TURN ANOTHER PAGE</span><h3>Similar to this book</h3>
      <Recommendations sources={sources} entries={entries} onOpen={onOpen} /></div>
  </>;
}
