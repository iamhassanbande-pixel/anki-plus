"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, duplicateDeckGroups, ensureDeckPath, mergeDuplicateDecks, SEP } from "@/lib/db";
import { effectiveExams, examCountdown, nextExam, parseExamDate, daysToExam } from "@/lib/exams";
import { effectiveRetention } from "@/lib/retention";
import { buildTree, visibleRows } from "@/lib/folders";
import { addCard, emptyHealth, type Health } from "@/lib/health";
import { makePlanCounter, medianCardMs, planFromCounts } from "@/lib/session";
import { loadDaily, loadSettings } from "@/lib/settings";
import { currentStreak, endOfTomorrow, loadActiveDays, weekGoalGap, weekProgress } from "@/lib/streak";
import { BackupBanner } from "@/components/BackupBanner";
import { FolderActions } from "@/components/FolderActions";
import { SyncBadge, SyncStaleBanner } from "@/components/SyncBadge";
import { primeAmbient } from "@/lib/ambient";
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
  const [merging, setMerging] = useState(false);

  // Une seule passe sur les cartes (curseur) : rien n'est chargé en mémoire d'un bloc, même avec des dizaines de milliers de cartes.
  const data = useLiveQuery(async () => {
    const [decks, settings, daily] = await Promise.all([db.decks.toArray(), loadSettings(), loadDaily()]);
    const now = new Date();
    const exams = effectiveExams(decks, now.getTime());

    const counter = makePlanCounter(now, { examAt: new Map([...exams].map(([id, e]) => [id, e.at])), retention: settings.retention });
    const health = new Map<string, Health>();
    const dueByNote = new Map<string, number>();
    const tomorrowEnd = endOfTomorrow(now);
    let dueTomorrow = 0; // cartes qui seront dues demain si rien n'est révisé aujourd'hui
    await db.cards.each((c) => {
      let h = health.get(c.deckId);
      if (!h) health.set(c.deckId, (h = emptyHealth()));
      addCard(h, c, now, settings.retention);
      counter.add(c);
      if (!c.suspended && c.fsrs.state !== State.New && c.due.getTime() <= tomorrowEnd) dueTomorrow++;
      if (!c.suspended && c.fsrs.state !== State.New && c.due.getTime() <= now.getTime()) dueByNote.set(c.noteId, (dueByNote.get(c.noteId) ?? 0) + 1);
    });

    // Tags : liste via l'index ; compteurs de cartes dues seulement pour les notes qui en ont (peu nombreuses).
    const dueNotes = await db.notes.bulkGet([...dueByNote.keys()]);
    const tags = new Map<string, number>();
    for (const n of dueNotes) if (n) for (const t of n.tags) tags.set(t, (tags.get(t) ?? 0) + (dueByNote.get(n.id) ?? 0));
    for (const t of (await db.notes.orderBy("tags").uniqueKeys()) as string[]) if (!tags.has(t)) tags.set(t, 0);

    const reviewsToday = await db.reviews.where("reviewedAt").aboveOrEqual(startOfDay(now)).toArray();
    const recent = await db.reviews.orderBy("reviewedAt").reverse().limit(200).toArray();
    const budgetMs = settings.dailyMinutes * 60_000 + daily.extraMs;
    const remainingMs = Math.max(0, budgetMs - daily.spentMs);
    const avgMs = medianCardMs(recent.map((r) => r.durationMs));
    const plan = planFromCounts(counter.counts, {
      newDoneToday: reviewsToday.filter((r) => r.state === State.New).length,
      newPerDay: settings.newPerDay,
      remainingMs,
      avgMs,
    });

    // Régularité : série, semaine en cours, coût d'un jour sauté.
    const activeDays = await loadActiveDays(new Date(startOfDay(now).getTime() - 400 * 86_400_000));
    const week = weekProgress(activeDays, now);
    return {
      streak: currentStreak(activeDays, now),
      week,
      weekGap: weekGoalGap(settings.weeklyGoalDays, week),
      weeklyGoal: settings.weeklyGoalDays,
      miniMinutes: settings.miniMinutes,
      dueTomorrow,
      avgMs,
      decks,
      health,
      plan,
      nowMs: now.getTime(),
      retentionByDeck: effectiveRetention(decks, settings.retention),
      globalRetention: settings.retention,
      ambient: settings.ambient,
      nextExam: nextExam(decks, now.getTime()),
      duplicates: duplicateDeckGroups(decks).length,
      remainingMs,
      budgetMs,
      spentMs: daily.spentMs,
      doneToday: reviewsToday.length,
      tags: [...tags.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    };
  }, []);

  const tree = useMemo(() => (data ? buildTree(data.decks, data.health) : []), [data]);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);
  const paths = useMemo(() => (data ? data.decks.map((d) => d.name).sort((a, b) => a.localeCompare(b, "fr", { numeric: true })) : []), [data]);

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

  if (!data) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  const { plan } = data;
  const finished = data.remainingMs === 0;
  const workLeft = plan.dueReviews + plan.dueLearning + plan.newToday;
  const startedToday = data.doneToday > 0;
  const noWork = !finished && workLeft + plan.examExtra === 0;
  const skipMin = Math.max(1, Math.ceil((data.dueTomorrow * data.avgMs) / 60_000));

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
      <SyncStaleBanner />

      {data.duplicates > 0 && (
        <section className="rounded-xl border border-orange-500 bg-orange-500/10 p-4 text-sm">
          <p className="font-medium text-orange-700 dark:text-orange-300">
            {data.duplicates} dossier{data.duplicates > 1 ? "s" : ""} en double (même nom, créés sur deux appareils).
          </p>
          <button
            disabled={merging}
            onClick={async () => { setMerging(true); try { await mergeDuplicateDecks(); } finally { setMerging(false); } }}
            className="btn mt-2 bg-sky-600 px-4 py-2 text-sm disabled:opacity-50"
          >
            Fusionner
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-5 text-center">
        <p className="text-sm font-medium uppercase tracking-wide text-muted">Session du jour · {minutes(data.budgetMs)} min</p>
        {data.nextExam && (
          <p className="mt-1 text-sm">
            <span className={daysToExam(data.nextExam.at, data.nowMs) <= 7 ? "font-semibold text-orange-600" : "text-muted"}>
              📅 {data.nextExam.name.replaceAll(SEP, " › ")} · {examCountdown(data.nextExam.at, data.nowMs)}
            </span>
          </p>
        )}
        <div className="mt-2 space-y-0.5 text-sm">
          <p>
            <span className={data.streak > 0 ? "font-semibold" : "text-muted"}>🔥 {data.streak} jour{data.streak > 1 ? "s" : ""}</span>
            <span className="text-muted"> · semaine : {data.week.active}/{data.weeklyGoal} jours{data.weekGap.missing === 0 ? " ✅" : ""}</span>
          </p>
          {!startedToday && data.streak > 0 && <p className="text-muted">Une seule carte suffit pour garder ta série.</p>}
          {!startedToday && data.streak === 0 && <p className="text-muted">Une mini-session suffit pour relancer ta série.</p>}
        </div>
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
            {plan.examExtra > 0 && (
              <p className="text-sm text-orange-600">+ {plan.examExtra} à consolider avant l’examen</p>
            )}
            <p className="mt-1 text-sm text-muted">
              Il reste {minutes(data.remainingMs)} min (≈ {plan.capacity} cartes à ton rythme)
            </p>
            {!startedToday && data.dueTomorrow > 0 && (
              <p className="mt-1 text-sm text-muted">Si tu sautes aujourd’hui : {data.dueTomorrow} cartes dues demain (≈ {skipMin} min).</p>
            )}
            {plan.dueReviews + plan.dueLearning > plan.capacity && (
              <p className="mt-2 text-sm text-orange-600">
                Plus de cartes dues que de temps : les plus fragiles passent en premier{plan.newSuspended ? ", nouvelles cartes suspendues" : ""}.
              </p>
            )}
          </>
        )}
        <Link
          href="/review"
          onClick={() => data.ambient && primeAmbient()}
          aria-disabled={noWork}
          className={`btn mt-4 inline-block bg-sky-600 px-10 ${noWork ? "pointer-events-none opacity-40" : ""}`}
        >
          {finished ? "Continuer quand même" : "Commencer"}
        </Link>
        {!finished && !startedToday && !noWork && (
          <div className="mt-3">
            <Link href="/review?mini=1" onClick={() => data.ambient && primeAmbient()} className="text-sm text-sky-600 underline">
              Pas d’énergie ? Juste {data.miniMinutes} min
            </Link>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Dossiers</h2>
        <p className="text-xs text-muted">Touche un dossier pour t’entraîner dessus (80 % de points faibles).</p>
        {rows.length === 0 && <p className="text-muted">Crée ton premier dossier (ex : « École::Maths::Chapitre 1 »).</p>}
        {rows.map((n) => {
          const open = expanded.has(n.path);
          const examAt = parseExamDate(n.deck?.examDate);
          const exam = examAt !== null && daysToExam(examAt, data.nowMs) >= 0 ? examAt : null;
          return (
            <div key={n.path} style={{ marginLeft: n.depth * 14 }} className="rounded-xl border border-border bg-card">
              <div className="flex items-center gap-1 p-2">
                <button onClick={() => toggle(n.path)} aria-label={open ? "Replier" : "Déplier"} className={`w-8 shrink-0 py-2 text-muted ${n.children.length ? "" : "invisible"}`}>
                  {open ? "▾" : "▸"}
                </button>
                {n.deck ? (
                  <Link href={`/review?mode=focus&deck=${n.deck.id}`} className="min-w-0 flex-1 py-1">
                    <p className="flex items-center gap-2 truncate font-medium">
                      <span className="truncate">{n.name}</span>
                      {n.deck.retention !== undefined && (
                        <span className="shrink-0 rounded-full bg-border px-2 py-0.5 text-xs font-medium text-muted">🎯 {Math.round(n.deck.retention * 100)} %</span>
                      )}
                      {exam !== null && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${daysToExam(exam, data.nowMs) <= 7 ? "bg-orange-500/15 text-orange-600" : "bg-border text-muted"}`}>
                          📅 {examCountdown(exam, data.nowMs)}
                        </span>
                      )}
                    </p>
                    <FolderMeta s={n.stats} />
                  </Link>
                ) : (
                  <div className="min-w-0 flex-1 py-1"><p className="truncate font-medium">{n.name}</p></div>
                )}
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${n.stats.due ? "bg-sky-600 text-white" : "bg-border text-muted"}`}>{n.stats.due}</span>
                <button onClick={() => setMenu(menu === n.path ? null : n.path)} aria-label="Actions" className="px-2 py-2 text-muted">⋯</button>
              </div>
              {menu === n.path && (
                <FolderActions
                  node={n}
                  paths={paths}
                  retention={(n.deck && data.retentionByDeck.get(n.deck.id)) || data.globalRetention}
                  onExpand={() => !expanded.has(n.path) && toggle(n.path)}
                  onClose={() => setMenu(null)}
                />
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
