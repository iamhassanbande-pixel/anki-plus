"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, deleteFolder, ensureDeckPath, renameFolder, SEP } from "@/lib/db";
import { buildTree, visibleRows, type FolderNode } from "@/lib/folders";
import { healthByDeck, type Health } from "@/lib/health";
import { medianCardMs, planStats } from "@/lib/session";
import { loadDaily, loadSettings } from "@/lib/settings";
import { BackupBanner } from "@/components/BackupBanner";
import { SyncBadge } from "@/components/SyncBadge";
import { State, startOfDay } from "@/lib/scheduler";

function readExpanded(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem("expanded") ?? "[]"));
  } catch {
    return new Set();
  }
}

const minutes = (ms: number) => Math.max(0, Math.ceil(ms / 60000));

/** « 26 cartes · 4 fragiles » + barre d'avancement : maîtrisées / jeunes / en apprentissage / nouvelles. */
function FolderMeta({ s }: { s: Health }) {
  const seg = [
    { n: s.mature, cls: "bg-green-600", label: "maîtrisées" },
    { n: s.young, cls: "bg-sky-400", label: "jeunes" },
    { n: s.learning, cls: "bg-orange-500", label: "en apprentissage" },
    { n: s.fresh, cls: "bg-zinc-300 dark:bg-zinc-600", label: "nouvelles" },
  ];
  return (
    <>
      <p className="text-xs text-muted">
        {s.total} carte{s.total > 1 ? "s" : ""}
        {s.fragile > 0 && <span className="text-orange-600"> · {s.fragile} fragile{s.fragile > 1 ? "s" : ""}</span>}
        {s.suspended > 0 && <span> · {s.suspended} suspendue{s.suspended > 1 ? "s" : ""}</span>}
      </p>
      {s.total > 0 && (
        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-border" role="img" aria-label={seg.map((x) => `${x.n} ${x.label}`).join(", ")}>
          {seg.map((x) => x.n > 0 && <div key={x.label} className={x.cls} style={{ width: `${(x.n / s.total) * 100}%` }} />)}
        </div>
      )}
    </>
  );
}

