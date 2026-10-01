"use client";

import Link from "next/link";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deleteNote, duplicateNote, moveNote, NOTE_TYPE_LABEL } from "@/lib/db";
import { MathText } from "@/components/MathText";

export default function Browse() {
  const [q, setQ] = useState("");
  const [moving, setMoving] = useState<number | null>(null);
  const data = useLiveQuery(async () => ({
    notes: (await db.notes.toArray()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    decks: await db.decks.orderBy("name").toArray(),
    cards: await db.cards.toArray(),
  }), []);
  if (!data) return null;

  const deckName = new Map(data.decks.map((d) => [d.id, d.name]));
  const cardCount = new Map<number, number>();
  for (const c of data.cards) cardCount.set(c.noteId, (cardCount.get(c.noteId) ?? 0) + 1);
  const needle = q.trim().toLowerCase();
  const notes = data.notes.filter(
    (n) =>
      !needle ||
      n.front.toLowerCase().includes(needle) ||
      n.back.toLowerCase().includes(needle) ||
      n.tags.some((t) => t.includes(needle.replace(/^#/, ""))) ||
      deckName.get(n.deckId)?.toLowerCase().includes(needle),
  );

  return (
    <div className="space-y-3">
      <h1 className="pt-2 text-2xl font-bold">Cartes</h1>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher texte, #tag, paquet…" className="field" />
      <p className="text-sm text-muted">{notes.length} note{notes.length > 1 ? "s" : ""}</p>
      {notes.map((n) => (
        <div key={n.id} className="rounded-xl border border-border bg-card p-3">
          <MathText text={n.front} mathematica={n.mathematica} className="text-base" />
          {n.back && <MathText text={n.back} mathematica={n.mathematica} className="mt-2 border-t border-border pt-2 text-sm text-muted" />}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="rounded bg-border px-1.5 py-0.5">{NOTE_TYPE_LABEL[n.type]}{(cardCount.get(n.id) ?? 1) > 1 ? ` ×${cardCount.get(n.id)}` : ""}</span>
            <span>{deckName.get(n.deckId)}</span>
            {n.tags.map((t) => <button key={t} onClick={() => setQ(`#${t}`)} className="text-sky-600">#{t}</button>)}
          </div>
          <div className="mt-2 flex gap-4 border-t border-border pt-2 text-sm">
            <Link href={`/edit?id=${n.id}`} className="text-sky-600">Modifier</Link>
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
              {data.decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}
