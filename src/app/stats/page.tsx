"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { Rating } from "ts-fsrs";
import { db } from "@/lib/db";

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export default function Stats() {
  const data = useLiveQuery(async () => {
    const [reviews, cards] = await Promise.all([db.reviews.toArray(), db.cards.count()]);
    return { reviews, cards };
  }, []);
  if (!data) return null;

  const today = new Date();
  const todays = data.reviews.filter((r) => dayKey(r.reviewedAt) === dayKey(today));
  const correct = todays.filter((r) => r.rating !== Rating.Again).length;
  const hard = todays.filter((r) => r.rating === Rating.Hard).length;
  const avgSec = todays.length ? Math.round(todays.reduce((s, r) => s + r.durationMs, 0) / todays.length / 1000) : 0;

  const days = new Set(data.reviews.map((r) => dayKey(r.reviewedAt)));
  let streak = 0;
  const cursor = new Date(today);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }

  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (6 - i));
    return { d, n: data.reviews.filter((r) => dayKey(r.reviewedAt) === dayKey(d)).length };
  });
  const max = Math.max(1, ...last7.map((x) => x.n));

  const tiles: [string, string][] = [
    ["Aujourd’hui", `${todays.length}`],
    ["Réussite", todays.length ? `${Math.round((correct / todays.length) * 100)} %` : "—"],
    ["Difficiles", `${hard}`],
    ["Temps moyen", todays.length ? `${avgSec} s` : "—"],
    ["Série", `🔥 ${streak} j`],
    ["Total cartes", `${data.cards}`],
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
      <section className="rounded-xl border border-border bg-card p-4">
        <p className="mb-3 text-sm text-muted">7 derniers jours</p>
        <div className="flex h-28 items-end gap-2">
          {last7.map(({ d, n }) => (
            <div key={dayKey(d)} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs text-muted">{n || ""}</span>
              <div className="w-full rounded-t bg-sky-600" style={{ height: `${(n / max) * 100}%`, minHeight: n ? 4 : 2, opacity: n ? 1 : 0.2 }} />
              <span className="text-xs text-muted">{d.toLocaleDateString("fr-FR", { weekday: "narrow" })}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
