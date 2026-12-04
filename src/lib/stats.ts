// Statistiques calculées à partir de l'historique de révisions (fonctions pures).

import { Rating, State } from "ts-fsrs";

/** Une révision, réduite à ce dont les statistiques ont besoin. */
export interface ReviewPoint {
  /** Instant de la réponse (ms). */
  t: number;
  rating: number;
  /** Durée passée sur la carte (ms). */
  ms: number;
  /** État FSRS de la carte avant la réponse (absent des anciennes entrées). */
  state?: number;
  /** Intervalle (jours) de la carte avant la réponse ; absent des anciennes entrées. */
  ivl?: number;
  /** Confiance annoncée avant la réponse (absente des anciennes entrées). */
  conf?: "sure" | "unsure";
  /** Carte de contrôle (hors planning) : exclue de la rétention réelle, qu'elle fausserait (cartes plus faciles que celles qui sont dues). */
  probe?: boolean;
  cardId: string;
}

const DAY = 86_400_000;

/** Une carte « ancienne » (mûre) a un intervalle d'au moins 21 jours. */
export const MATURE_IVL_DAYS = 21;

export const startOfDayMs = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export interface Rate {
  /** Nombre de révisions comptées. */
  n: number;
  /** Part de réponses réussies (tout sauf « À revoir »), 0–1 ; null sans révision. */
  rate: number | null;
}

const rateOf = (points: ReviewPoint[]): Rate => ({
  n: points.length,
  rate: points.length ? points.filter((p) => p.rating !== Rating.Again).length / points.length : null,
});

export interface RetentionWindow {
  days: number;
  /** Toutes les révisions de cartes déjà apprises (état « révision »). */
  all: Rate;
  /** Seulement les cartes anciennes (intervalle ≥ 21 jours). */
  mature: Rate;
}

/**
 * Rétention réelle : parmi les révisions de cartes déjà apprises, quelle part est réussie ?
 * À comparer à la rétention visée : en dessous, on oublie plus que prévu.
 */
export function retentionWindows(points: ReviewPoint[], now: number, windows = [7, 30, 90]): RetentionWindow[] {
  const today = startOfDayMs(now);
  return windows.map((days) => {
    const since = today - (days - 1) * DAY;
    const learned = points.filter((p) => p.t >= since && p.state === State.Review && !p.probe);
    return { days, all: rateOf(learned), mature: rateOf(learned.filter((p) => (p.ivl ?? 0) >= MATURE_IVL_DAYS)) };
  });
}

export interface Calibration {
  /** Réponses précédées de « Je sais ». */
  sure: Rate;
  /** Réponses précédées de « Pas sûr ». */
  unsure: Rate;
  /** « Je sais » suivi d'un oubli : les vraies lacunes, celles qu'on ne soupçonne pas. */
  overconfident: number;
}

/** Confiance annoncée contre réussite réelle, sur les `days` derniers jours (cartes déjà vues seulement). */
export function calibration(points: ReviewPoint[], now: number, days = 30): Calibration {
  const since = startOfDayMs(now) - (days - 1) * DAY;
  const used = points.filter((p) => p.conf && p.t >= since && p.state !== State.New);
  const sure = used.filter((p) => p.conf === "sure");
  return {
    sure: rateOf(sure),
    unsure: rateOf(used.filter((p) => p.conf === "unsure")),
    overconfident: sure.filter((p) => p.rating === Rating.Again).length,
  };
}

export interface SubjectTime {
  subject: string;
  ms: number;
  reviews: number;
}

/** Temps passé par matière sur les `days` derniers jours, du plus long au plus court. */
export function timeBySubject(points: ReviewPoint[], subjectOfCard: (cardId: string) => string | undefined, now: number, days: number): SubjectTime[] {
  const since = startOfDayMs(now) - (days - 1) * DAY;
  const map = new Map<string, SubjectTime>();
  for (const p of points) {
    if (p.t < since) continue;
    const subject = subjectOfCard(p.cardId) ?? "Autre";
    const e = map.get(subject) ?? { subject, ms: 0, reviews: 0 };
    e.ms += p.ms;
    e.reviews++;
    map.set(subject, e);
  }
  return [...map.values()].sort((a, b) => b.ms - a.ms);
}

export interface WeekSummary {
  reviews: number;
  ms: number;
  /** Part de réponses réussies, toutes révisions confondues. */
  success: number | null;
  /** Cartes découvertes (première réponse). */
  newCards: number;
  /** Jours avec au moins une révision (sur 7). */
  activeDays: number;
  /** Jour le plus chargé. */
  bestDay: { date: number; reviews: number } | null;
}

export interface WeeklyReport {
  thisWeek: WeekSummary;
  lastWeek: WeekSummary;
}

function summarize(points: ReviewPoint[]): WeekSummary {
  const perDay = new Map<number, number>();
  for (const p of points) perDay.set(startOfDayMs(p.t), (perDay.get(startOfDayMs(p.t)) ?? 0) + 1);
  let best: WeekSummary["bestDay"] = null;
  for (const [date, reviews] of perDay) if (!best || reviews > best.reviews) best = { date, reviews };
  return {
    reviews: points.length,
    ms: points.reduce((s, p) => s + p.ms, 0),
    success: points.length ? points.filter((p) => p.rating !== Rating.Again).length / points.length : null,
    newCards: points.filter((p) => p.state === State.New).length,
    activeDays: perDay.size,
    bestDay: best,
  };
}

/** Les 7 derniers jours (aujourd'hui compris) comparés aux 7 d'avant. */
export function weeklyReport(points: ReviewPoint[], now: number): WeeklyReport {
  const today = startOfDayMs(now);
  const thisStart = today - 6 * DAY;
  const lastStart = thisStart - 7 * DAY;
  return {
    thisWeek: summarize(points.filter((p) => p.t >= thisStart)),
    lastWeek: summarize(points.filter((p) => p.t >= lastStart && p.t < thisStart)),
  };
}

/** Écart relatif « +12 % » ; null s'il n'y a pas de base de comparaison. */
export function deltaPercent(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}
