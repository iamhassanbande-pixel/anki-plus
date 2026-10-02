"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Rating } from "ts-fsrs";
import { db } from "@/lib/db";
import { addCard, emptyHealth, type Health } from "@/lib/health";
import { isLeech, subjectOf } from "@/lib/session";
import { loadSettings } from "@/lib/settings";
import { retentionWindows, timeBySubject, weeklyReport, type ReviewPoint } from "@/lib/stats";
import { RetentionCard, SubjectTimeCard, WeeklyReportCard } from "@/components/StatsInsights";
import { State } from "@/lib/scheduler";

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

const HEAT_WEEKS = 15;
const FORECAST_DAYS = 14;

/** Fenêtre d'historique lue pour le calendrier et la série (plus que le calendrier affiché : la série peut être longue). */
const HISTORY_DAYS = 400;
/** Fenêtre des statistiques détaillées (rétention réelle, temps par matière, rapport de la semaine). */
const DETAIL_DAYS = 100;

export default function Stats() {
  // Tout est calculé en un passage (curseurs) : l'historique peut compter des dizaines de milliers de révisions.
  const data = useLiveQuery(async () => {
    const now = new Date();
    const base = startOfDay(now);
    const [decks, settings] = await Promise.all([db.decks.toArray(), loadSettings()]);

    const points: ReviewPoint[] = [];
    const detailSince = addDays(base, -DETAIL_DAYS).getTime();
    const perDay = new Map<string, number>();
    const t = { count: 0, correct: 0, hard: 0, ms: 0 };
    const todayKey = dayKey(now);
    await db.reviews.where("reviewedAt").aboveOrEqual(addDays(base, -HISTORY_DAYS)).each((r) => {
      const k = dayKey(r.reviewedAt);
      perDay.set(k, (perDay.get(k) ?? 0) + 1);
      if (r.reviewedAt.getTime() >= detailSince) points.push({ t: r.reviewedAt.getTime(), rating: r.rating, ms: r.durationMs, state: r.state, ivl: r.ivl, cardId: r.cardId });
      if (k === todayKey) {
        t.count++;
        if (r.rating !== Rating.Again) t.correct++;
        if (r.rating === Rating.Hard) t.hard++;
        t.ms += r.durationMs;
      }
    });

    const forecastCounts = new Array<number>(FORECAST_DAYS).fill(0);
    const comp = { nouvelles: 0, apprentissage: 0, jeunes: 0, mûres: 0 };
    const health = new Map<string, Health>();
    let total = 0;
    let leeches = 0;
    let suspended = 0;
    const deckOfCard = new Map<string, string>();
    await db.cards.each((c) => {
      deckOfCard.set(c.id, c.deckId);
      let h = health.get(c.deckId);
      if (!h) health.set(c.deckId, (h = emptyHealth()));
      addCard(h, c, now);
      if (c.suspended) {
        suspended++;
        return;
      }
      total++;
      if (isLeech(c)) leeches++;
      const i = Math.floor((startOfDay(c.due).getTime() - base.getTime()) / 86400000);
      if (i < FORECAST_DAYS) forecastCounts[Math.max(0, i)]++; // les retards comptent aujourd'hui
      if (c.fsrs.state === State.New) comp.nouvelles++;
      else if (c.fsrs.state === State.Learning || c.fsrs.state === State.Relearning) comp.apprentissage++;
      else if (c.fsrs.scheduled_days < 21) comp.jeunes++;
      else comp.mûres++;
    });
    const nowMs = now.getTime();
    const deckName = new Map(decks.map((d) => [d.id, d.name]));
    const subjectOfCard = (cardId: string) => {
      const name = deckName.get(deckOfCard.get(cardId) ?? "");
      return name ? subjectOf(name, 0) : undefined;
    };
    return {
      decks, perDay, t, forecastCounts, comp, health, total, leeches, suspended,
      retention: retentionWindows(points, nowMs),
      targetRetention: settings.retention,
      week: weeklyReport(points, nowMs),
      timeWeek: timeBySubject(points, subjectOfCard, nowMs, 7),
      timeMonth: timeBySubject(points, subjectOfCard, nowMs, 30),
    };
  }, []);
  if (!data) return null;

  const { perDay, t, comp, health, total, leeches, suspended } = data;
  const today = new Date();
  const avgSec = t.count ? Math.round(t.ms / t.count / 1000) : 0;

  let streak = 0;
  const cursor = new Date(today);
  if (!perDay.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (perDay.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

  const base = startOfDay(today);
  const forecast = data.forecastCounts.map((n, i) => ({ d: addDays(base, i), n }));
  const maxF = Math.max(1, ...forecast.map((x) => x.n));

  const COMP_STYLE: Record<string, string> = { nouvelles: "bg-zinc-400", apprentissage: "bg-orange-500", jeunes: "bg-sky-400", mûres: "bg-green-600" };

  // Calendrier d'activité : colonnes = semaines (lundi→dimanche), la dernière contient aujourd'hui.
  const monday = addDays(base, -((base.getDay() + 6) % 7));
  const first = addDays(monday, -(HEAT_WEEKS - 1) * 7);
  const maxH = Math.max(1, ...perDay.values());
  const weeks = Array.from({ length: HEAT_WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));

  // Chapitres à renforcer : dossiers (au moins 3 cartes vues) classés par part de cartes fragiles.
  const weakFolders = data.decks
    .map((d) => ({ d, h: health.get(d.id) }))
    .filter((x): x is { d: (typeof data.decks)[number]; h: Health } => !!x.h && x.h.seen >= 3 && x.h.fragile > 0)
    .sort((a, b) => b.h.fragile / b.h.seen - a.h.fragile / a.h.seen || b.h.fragile - a.h.fragile)
    .slice(0, 8);

  const tiles: [string, string][] = [
    ["Aujourd’hui", `${t.count}`],
    ["Réussite", t.count ? `${Math.round((t.correct / t.count) * 100)} %` : "—"],
    ["Difficiles", `${t.hard}`],
    ["Temps moyen", t.count ? `${avgSec} s` : "—"],
    ["Série", `🔥 ${streak} j`],
    ["Cartes actives", `${total}`],
    ["🩸 Rebelles", `${leeches}`],
    ["⏸ Suspendues", `${suspended}`],
  ];

  return (
    <div className="space-y-5">
      <h1 className="pt-2 text-2xl font-bold">Statistiques</h1>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted">{label}</p>
            <p className="text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>

      <WeeklyReportCard report={data.week} />
      <RetentionCard windows={data.retention} target={data.targetRetention} />
      <SubjectTimeCard week={data.timeWeek} month={data.timeMonth} />

      {weakFolders.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4">
          <p className="mb-3 text-sm text-muted">Chapitres à renforcer</p>
          <ul className="space-y-3">
            {weakFolders.map(({ d, h }) => (
              <li key={d.id}>
                <Link href={`/review?mode=focus&deck=${d.id}`} className="block">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-medium">{d.name.replaceAll("::", " › ")}</span>
                    <span className="shrink-0 text-sm text-orange-600">{h.fragile}/{h.seen} fragiles</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
                    <div className="h-full bg-orange-500" style={{ width: `${(h.fragile / h.seen) * 100}%` }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Touche un chapitre pour t’y entraîner.</p>
        </section>
      )}

      <section className="rounded-xl border border-border bg-card p-4">
        <p className="mb-3 text-sm text-muted">Révisions à venir ({FORECAST_DAYS} jours)</p>
        <div className="flex h-28 items-end gap-1">
          {forecast.map(({ d, n }, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-[10px] text-muted">{n || ""}</span>
              <div className="w-full rounded-t bg-sky-600" style={{ height: `${(n / maxF) * 100}%`, minHeight: n ? 4 : 2, opacity: n ? 1 : 0.2 }} />
              <span className="text-[10px] text-muted">{d.toLocaleDateString("fr-FR", { weekday: "narrow" })}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <p className="mb-3 text-sm text-muted">Répartition des cartes</p>
        {total === 0 ? <p className="text-muted">Aucune carte.</p> : (
          <>
            <div className="flex h-4 overflow-hidden rounded-full">
              {Object.entries(comp).map(([k, n]) => n > 0 && <div key={k} className={COMP_STYLE[k]} style={{ width: `${(n / total) * 100}%` }} />)}
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-1 text-sm">
              {Object.entries(comp).map(([k, n]) => (
                <li key={k} className="flex items-center gap-2"><span className={`size-3 rounded-full ${COMP_STYLE[k]}`} />{k} <b>{n}</b></li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <p className="mb-3 text-sm text-muted">Activité ({HEAT_WEEKS} semaines)</p>
        <div className="flex gap-1">
          {weeks.map((week, w) => (
            <div key={w} className="flex flex-1 flex-col gap-1">
              {week.map((d) => {
                const n = perDay.get(dayKey(d)) ?? 0;
                const future = d > today;
                return (
                  <div
                    key={dayKey(d)}
                    title={`${d.toLocaleDateString("fr-FR")} : ${n}`}
                    className={`aspect-square rounded-sm ${future ? "opacity-0" : n ? "bg-sky-600" : "bg-border"}`}
                    style={n ? { opacity: 0.25 + 0.75 * (n / maxH) } : undefined}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
