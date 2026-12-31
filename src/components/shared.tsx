"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { record, type Book, type Library, parseEntries } from "@/lib/library";

export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function request(path: string, options?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(path, { cache: "no-store", ...options });
  const data = record(await response.json());
  if (!response.ok) throw new RequestError(
    typeof data.error === "string" ? data.error : "The request failed. Please retry.",
    response.status,
  );
  return data;
}
export function libraryResponse(data: Record<string, unknown>): Library {
  if (typeof data.revision !== "number" || !Number.isSafeInteger(data.revision) || data.revision < 0) {
    throw new Error("The server returned an invalid collection revision.");
  }
  return { revision: data.revision, entries: parseEntries(data.entries) };
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred. Please retry.";
}
export function Cover({ book, large = false }: { book: Book; large?: boolean }) {
  return <div className={`cover ${large ? "cover-large" : ""}`}>
    {book.cover ? <Image unoptimized src={book.cover} alt={`${book.title} cover`} width={180} height={270}
      onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
    <span className="cover-fallback" aria-hidden="true"><span>AFTERWORD</span><strong>{book.title}</strong><small>{book.authors[0] || "A story awaits"}</small></span>
  </div>;
}
export function BookCard({ book, onOpen, label }: { book: Book; onOpen: (book: Book) => void; label?: string }) {
  return <button className="book-card" onClick={() => onOpen(book)}>
    <Cover book={book} />
    <strong>{book.title}</strong>
    <span>{book.authors.join(", ") || "Author unavailable"}</span>
    {label && <small>{label}</small>}
  </button>;
}
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-inner">
      <div className="dialog-top"><span className="eyebrow">YOUR READING JOURNAL</span><button className="icon-button" aria-label="Close book details" onClick={onClose}>×</button></div>
      <h2 id="dialog-title" className="sr-only">{title}</h2>
      {children}
    </div>
  </dialog>;
}
