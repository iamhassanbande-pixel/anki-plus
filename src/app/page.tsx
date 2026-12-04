"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, duplicateDeckGroups, ensureDeckPath, mergeDuplicateDecks, SEP } from "@/lib/db";
import { backupReminder, loadBackupInfo } from "@/lib/transfer";
import { effectiveExams, examCountdown, nextExam, parseExamDate, daysToExam } from "@/lib/exams";
import { effectiveRetention } from "@/lib/retention";
import { buildTree, visibleRows } from "@/lib/folders";
import { addCard, emptyHealth, type Health } from "@/lib/health";
import { makePlanCounter, medianCardMs, planFromCounts } from "@/lib/session";
import { loadDaily, loadSettings } from "@/lib/settings";
import { currentStreak, endOfTomorrow, loadActiveDays, weekGoalGap, weekProgress } from "@/lib/streak";
import { BackupBanner } from "@/components/BackupBanner";
import { FolderActions } from "@/components/FolderActions";
import { Icon } from "@/components/Icon";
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
    { n: s.mature, cls: "bg-ok", label: "maîtrisées" },
    { n: s.young, cls: "bg-info", label: "jeunes" },
    { n: s.learning, cls: "bg-warn", label: "en apprentissage" },
    { n: s.fresh, cls: "bg-muted/40", label: "nouvelles" },
  ];
  return (
    <>
      <p className="text-footnote text-muted">
        {s.total} carte{s.total > 1 ? "s" : ""}
        {s.fragile > 0 && <span className="text-warn"> · {s.fragile} fragile{s.fragile > 1 ? "s" : ""}</span>}
        {s.suspended > 0 && <span> · {s.suspended} suspendue{s.suspended > 1 ? "s" : ""}</span>}
      </p>
      {s.total > 0 && (
        <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-raised" role="img" aria-label={seg.map((x) => `${x.n} ${x.label}`).join(", ")}>
          {seg.map((x) => x.n > 0 && <div key={x.label} className={x.cls} style={{ width: `${(x.n / s.total) * 100}%` }} />)}
        </div>
      )}
    </>
  );
}

