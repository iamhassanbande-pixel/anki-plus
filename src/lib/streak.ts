// Régularité : série de jours, objectif de la semaine, coût de l'oubli. Fonctions pures + un chargeur de l'historique.

import { db } from "./db";

const DAY = 86_400_000;

/** Clé d'un jour local (le mois commence à 0, comme `Date`). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const addDays = (d: Date, n: number) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};

/**
 * Série en cours : jours consécutifs avec au moins une révision, jusqu'à aujourd'hui.
 * Aujourd'hui ne casse pas la série tant qu'il n'est pas fini : on compte alors à partir d'hier.
 */
export function currentStreak(days: ReadonlySet<string>, today: Date): number {
  let cursor = new Date(today);
  if (!days.has(dayKey(cursor))) cursor = addDays(cursor, -1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** Jours actifs de la semaine en cours (du lundi à aujourd'hui) et nombre de jours déjà passés. */
export function weekProgress(days: ReadonlySet<string>, today: Date): { active: number; elapsed: number } {
  const elapsed = ((today.getDay() + 6) % 7) + 1; // lundi = 1 … dimanche = 7
  let active = 0;
  for (let i = 0; i < elapsed; i++) if (days.has(dayKey(addDays(today, -i)))) active++;
  return { active, elapsed };
}

/** Jours qu'il reste (aujourd'hui compris) pour atteindre l'objectif de la semaine ; négatif impossible. */
export function weekGoalGap(goal: number, p: { active: number; elapsed: number }): { missing: number; daysLeft: number; reachable: boolean } {
  const missing = Math.max(0, goal - p.active);
  const daysLeft = 7 - p.elapsed + 1;
  return { missing, daysLeft, reachable: missing <= daysLeft };
}

/** Jours (clés) avec au moins une révision depuis `since`. */
export async function loadActiveDays(since: Date): Promise<Set<string>> {
  const days = new Set<string>();
  await db.reviews.where("reviewedAt").aboveOrEqual(since).each((r) => {
    days.add(dayKey(r.reviewedAt));
  });
  return days;
}

/** Dernière milliseconde de demain (ms). */
export const endOfTomorrow = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2).getTime() - 1;

/** Nombre de jours entiers depuis `ms`, arrondi à l'inférieur. */
export const daysSince = (ms: number, now = Date.now()) => Math.floor((now - ms) / DAY);

/** Séries qu'on fête (en jours). */
export const STREAK_MILESTONES = [7, 14, 30, 60, 100, 200, 365] as const;

/** Le palier atteint exactement par cette série, sinon null. */
export const milestoneFor = (streak: number): number | null => (STREAK_MILESTONES as readonly number[]).includes(streak) ? streak : null;
