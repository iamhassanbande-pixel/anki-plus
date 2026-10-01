"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { MathText } from "@/components/MathText";

export default function Browse() {
  const [q, setQ] = useState("");
  const data = useLiveQuery(async () => ({ cards: await db.cards.orderBy("due").toArray(), decks: await db.decks.toArray() }), []);
  if (!data) return null;

  const deckName = new Map(data.decks.map((d) => [d.id, d.name]));
  const needle = q.trim().toLowerCase();
  const cards = data.cards.filter(
    (c) =>
      !needle ||
      c.front.toLowerCase().includes(needle) ||
      c.back.toLowerCase().includes(needle) ||
      c.tags.some((t) => t.includes(needle.replace(/^#/, ""))) ||
      deckName.get(c.deckId)?.toLowerCase().includes(needle),
  );

  return (
    <div className="space-y-3">
      <h1 className="pt-2 text-2xl font-bold">Cartes</h1>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher texte, #tag, paquet…" className="field" />
      <p className="text-sm text-muted">{cards.length} carte{cards.length > 1 ? "s" : ""}</p>
      {cards.map((c) => (
        <div key={c.id} className="rounded-xl border border-border bg-card p-3">
          <MathText text={c.front} mathematica={c.mathematica} className="text-base" />
          {c.back && <MathText text={c.back} mathematica={c.mathematica} className="mt-2 border-t border-border pt-2 text-sm text-muted" />}
          <div className="mt-2 flex items-center justify-between text-xs text-muted">
            <span>{deckName.get(c.deckId)} {c.tags.map((t) => `#${t}`).join(" ")}</span>
            <button
              onClick={() => confirm("Supprimer cette carte ?") && db.cards.delete(c.id)}
              className="px-1 hover:text-red-600"
              aria-label="Supprimer"
            >
              🗑
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
