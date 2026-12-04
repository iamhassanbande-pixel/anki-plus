"use client";

import { useState } from "react";
import { wilson } from "@/lib/metrics";
import { deltaPercent, formatDuration, type Calibration, type RetentionWindow, type SubjectTime, type WeeklyReport } from "@/lib/stats";

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)} %`);
const subjectLabel = (s: string) => s.replaceAll("::", " › ");

function Delta({ now, before, invert = false }: { now: number; before: number; invert?: boolean }) {
  const d = deltaPercent(now, before);
  if (d === null || d === 0) return null;
  const good = invert ? d < 0 : d > 0;
  return <span className={`ml-1.5 text-xs ${good ? "text-ok" : "text-warn"}`}>{d > 0 ? "▲" : "▼"} {Math.abs(d)} %</span>;
}

/** Rapport de la semaine : les 7 derniers jours comparés aux 7 d'avant. */
export function WeeklyReportCard({ report }: { report: WeeklyReport }) {
  const { thisWeek: w, lastWeek: p } = report;
  if (w.reviews === 0 && p.reviews === 0) return null;
  const rows: [string, React.ReactNode][] = [
    ["Révisions", <>{w.reviews}<Delta now={w.reviews} before={p.reviews} /></>],
    ["Temps passé", <>{formatDuration(w.ms)}<Delta now={w.ms} before={p.ms} /></>],
    ["Réussite", <>{pct(w.success)}{w.success !== null && p.success !== null && Math.abs(w.success - p.success) >= 0.01 && (
      <span className={`ml-1.5 text-xs ${w.success > p.success ? "text-ok" : "text-warn"}`}>{w.success > p.success ? "▲" : "▼"} {Math.abs(Math.round((w.success - p.success) * 100))} pts</span>
    )}</>],
    ["Cartes découvertes", <>{w.newCards}<Delta now={w.newCards} before={p.newCards} /></>],
    ["Jours actifs", `${w.activeDays} / 7`],
    ["Meilleur jour", w.bestDay ? `${new Date(w.bestDay.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} · ${w.bestDay.reviews}` : "—"],
  ];
  return (
    <section className="surface p-4">
      <p className="mb-3 text-sm text-muted">Rapport de la semaine <span className="text-xs">(7 derniers jours, comparés aux 7 précédents)</span></p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function verdict(rate: number | null, n: number, target: number): { text: string; cls: string } {
  if (rate === null || n < 30) return { text: "Pas encore assez de révisions pour conclure (30 minimum).", cls: "text-muted" };
  if (rate >= target + 0.04) return { text: "Tu retiens mieux que l'objectif : tu peux baisser un peu la rétention visée pour réviser moins.", cls: "text-ok" };
  if (rate >= target - 0.03) return { text: "Dans l'objectif.", cls: "text-ok" };
  return { text: "Tu oublies plus que prévu : cartes revues trop tard (retard), contenu trop difficile ou rétention visée trop basse.", cls: "text-warn" };
}

/** Rétention réelle (réponses réussies sur les cartes déjà apprises) comparée à l'objectif. */
export function RetentionCard({ windows, target }: { windows: RetentionWindow[]; target: number }) {
  const w30 = windows.find((w) => w.days === 30) ?? windows[0];
  const v = verdict(w30.all.rate, w30.all.n, target);
  const ci = w30.all.rate === null ? null : wilson(Math.round(w30.all.rate * w30.all.n), w30.all.n);
  const tone = (rate: number | null, n: number) => (rate === null || n < 10 ? "" : rate >= target - 0.03 ? "text-ok" : rate >= target - 0.08 ? "text-warn" : "text-bad");
  return (
    <section className="surface p-4">
      <p className="mb-3 text-sm text-muted">Rétention réelle <span className="text-xs">(cartes déjà apprises) · objectif {Math.round(target * 100)} %</span></p>
      <div className="grid grid-cols-3 gap-3 text-center">
        {windows.map((w) => (
          <div key={w.days}>
            <p className={`text-2xl font-bold ${tone(w.all.rate, w.all.n)}`}>{pct(w.all.rate)}</p>
            <p className="text-xs text-muted">{w.days} jours · {w.all.n} rév.</p>
            <p className="mt-1 text-xs text-muted">anciennes : {w.mature.n >= 5 ? pct(w.mature.rate) : "—"}</p>
          </div>
        ))}
      </div>
      <p className={`mt-3 text-sm ${v.cls}`}>{v.text}</p>
      {ci && <p className="mt-1 text-xs text-muted tabular-nums">Sur 30 jours, l’incertitude est de ± {Math.round(((ci.hi - ci.lo) / 2) * 100)} points : la vraie valeur est entre {pct(ci.lo)} et {pct(ci.hi)} (95 % de confiance).</p>}
      <p className="mt-1 text-xs text-muted">« Anciennes » : cartes dont l’intervalle dépasse 21 jours (comptées depuis cette version de l’app).</p>
    </section>
  );
}

/** Temps passé par matière. */
export function SubjectTimeCard({ week, month }: { week: SubjectTime[]; month: SubjectTime[] }) {
  const [days, setDays] = useState<7 | 30>(7);
  const list = (days === 7 ? week : month).slice(0, 8);
  const total = list.reduce((s, x) => s + x.ms, 0);
  const max = Math.max(1, ...list.map((x) => x.ms));
  return (
    <section className="surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted">Temps par matière</p>
        <div className="flex gap-1 text-xs">
          {([7, 30] as const).map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`min-h-11 min-w-11 rounded-full border px-3.5 ${days === d ? "border-accent bg-accent text-on-solid" : "border-border"}`}>{d} j</button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-muted">Aucune révision sur cette période.</p>
      ) : (
        <ul className="space-y-2.5">
          {list.map((x) => (
            <li key={x.subject}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate font-medium">{subjectLabel(x.subject)}</span>
                <span className="shrink-0 text-muted">{formatDuration(x.ms)} · {Math.round((x.ms / total) * 100)} %</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
                <div className="h-full bg-accent" style={{ width: `${(x.ms / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Confiance annoncée avant la réponse contre réussite réelle : montre quand on se surestime. */
export function ConfidenceCard({ cal }: { cal: Calibration }) {
  if (cal.sure.n + cal.unsure.n === 0) return null;
  const v =
    cal.sure.n < 20 || cal.sure.rate === null
      ? { text: "Pas encore assez de réponses avec confiance pour conclure (20 « Je sais » minimum).", cls: "text-muted" }
      : cal.sure.rate < 0.85
        ? { text: "Tu te trompes encore trop souvent quand tu dis « Je sais » : avant de retourner une carte, dis ou écris la réponse en entier.", cls: "text-warn" }
        : { text: "Ta confiance est fiable : quand tu dis « Je sais », c'est vrai.", cls: "text-ok" };
  const rows: [string, string][] = [
    ["Quand tu dis « Je sais »", `${pct(cal.sure.rate)} de réussite · ${cal.sure.n}`],
    ["Quand tu hésites", `${pct(cal.unsure.rate)} de réussite · ${cal.unsure.n}`],
    ["« Je sais » suivi d'un oubli", `${cal.overconfident}`],
  ];
  return (
    <section className="surface p-4">
      <p className="mb-3 text-sm text-muted">Confiance avant la réponse <span className="text-xs">(30 derniers jours, cartes déjà vues)</span></p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className={`mt-3 text-sm ${v.cls}`}>{v.text}</p>
    </section>
  );
}
