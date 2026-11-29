import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { currentStreak, dayKey, daysSince, endOfTomorrow, loadActiveDays, weekGoalGap, weekProgress } from "./streak";

// mercredi 14 octobre 2026
const TODAY = new Date(2026, 9, 14, 8, 0);
const day = (daysAgo: number) => dayKey(new Date(2026, 9, 14 - daysAgo, 12));
const set = (...ago: number[]) => new Set(ago.map(day));

describe("currentStreak", () => {
  it("compte les jours consécutifs, aujourd'hui compris", () => {
    expect(currentStreak(set(0, 1, 2), TODAY)).toBe(3);
  });
  it("aujourd'hui pas encore fait : la série d'hier reste vivante", () => {
    expect(currentStreak(set(1, 2, 3, 4), TODAY)).toBe(4);
  });
  it("un jour manqué (avant-hier sans hier) casse la série", () => {
    expect(currentStreak(set(2, 3, 4), TODAY)).toBe(0);
  });
  it("s'arrête au premier trou", () => {
    expect(currentStreak(set(0, 1, 3, 4), TODAY)).toBe(2);
  });
  it("aucune révision : 0", () => {
    expect(currentStreak(new Set(), TODAY)).toBe(0);
  });
  it("traverse un changement de mois", () => {
    const first = new Date(2026, 10, 2, 9); // 2 novembre
    const days = new Set([dayKey(new Date(2026, 10, 2)), dayKey(new Date(2026, 10, 1)), dayKey(new Date(2026, 9, 31))]);
    expect(currentStreak(days, first)).toBe(3);
  });
});

describe("weekProgress", () => {
  it("la semaine commence le lundi", () => {
    // mercredi : lundi (2), mardi (1), mercredi (0) comptent ; dimanche dernier (3) non
    expect(weekProgress(set(0, 1, 2, 3), TODAY)).toEqual({ active: 3, elapsed: 3 });
  });
  it("un lundi, seul lundi est écoulé", () => {
    const monday = new Date(2026, 9, 12, 8);
    expect(weekProgress(new Set([dayKey(new Date(2026, 9, 11))]), monday)).toEqual({ active: 0, elapsed: 1 });
  });
  it("le dimanche, toute la semaine est écoulée", () => {
    const sunday = new Date(2026, 9, 18, 20);
    expect(weekProgress(new Set([dayKey(sunday)]), sunday)).toEqual({ active: 1, elapsed: 7 });
  });
});

describe("weekGoalGap", () => {
  it("objectif atteignable : il manque 2 jours, 5 restent", () => {
    expect(weekGoalGap(5, { active: 3, elapsed: 3 })).toEqual({ missing: 2, daysLeft: 5, reachable: true });
  });
  it("objectif déjà atteint", () => {
    expect(weekGoalGap(5, { active: 5, elapsed: 5 }).missing).toBe(0);
  });
  it("objectif hors de portée cette semaine", () => {
    expect(weekGoalGap(5, { active: 1, elapsed: 6 })).toEqual({ missing: 4, daysLeft: 2, reachable: false });
  });
});

describe("loadActiveDays", () => {
  beforeEach(async () => {
    await db.open();
    await db.reviews.clear();
  });
  it("regroupe les révisions par jour local, sans compter les plus anciennes que `since`", async () => {
    const rev = (id: string, d: Date) => ({ id, cardId: "c", reviewedAt: d, rating: 3, state: 2, durationMs: 1000 }) as never;
    await db.reviews.bulkAdd([
      rev("a", new Date(2026, 9, 14, 7)),
      rev("b", new Date(2026, 9, 14, 21)),
      rev("c", new Date(2026, 9, 12, 7)),
      rev("d", new Date(2026, 8, 1, 7)),
    ]);
    const days = await loadActiveDays(new Date(2026, 9, 1));
    expect([...days].sort()).toEqual([dayKey(new Date(2026, 9, 12)), dayKey(new Date(2026, 9, 14))].sort());
  });
});

describe("dates", () => {
  it("endOfTomorrow : dernière milliseconde de demain", () => {
    expect(new Date(endOfTomorrow(TODAY))).toEqual(new Date(2026, 9, 15, 23, 59, 59, 999));
  });
  it("daysSince arrondit à l'inférieur", () => {
    expect(daysSince(0, 3 * 86_400_000 + 5000)).toBe(3);
  });
});