/** Anneau de progression du temps du jour : le contenu (chiffre, coche) se place au centre. */
function Ring({ fraction, label, children }: { fraction: number; label: string; children: React.ReactNode }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const f = Math.min(1, Math.max(0, fraction));
  return (
    <div className="relative size-[104px] shrink-0" role="img" aria-label={label}>
      <svg viewBox="0 0 104 104" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="52" cy="52" r={r} fill="none" strokeWidth="9" className="stroke-raised" />
        <circle cx="52" cy="52" r={r} fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-accent" strokeDasharray={c} strokeDashoffset={c * (1 - f)} style={{ opacity: f > 0 ? 1 : 0 }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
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
      reminder: backupReminder(await loadBackupInfo(), await db.notes.count()),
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
  const dueCount = plan.dueReviews + plan.dueLearning;
  const examSoon = data.nextExam ? daysToExam(data.nextExam.at, data.nowMs) <= 7 : false;

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between pt-1">
        <h1 className="text-title font-bold">Anki+</h1>
        <div className="-mr-2 flex items-center">
          <SyncBadge />
          <Link href="/settings" aria-label="Réglages" className="grid size-11 place-items-center rounded-xl text-muted">
            <Icon name="gear" />
          </Link>
        </div>
      </header>

      <section className="surface rounded-3xl bg-linear-to-br from-card to-raised p-5">
        <div className="flex items-center gap-5">
          <Ring
            fraction={finished ? 1 : data.budgetMs > 0 ? data.spentMs / data.budgetMs : 0}
            label={finished ? "Session du jour terminée" : `${minutes(data.spentMs)} min sur ${minutes(data.budgetMs)} min`}
          >
            {finished ? (
              <Icon name="check" size={40} className="text-accent" />
            ) : (
              <span className={`font-bold tabular-nums tracking-tight ${dueCount >= 100 ? "text-3xl" : "text-4xl"}`}>{dueCount}</span>
            )}
          </Ring>
          <div className="min-w-0 flex-1">
            <p className="text-footnote font-medium text-muted">Session du jour · {minutes(data.budgetMs)} min</p>
            {finished ? (
              <>
                <p className="text-headline font-semibold">Session du jour terminée</p>
                <p className="text-footnote text-muted">{data.doneToday} cartes · {minutes(data.spentMs)} min</p>
              </>
            ) : (
              <p className="text-headline font-semibold">à réviser{plan.newToday > 0 ? ` + ${plan.newToday} nouvelle${plan.newToday > 1 ? "s" : ""}` : ""}</p>
            )}
            {!finished && plan.examExtra > 0 && <p className="mt-0.5 text-footnote text-warn">+ {plan.examExtra} à consolider avant l’examen</p>}
            <ul className="mt-2 space-y-1 text-footnote text-muted">
              <li className="flex items-center gap-1.5">
                <Icon name="flame" size={16} className={data.streak > 0 ? "text-warn" : ""} />
                <span className="min-w-0">
                  <span className={data.streak > 0 ? "font-semibold text-foreground" : ""}>{data.streak} jour{data.streak > 1 ? "s" : ""}</span>
                  {" "}· semaine : {data.week.active}/{data.weeklyGoal} jours
                </span>
                {data.weekGap.missing === 0 && <Icon name="check-circle" size={16} className="text-ok" />}
              </li>
              {data.nextExam && (
                <li className="flex items-start gap-1.5">
                  <Icon name="calendar" size={16} className="mt-px" />
                  <span className={`min-w-0 break-words ${examSoon ? "font-semibold text-warn" : ""}`}>
                    {data.nextExam.name.replaceAll(SEP, " › ")} · {examCountdown(data.nextExam.at, data.nowMs)}
                  </span>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-4 space-y-1 text-footnote text-muted">
          {!startedToday && data.streak > 0 && <p>Une seule carte suffit pour garder ta série.</p>}
          {!startedToday && data.streak === 0 && <p>Une mini-session suffit pour relancer ta série.</p>}
          {!finished && (
            <p>Il reste {minutes(data.remainingMs)} min (≈ {plan.capacity} cartes à ton rythme)</p>
          )}
          {!finished && !startedToday && data.dueTomorrow > 0 && (
            <p>Si tu sautes aujourd’hui : {data.dueTomorrow} cartes dues demain (≈ {skipMin} min).</p>
          )}
          {!finished && dueCount > plan.capacity && (
            <p className="text-warn">
              Plus de cartes dues que de temps : les plus fragiles passent en premier{plan.newSuspended ? ", nouvelles cartes suspendues" : ""}.
            </p>
          )}
        </div>

        <Link
          href="/review"
          onClick={() => data.ambient && primeAmbient()}
          aria-disabled={noWork}
          className={`btn mt-4 w-full min-h-14 bg-accent text-headline rounded-2xl ${noWork ? "pointer-events-none opacity-40" : ""}`}
        >
          {finished ? "Continuer quand même" : "Commencer"}
        </Link>
        {!finished && !startedToday && !noWork && (
          <div className="mt-1 text-center">
            <Link href="/review?mini=1" onClick={() => data.ambient && primeAmbient()} className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
              Pas d’énergie ? Juste {data.miniMinutes} min
            </Link>
          </div>
        )}
      </section>

      <BackupBanner reminder={data.reminder} />
      <SyncStaleBanner />

      {data.duplicates > 0 && (
        <section className="rounded-xl border border-warn/40 bg-card p-4 text-footnote">
          <p className="font-medium text-warn">
            {data.duplicates} dossier{data.duplicates > 1 ? "s" : ""} en double (même nom, créés sur deux appareils).
          </p>
          <button
            disabled={merging}
            onClick={async () => { setMerging(true); try { await mergeDuplicateDecks(); } finally { setMerging(false); } }}
            className="btn mt-2 min-h-11 bg-accent px-4 py-2 text-sm disabled:opacity-50"
          >
            Fusionner
          </button>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-headline font-semibold">Dossiers</h2>
          <p className="text-footnote text-muted">Touche un dossier pour t’entraîner dessus (80 % de points faibles).</p>
        </div>
        {rows.length === 0 && <p className="surface p-5 text-center text-muted">Crée ton premier dossier (ex : « École::Maths::Chapitre 1 »).</p>}
        {rows.length > 0 && (
          <ul className="surface divide-y divide-border overflow-hidden">
            {rows.map((n) => {
              const open = expanded.has(n.path);
              const examAt = parseExamDate(n.deck?.examDate);
              const exam = examAt !== null && daysToExam(examAt, data.nowMs) >= 0 ? examAt : null;
              return (
                <li key={n.path}>
                  <div className="flex items-center gap-1 py-1 pr-1" style={{ paddingLeft: 4 + n.depth * 16 }}>
                    <button
                      onClick={() => toggle(n.path)}
                      aria-label={open ? "Replier" : "Déplier"}
                      aria-expanded={n.children.length ? open : undefined}
                      className={`grid size-11 shrink-0 place-items-center text-muted ${n.children.length ? "" : "invisible"}`}
                    >
                      <Icon name="chevron-right" size={18} className={`motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${open ? "rotate-90" : ""}`} />
                    </button>
                    {n.deck ? (
                      <Link href={`/review?mode=focus&deck=${n.deck.id}`} className="min-w-0 flex-1 py-2">
                        <p className="line-clamp-2 break-words font-medium">{n.name}</p>
                        {(n.deck.retention !== undefined || exam !== null) && (
                          <p className="mt-1 flex flex-wrap items-center gap-1.5">
                            {n.deck.retention !== undefined && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-xs font-medium text-muted">
                                <Icon name="target" size={12} />{Math.round(n.deck.retention * 100)} %
                              </span>
                            )}
                            {exam !== null && (
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${daysToExam(exam, data.nowMs) <= 7 ? "bg-warn/15 text-warn" : "bg-raised text-muted"}`}>
                                <Icon name="calendar" size={12} />{examCountdown(exam, data.nowMs)}
                              </span>
                            )}
                          </p>
                        )}
                        <div className="mt-1"><FolderMeta s={n.stats} /></div>
                      </Link>
                    ) : (
                      <div className="min-w-0 flex-1 py-2"><p className="line-clamp-2 break-words font-medium">{n.name}</p></div>
                    )}
                    <span className={`grid h-7 min-w-8 place-items-center rounded-full px-2 text-sm font-semibold tabular-nums ${n.stats.due ? "bg-accent/10 text-accent" : "bg-raised text-muted"}`}>{n.stats.due}</span>
                    <button onClick={() => setMenu(menu === n.path ? null : n.path)} aria-label="Actions" aria-expanded={menu === n.path} className="grid size-11 shrink-0 place-items-center text-muted">
                      <Icon name="more" />
                    </button>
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
                </li>
              );
            })}
          </ul>
        )}
        <form onSubmit={createRoot} className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nouveau dossier" placeholder="Nouveau dossier…  École::Maths::Chap. 1" className="field" />
          <button className="btn size-12 shrink-0 bg-accent px-0" aria-label="Créer le dossier"><Icon name="plus" /></button>
        </form>
      </section>

      {data.tags.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-headline font-semibold">Par tag</h2>
          <div className="flex flex-wrap gap-2">
            {data.tags.map(([t, n]) => (
              <Link key={t} href={`/review?mode=focus&tag=${encodeURIComponent(t)}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm">
                #{t} <span className={`tabular-nums ${n ? "font-semibold text-accent" : "text-muted"}`}>{n}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