export default function Home() {
  const [name, setName] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : readExpanded()));
  const [menu, setMenu] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [decks, cards, notes, settings, daily] = await Promise.all([
      db.decks.toArray(),
      db.cards.toArray(),
      db.notes.toArray(),
      loadSettings(),
      loadDaily(),
    ]);
    const now = new Date();
    const todayStart = startOfDay(now);
    const reviewsToday = await db.reviews.where("reviewedAt").aboveOrEqual(todayStart).toArray();
    const recent = await db.reviews.orderBy("reviewedAt").reverse().limit(200).toArray();

    const health = healthByDeck(cards, now, settings.retention);
    const active = cards.filter((c) => !c.suspended);
    const tags = new Map<string, number>();
    const noteTags = new Map(notes.map((n) => [n.id, n.tags]));
    for (const c of active) {
      if (c.fsrs.state !== State.New && c.due <= now) for (const t of noteTags.get(c.noteId) ?? []) tags.set(t, (tags.get(t) ?? 0) + 1);
    }
    for (const n of notes) for (const t of n.tags) if (!tags.has(t)) tags.set(t, 0);

    const budgetMs = settings.dailyMinutes * 60_000 + daily.extraMs;
    const remainingMs = Math.max(0, budgetMs - daily.spentMs);
    const plan = planStats(active, {
      now,
      newDoneToday: reviewsToday.filter((r) => r.state === State.New).length,
      newPerDay: settings.newPerDay,
      remainingMs,
      avgMs: medianCardMs(recent.map((r) => r.durationMs)),
    });
    return {
      decks,
      health,
      plan,
      remainingMs,
      budgetMs,
      spentMs: daily.spentMs,
      doneToday: reviewsToday.length,
      tags: [...tags.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    };
  }, []);

  const tree = useMemo(() => (data ? buildTree(data.decks, data.health) : []), [data]);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);

  function toggle(path: string) {
    const next = new Set(expanded);
    if (!next.delete(path)) next.add(path);
    setExpanded(next);
    try { localStorage.setItem("expanded", JSON.stringify([...next])); } catch {}
  }

  async function createRoot(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await ensureDeckPath(name);
    setName("");
  }

  async function addChild(n: FolderNode) {
    const child = prompt(`Nouveau sous-dossier dans « ${n.path.replaceAll(SEP, " › ")} »`)?.trim();
    if (!child) return;
    await ensureDeckPath(`${n.path}${SEP}${child.replaceAll(SEP, ":")}`);
    if (!expanded.has(n.path)) toggle(n.path);
    setMenu(null);
  }

  async function rename(n: FolderNode) {
    const next = prompt("Nouveau nom", n.name)?.trim();
    if (!next) return;
    try { await renameFolder(n.path, next); } catch (e) { alert(e instanceof Error ? e.message : "Échec"); }
    setMenu(null);
  }

  async function remove(n: FolderNode) {
    const count = n.stats.total + n.stats.suspended;
    if (!confirm(`Supprimer « ${n.path.replaceAll(SEP, " › ")} », ses sous-dossiers et ${count} carte(s) ?`)) return;
    await deleteFolder(n.path);
    setMenu(null);
  }

  if (!data) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  const { plan } = data;
  const finished = data.remainingMs === 0;
  const workLeft = plan.dueReviews + plan.dueLearning + plan.newToday;

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Anki+</h1>
        <div className="flex items-center">
          <SyncBadge />
          <Link href="/settings" aria-label="Réglages" className="p-2 text-xl">⚙️</Link>
        </div>
      </header>

      <BackupBanner />

      <section className="rounded-2xl border border-border bg-card p-5 text-center">
        <p className="text-sm font-medium uppercase tracking-wide text-muted">Session du jour · {minutes(data.budgetMs)} min</p>
        {finished ? (
          <>
            <p className="mt-2 text-4xl">✅</p>
            <p className="mt-1 font-semibold">Session du jour terminée</p>
            <p className="text-sm text-muted">{data.doneToday} cartes · {minutes(data.spentMs)} min</p>
          </>
        ) : (
          <>
            <p className="mt-2 text-6xl font-extrabold text-sky-600">{plan.dueReviews + plan.dueLearning}</p>
            <p className="text-muted">à réviser{plan.newToday > 0 ? ` + ${plan.newToday} nouvelle${plan.newToday > 1 ? "s" : ""}` : ""}</p>
            <p className="mt-1 text-sm text-muted">
              Il reste {minutes(data.remainingMs)} min (≈ {plan.capacity} cartes à ton rythme)
            </p>
            {plan.dueReviews + plan.dueLearning > plan.capacity && (
              <p className="mt-2 text-sm text-orange-600">
                Plus de cartes dues que de temps : les plus fragiles passent en premier{plan.newSuspended ? ", nouvelles cartes suspendues" : ""}.
              </p>
            )}
          </>
        )}
        <Link
          href="/review"
          aria-disabled={!finished && workLeft === 0}
          className={`btn mt-4 inline-block bg-sky-600 px-10 ${!finished && workLeft === 0 ? "pointer-events-none opacity-40" : ""}`}
        >
          {finished ? "Continuer quand même" : "Commencer"}
        </Link>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Dossiers</h2>
        <p className="text-xs text-muted">Touche un dossier pour t’entraîner dessus (80 % de points faibles).</p>
        {rows.length === 0 && <p className="text-muted">Crée ton premier dossier (ex : « École::Maths::Chapitre 1 »).</p>}
        {rows.map((n) => {
          const open = expanded.has(n.path);
          return (
            <div key={n.path} style={{ marginLeft: n.depth * 14 }} className="rounded-xl border border-border bg-card">
              <div className="flex items-center gap-1 p-2">
                <button onClick={() => toggle(n.path)} aria-label={open ? "Replier" : "Déplier"} className={`w-8 shrink-0 py-2 text-muted ${n.children.length ? "" : "invisible"}`}>
                  {open ? "▾" : "▸"}
                </button>
                {n.deck ? (
                  <Link href={`/review?mode=focus&deck=${n.deck.id}`} className="min-w-0 flex-1 py-1">
                    <p className="truncate font-medium">{n.name}</p>
                    <FolderMeta s={n.stats} />
                  </Link>
                ) : (
                  <div className="min-w-0 flex-1 py-1"><p className="truncate font-medium">{n.name}</p></div>
                )}
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${n.stats.due ? "bg-sky-600 text-white" : "bg-border text-muted"}`}>{n.stats.due}</span>
                <button onClick={() => setMenu(menu === n.path ? null : n.path)} aria-label="Actions" className="px-2 py-2 text-muted">⋯</button>
              </div>
              {menu === n.path && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-3 py-2 text-sm">
                  {n.deck && <Link href={`/review?deck=${n.deck.id}`} className="text-sky-600">Révisions dues (chrono)</Link>}
                  <button onClick={() => addChild(n)} className="text-sky-600">+ Sous-dossier</button>
                  {n.deck && <Link href={`/import?deck=${n.deck.id}`} className="text-sky-600">Importer des cartes</Link>}
                  <button onClick={() => rename(n)} className="text-sky-600">Renommer</button>
                  <button onClick={() => remove(n)} className="ml-auto text-red-600">Supprimer</button>
                </div>
              )}
            </div>
          );
        })}
        <form onSubmit={createRoot} className="flex gap-2 pt-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouveau dossier…  École::Maths::Chap. 1" className="field" />
          <button className="btn bg-sky-600">+</button>
        </form>
      </section>

      {data.tags.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Par tag</h2>
          <div className="flex flex-wrap gap-2">
            {data.tags.map(([t, n]) => (
              <Link key={t} href={`/review?mode=focus&tag=${encodeURIComponent(t)}`} className="rounded-full border border-border bg-card px-3 py-1 text-sm">
                #{t} <span className={n ? "font-semibold text-sky-600" : "text-muted"}>{n}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
