"use client";

import Link from "next/link";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deleteDeck } from "@/lib/db";

export default function Home() {
  const [name, setName] = useState("");
  const data = useLiveQuery(async () => {
    const [decks, cards, notes] = await Promise.all([db.decks.orderBy("name").toArray(), db.cards.toArray(), db.notes.toArray()]);
    const now = new Date();
    const stats = new Map<number, { total: number; due: number }>();
    const tags = new Map<string, number>();
    const noteTags = new Map(notes.map((n) => [n.id, n.tags]));
    for (const c of cards) {
      const s = stats.get(c.deckId) ?? { total: 0, due: 0 };
      s.total++;
      const isDue = c.due <= now;
      if (isDue) {
        s.due++;
        for (const t of noteTags.get(c.noteId) ?? []) tags.set(t, (tags.get(t) ?? 0) + 1);
      }
      stats.set(c.deckId, s);
    }
    for (const n of notes) for (const t of n.tags) if (!tags.has(t)) tags.set(t, 0);
    return { decks, stats, tags: [...tags.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), due: cards.filter((c) => c.due <= now).length };
  }, []);

  async function createDeck(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    await db.decks.add({ name: n, createdAt: new Date() } as never);
    setName("");
  }

  async function removeDeck(id: number, label: string) {
    if (!confirm(`Supprimer « ${label} » et toutes ses cartes ?`)) return;
    await deleteDeck(id);
  }

  if (!data) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  return (
    <div className="space-y-6">
      <header className="pt-4 text-center">
        <h1 className="text-2xl font-bold">Révisions du jour</h1>
        <p className="mt-2 text-6xl font-extrabold text-sky-600">{data.due}</p>
        <p className="text-muted">carte{data.due > 1 ? "s" : ""} à réviser</p>
        <Link href="/review" aria-disabled={data.due === 0} className={`btn mt-4 inline-block bg-sky-600 px-10 ${data.due === 0 ? "pointer-events-none opacity-40" : ""}`}>
          Commencer
        </Link>
        <div className="mt-3">
          <Link href="/review?free=1" className="text-sm text-sky-600 underline">Réviser librement (hors planning)</Link>
        </div>
      </header>

      {data.tags.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Réviser par tag</h2>
          <div className="flex flex-wrap gap-2">
            {data.tags.map(([t, n]) => (
              <Link key={t} href={`/review?tag=${encodeURIComponent(t)}`} className="rounded-full border border-border bg-card px-3 py-1 text-sm">
                #{t} <span className={n ? "font-semibold text-sky-600" : "text-muted"}>{n}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Paquets</h2>
        {data.decks.length === 0 && <p className="text-muted">Crée ton premier paquet (ex : « Maths::Analyse »).</p>}
        {data.decks.map((d) => {
          const s = data.stats.get(d.id) ?? { total: 0, due: 0 };
          const parent = d.name.includes("::") ? d.name.slice(0, d.name.lastIndexOf("::")) : null;
          const indented = parent !== null && data.decks.some((x) => x.name === parent);
          const depth = indented ? d.name.split("::").length - 1 : 0;
          const label = indented ? d.name.split("::").pop() : d.name;
          return (
            <div key={d.id} style={{ marginLeft: depth * 16 }} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
              <Link href={`/review?deck=${d.id}`} className="min-w-0 flex-1">
                <p className="truncate font-medium">{label}</p>
                <p className="text-sm text-muted">{s.total} cartes</p>
              </Link>
              <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${s.due ? "bg-sky-600 text-white" : "bg-border text-muted"}`}>{s.due}</span>
              <button onClick={() => removeDeck(d.id, d.name)} aria-label={`Supprimer ${d.name}`} className="px-1 text-muted hover:text-red-600">✕</button>
            </div>
          );
        })}
        <form onSubmit={createDeck} className="flex gap-2 pt-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouveau paquet…  Maths::Algèbre" className="field" />
          <button className="btn bg-sky-600">+</button>
        </form>
      </section>
    </div>
  );
}
