"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Grade } from "ts-fsrs";
import { db, deckFamily, type CardRec } from "@/lib/db";
import { GRADES, previewIntervals, reviewCard, State } from "@/lib/scheduler";
import { hasCloze, MathText } from "@/components/MathText";

const NEW_PER_SESSION = 20;
const RELEARN_WINDOW_MS = 20 * 60 * 1000;

export default function Review() {
  const { deckId } = useParams<{ deckId: string }>();
  const [queue, setQueue] = useState<CardRec[] | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const shownAt = useRef(0);

  useEffect(() => {
    (async () => {
      const decks = await db.decks.toArray();
      const ids = deckId === "all" ? decks.map((d) => d.id) : deckFamily(decks, Number(deckId));
      const now = new Date();
      const due = (await db.cards.where("deckId").anyOf(ids).toArray()).filter((c) => c.due <= now);
      const reviews = due.filter((c) => c.fsrs.state !== State.New).sort((a, b) => a.due.getTime() - b.due.getTime());
      const fresh = due.filter((c) => c.fsrs.state === State.New).slice(0, NEW_PER_SESSION);
      shownAt.current = Date.now();
      setQueue([...reviews, ...fresh]);
    })();
  }, [deckId]);

  const card = queue?.[0];
  const intervals = useMemo(() => (card && revealed ? previewIntervals(card) : null), [card, revealed]);

  const reveal = useCallback(() => setRevealed(true), []);

  const grade = useCallback(
    async (g: Grade) => {
      if (!card || busy) return;
      setBusy(true);
      const updated = await reviewCard(card, g, Date.now() - shownAt.current);
      setQueue((q) => {
        const rest = (q ?? []).slice(1);
        // Les cartes en apprentissage reviennent dans la session si elles sont dues bientôt.
        return updated.due.getTime() - Date.now() < RELEARN_WINDOW_MS ? [...rest, updated] : rest;
      });
      setDone((n) => n + 1);
      setRevealed(false);
      shownAt.current = Date.now();
      setBusy(false);
    },
    [card, busy],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); reveal(); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) grade(GRADES[Number(e.key) - 1].grade);
      else if (revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); grade(GRADES[2].grade); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, revealed, reveal, grade]);

  if (!queue) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  if (!card) {
    return (
      <div className="pt-20 text-center">
        <p className="text-5xl">🎉</p>
        <h1 className="mt-4 text-2xl font-bold">{done > 0 ? "Session terminée" : "Rien à réviser"}</h1>
        {done > 0 && <p className="mt-1 text-muted">{done} révision{done > 1 ? "s" : ""} effectuée{done > 1 ? "s" : ""}</p>}
        <Link href="/" className="btn mt-6 inline-block bg-sky-600 px-8">Retour</Link>
      </div>
    );
  }

  const cloze = hasCloze(card.front);

  return (
    <div className="flex min-h-[calc(100dvh-2rem)] flex-col">
      <header className="flex items-center justify-between text-sm text-muted">
        <Link href="/" className="py-2">✕ Quitter</Link>
        <span>{queue.length} restante{queue.length > 1 ? "s" : ""}</span>
      </header>

      <div className="flex flex-1 flex-col justify-center gap-4 py-6" onClick={() => !revealed && reveal()}>
        <div className="rounded-2xl border border-border bg-card p-5 text-xl leading-relaxed">
          <MathText text={card.front} mathematica={card.mathematica} reveal={revealed && cloze} />
        </div>
        {revealed && (cloze ? card.back : true) && (
          <div className="rounded-2xl border border-border bg-card p-5 text-xl leading-relaxed">
            <MathText text={cloze ? card.back : card.back || "—"} mathematica={card.mathematica} />
          </div>
        )}
        {card.tags.length > 0 && <p className="text-center text-xs text-muted">{card.tags.map((t) => `#${t}`).join("  ")}</p>}
      </div>

      <div className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {!revealed ? (
          <button onClick={reveal} className="btn w-full bg-sky-600 py-4">Afficher la réponse</button>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map(({ grade: g, label, style }) => (
              <button key={g} onClick={() => grade(g)} disabled={busy} className={`btn flex flex-col items-center px-1 py-3 text-sm ${style}`}>
                <span className="text-xs opacity-80">{intervals?.[g]}</span>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
