"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Grade } from "ts-fsrs";
import { db, deckFamily, type CardRec, type Note } from "@/lib/db";
import { GRADES, previewIntervals, reviewCard, State, undoReview } from "@/lib/scheduler";
import { MathText } from "@/components/MathText";

const NEW_PER_SESSION = 20;
const FREE_SESSION_SIZE = 20;
const RELEARN_WINDOW_MS = 20 * 60 * 1000;

interface Item { card: CardRec; note: Note }
interface Last { previous: Item; reviewId?: number }

const norm = (s: string) => s.replace(/[$\s]/g, "").toLowerCase();

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

function ReviewInner() {
  const params = useSearchParams();
  const deck = params.get("deck") ?? "all";
  const tag = params.get("tag");
  const free = params.get("free") === "1";

  const [queue, setQueue] = useState<Item[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Last | null>(null);
  const [typed, setTyped] = useState("");
  const shownAt = useRef(0);

  useEffect(() => {
    (async () => {
      const decks = await db.decks.toArray();
      const ids = deck === "all" ? decks.map((d) => d.id) : deckFamily(decks, Number(deck));
      const notes = new Map((await db.notes.toArray()).map((n) => [n.id, n]));
      const now = new Date();
      let cards = (await db.cards.where("deckId").anyOf(ids).toArray()).filter((c) => notes.has(c.noteId));
      if (tag) cards = cards.filter((c) => notes.get(c.noteId)!.tags.includes(tag));
      let items: Item[];
      if (free) {
        items = shuffle(cards).slice(0, FREE_SESSION_SIZE).map((card) => ({ card, note: notes.get(card.noteId)! }));
      } else {
        const due = cards.filter((c) => c.due <= now);
        const reviews = due.filter((c) => c.fsrs.state !== State.New).sort((a, b) => a.due.getTime() - b.due.getTime());
        const fresh = due.filter((c) => c.fsrs.state === State.New).slice(0, NEW_PER_SESSION);
        items = [...reviews, ...fresh].map((card) => ({ card, note: notes.get(card.noteId)! }));
      }
      shownAt.current = Date.now();
      setQueue(items);
    })();
  }, [deck, tag, free]);

  const item = queue?.[0];
  const intervals = useMemo(() => (item && revealed && !free ? previewIntervals(item.card) : null), [item, revealed, free]);

  const reveal = useCallback(() => setRevealed(true), []);

  const next = useCallback(() => {
    setRevealed(false);
    setTyped("");
    shownAt.current = Date.now();
  }, []);

  const grade = useCallback(
    async (g: Grade) => {
      if (!item || busy) return;
      setBusy(true);
      if (free) {
        // Mode libre : le planning n'est pas modifié ; une carte ratée revient en fin de session.
        setQueue((q) => (q ?? []).slice(1).concat(g === 1 ? [item] : []));
        setLast(null);
      } else {
        const { card: updated, reviewId } = await reviewCard(item.card, g, Date.now() - shownAt.current);
        setQueue((q) => {
          const rest = (q ?? []).slice(1);
          return updated.due.getTime() - Date.now() < RELEARN_WINDOW_MS ? [...rest, { ...item, card: updated }] : rest;
        });
        setLast({ previous: item, reviewId });
      }
      setDone((n) => n + 1);
      next();
      setBusy(false);
    },
    [item, busy, free, next],
  );

  const undo = useCallback(async () => {
    if (!last || busy) return;
    setBusy(true);
    if (last.reviewId !== undefined) await undoReview(last.previous.card, last.reviewId);
    setQueue((q) => [last.previous, ...(q ?? []).filter((x) => x.card.id !== last.previous.card.id)]);
    setDone((n) => n - 1);
    setLast(null);
    next();
    setBusy(false);
  }, [last, busy, next]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!item || e.target instanceof HTMLInputElement) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); reveal(); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) grade(GRADES[Number(e.key) - 1].grade);
      else if (revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); grade(GRADES[2].grade); }
      else if (e.key === "z" && last) undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, revealed, reveal, grade, undo, last]);

  if (!queue) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  if (!item) {
    const q = new URLSearchParams();
    if (deck !== "all") q.set("deck", deck);
    if (tag) q.set("tag", tag);
    q.set("free", "1");
    return (
      <div className="pt-20 text-center">
        <p className="text-5xl">🎉</p>
        <h1 className="mt-4 text-2xl font-bold">{done > 0 ? "Session terminée" : "Rien à réviser"}</h1>
        {done > 0 && <p className="mt-1 text-muted">{done} révision{done > 1 ? "s" : ""} effectuée{done > 1 ? "s" : ""}</p>}
        <div className="mt-6 flex flex-col items-center gap-3">
          <Link href="/" className="btn inline-block bg-sky-600 px-8">Retour</Link>
          {!free && <Link href={`/review?${q}`} className="text-sm text-sky-600 underline">Réviser quand même (mode libre)</Link>}
        </div>
      </div>
    );
  }

  const { card, note } = item;
  const m = note.mathematica;
  const cloze = note.type === "cloze";
  const flipped = note.type === "reversed" && card.ord === 1;
  const question = flipped ? note.back : note.front;
  const answer = flipped ? note.front : note.back;
  const isTyped = note.type === "typed";
  const ok = isTyped && revealed && norm(typed) === norm(note.back);

  return (
    <div className="flex min-h-[calc(100dvh-2rem)] flex-col">
      <header className="flex items-center justify-between text-sm text-muted">
        <Link href="/" className="py-2">✕ Quitter</Link>
        {free && <span className="rounded-full bg-border px-2 py-0.5 text-xs">Mode libre</span>}
        <span className="flex items-center gap-4">
          {last && <button onClick={undo} disabled={busy} className="py-2 text-sky-600">↶ Annuler</button>}
          <Link href={`/edit?id=${note.id}`} className="py-2" aria-label="Modifier la carte">✎</Link>
          <span>{queue.length} restante{queue.length > 1 ? "s" : ""}</span>
        </span>
      </header>

      <div className="flex flex-1 flex-col justify-center gap-4 py-6" onClick={() => !revealed && !isTyped && reveal()}>
        <div className="rounded-2xl border border-border bg-card p-5 text-xl leading-relaxed">
          {cloze ? <MathText text={note.front} mathematica={m} active={card.ord} reveal={revealed} /> : <MathText text={question} mathematica={m} />}
        </div>

        {isTyped && !revealed && (
          <form onSubmit={(e) => { e.preventDefault(); reveal(); }} className="flex gap-2">
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ta réponse…" autoCapitalize="off" autoCorrect="off" className="field" />
            <button className="btn bg-sky-600">OK</button>
          </form>
        )}

        {revealed && (
          <>
            {isTyped && (
              <p className={`rounded-xl px-4 py-2 text-center ${ok ? "bg-green-600/15 text-green-700 dark:text-green-400" : "bg-red-600/15 text-red-700 dark:text-red-400"}`}>
                {ok ? "✓ Correct" : `✗ Ta réponse : ${typed || "(vide)"}`}
              </p>
            )}
            {(cloze ? note.back : true) && (
              <div className="rounded-2xl border border-border bg-card p-5 text-xl leading-relaxed">
                <MathText text={cloze ? note.back : answer || "—"} mathematica={m} />
              </div>
            )}
          </>
        )}
        {note.tags.length > 0 && <p className="text-center text-xs text-muted">{note.tags.map((t) => `#${t}`).join("  ")}</p>}
      </div>

      <div className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {!revealed ? (
          !isTyped && <button onClick={reveal} className="btn w-full bg-sky-600 py-4">Afficher la réponse</button>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map(({ grade: g, label, style }) => (
              <button key={g} onClick={() => grade(g)} disabled={busy} className={`btn flex flex-col items-center px-1 py-3 text-sm ${style}`}>
                <span className="text-xs opacity-80">{free ? " " : intervals?.[g]}</span>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Review() {
  return (
    <Suspense fallback={<p className="pt-10 text-center text-muted">Chargement…</p>}>
      <ReviewInner />
    </Suspense>
  );
}
