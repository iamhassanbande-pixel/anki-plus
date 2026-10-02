"use client";

import Link from "next/link";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deleteNote, duplicateNote, moveNote, NOTE_TYPE_LABEL, setNoteSuspended, type CardRec } from "@/lib/db";
import { isLeech } from "@/lib/session";
import { MathText } from "@/components/MathText";

type Filter = "all" | "leech" | "suspended";

export default function Browse() {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [moving, setMoving] = useState<number | null>(null);
  const data = useLiveQuery(async () => ({
    notes: (await db.notes.toArray()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    decks: await db.decks.orderBy("name").toArray(),
    cards: await db.cards.toArray(),
  }), []);
  if (!data) return null;

  const deckName = new Map(data.decks.map((d) => [d.id, d.name]));
  const cardsOf = new Map<number, CardRec[]>();
  for (const c of data.cards) cardsOf.set(c.noteId, [...(cardsOf.get(c.noteId) ?? []), c]);
  const flags = (noteId: number) => {
    const cs = cardsOf.get(noteId) ?? [];
    return { leech: cs.some((c) => !c.suspended && isLeech(c)), suspended: cs.length > 0 && cs.every((c) => c.suspended), count: cs.length };
  };

  const counts = { leech: 0, suspended: 0 };
  for (const n of data.notes) {
    const f = flags(n.id);
    if (f.leech) counts.leech++;
    if (f.suspended) counts.suspended++;
  }

  const needle = q.trim().toLowerCase();
  const notes = data.notes.filter((n) => {
    const f = flags(n.id);
    if (filter === "leech" && !f.leech) return false;
    if (filter === "suspended" && !f.suspended) return false;
    return (
      !needle ||
      n.front.toLowerCase().includes(needle) ||
      n.back.toLowerCase().includes(needle) ||
      n.tags.some((t) => t.includes(needle.replace(/^#/, ""))) ||
      deckName.get(n.deckId)?.toLowerCase().includes(needle)
    );
  });

  const chips: { id: Filter; label: string }[] = [
    { id: "all", label: "Toutes" },
    { id: "leech", label: `🩸 Rebelles ${counts.leech}` },
    { id: "suspended", label: `⏸ Suspendues ${counts.suspended}` },
  ];

  return (
    <div className="space-y-3">
      <h1 className="pt-2 text-2xl font-bold">Cartes</h1>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher texte, #tag, dossier…" className="field" />
      <div className="flex gap-2">
        {chips.map((c) => (
          <button key={c.id} onClick={() => setFilter(c.id)} className={`rounded-full border px-3 py-1 text-sm ${filter === c.id ? "border-sky-600 bg-sky-600 text-white" : "border-border bg-card"}`}>
            {c.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">{notes.length} note{notes.length > 1 ? "s" : ""}</p>
      {notes.map((n) => {
        const f = flags(n.id);
        return (
          <div key={n.id} className={`rounded-xl border border-border bg-card p-3 ${f.suspended ? "opacity-60" : ""}`}>
            <MathText text={n.front} mathematica={n.mathematica} className="text-base" />
            {n.back && <MathText text={n.back} mathematica={n.mathematica} className="mt-2 border-t border-border pt-2 text-sm text-muted" />}
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <span className="rounded bg-border px-1.5 py-0.5">{NOTE_TYPE_LABEL[n.type]}{f.count > 1 ? ` ×${f.count}` : ""}</span>
              {f.leech && <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-red-600">🩸 rebelle</span>}
              {f.suspended && <span className="rounded bg-border px-1.5 py-0.5">⏸ suspendue</span>}
              <span>{deckName.get(n.deckId)?.replaceAll("::", " › ")}</span>
              {n.tags.map((t) => <button key={t} onClick={() => setQ(`#${t}`)} className="text-sky-600">#{t}</button>)}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2 text-sm">
              <Link href={`/edit?id=${n.id}`} className="text-sky-600">Modifier</Link>
              <button onClick={() => setNoteSuspended(n.id, !f.suspended)} className="text-sky-600">{f.suspended ? "Réactiver" : "Suspendre"}</button>
              <button onClick={() => duplicateNote(n.id)} className="text-sky-600">Dupliquer</button>
              <button onClick={() => setMoving(moving === n.id ? null : n.id)} className="text-sky-600">Déplacer</button>
              <button onClick={() => confirm("Supprimer cette carte ?") && deleteNote(n.id)} className="ml-auto text-red-600">Supprimer</button>
            </div>
            {moving === n.id && (
              <select
                value={n.deckId}
                onChange={async (e) => { await moveNote(n.id, Number(e.target.value)); setMoving(null); }}
                className="field mt-2"
              >
                {data.decks.map((d) => <option key={d.id} value={d.id}>{d.name.replaceAll("::", " › ")}</option>)}
              </select>
            )}
          </div>
        );
      })}
    </div>
  );
}
