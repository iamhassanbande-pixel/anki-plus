"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Rating } from "ts-fsrs";
import { db } from "@/lib/db";
import { healthByDeck, type Health } from "@/lib/health";
import { isLeech } from "@/lib/session";
import { State } from "@/lib/scheduler";

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

const HEAT_WEEKS = 15;
const FORECAST_DAYS = 14;

export default function Stats() {
  const data = useLiveQuery(async () => {
    const [reviews, allCards, decks] = await Promise.all([db.reviews.toArray(), db.cards.toArray(), db.decks.toArray()]);
    return { reviews, allCards, cards: allCards.filter((c) => !c.suspended), decks };
  }, []);
  if (!data) return null;

  const today = new Date();
  const todays = data.reviews.filter((r) => dayKey(r.reviewedAt) === dayKey(today));
  const correct = todays.filter((r) => r.rating !== Rating.Again).length;
  const hard = todays.filter((r) => r.rating === Rating.Hard).length;
  const avgSec = todays.length ? Math.round(todays.reduce((s, r) => s + r.durationMs, 0) / todays.length / 1000) : 0;

  const perDay = new Map<string, number>();
  for (const r of data.reviews) perDay.set(dayKey(r.reviewedAt), (perDay.get(dayKey(r.reviewedAt)) ?? 0) + 1);

  let streak = 0;
  const cursor = new Date(today);
  if (!perDay.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (perDay.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

  // Prévisions : cartes dues par jour (les retards comptent aujourd'hui).
  const base = startOfDay(today);
  const forecast = Array.from({ length: FORECAST_DAYS }, (_, i) => ({ d: addDays(base, i), n: 0 }));
  for (const c of data.cards) {
    const i = Math.floor((startOfDay(c.due).getTime() - base.getTime()) / 86400000);
    if (i < FORECAST_DAYS) forecast[Math.max(0, i)].n++;
  }
  const maxF = Math.max(1, ...forecast.map((x) => x.n));

  // Répartition des cartes.
  const comp = { nouvelles: 0, apprentissage: 0, jeunes: 0, mûres: 0 };
  for (const c of data.cards) {
    if (c.fsrs.state === State.New) comp.nouvelles++;
    else if (c.fsrs.state === State.Learning || c.fsrs.state === State.Relearning) comp.apprentissage++;
    else if (c.fsrs.scheduled_days < 21) comp.jeunes++;
    else comp.mûres++;
  }
  const COMP_STYLE: Record<string, string> = { nouvelles: "bg-zinc-400", apprentissage: "bg-orange-500", jeunes: "bg-sky-400", mûres: "bg-green-600" };
  const total = data.cards.length;

  // Calendrier d'activité : colonnes = semaines (lundi→dimanche), la dernière contient aujourd'hui.
  const monday = addDays(base, -((base.getDay() + 6) % 7));
  const first = addDays(monday, -(HEAT_WEEKS - 1) * 7);
  const maxH = Math.max(1, ...perDay.values());
  const weeks = Array.from({ length: HEAT_WEEKS }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));

  // Chapitres à renforcer : dossiers (au moins 3 cartes vues) classés par part de cartes fragiles.
  const health = healthByDeck(data.cards, today);
  const weakFolders = data.decks
    .map((d) => ({ d, h: health.get(d.id) }))
    .filter((x): x is { d: (typeof data.decks)[number]; h: Health } => !!x.h && x.h.seen >= 3 && x.h.fragile > 0)
    .sort((a, b) => b.h.fragile / b.h.seen - a.h.fragile / a.h.seen || b.h.fragile - a.h.fragile)
    .slice(0, 8);

  const suspended = data.allCards.length - total;
  const leeches = data.cards.filter(isLeech).length;

  const tiles: [string, string][] = [
    ["Aujourd’hui", `${todays.length}`],
    ["Réussite", todays.length ? `${Math.round((correct / todays.length) * 100)} %` : "—"],
    ["Difficiles", `${hard}`],
    ["Temps moyen", todays.length ? `${avgSec} s` : "—"],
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
