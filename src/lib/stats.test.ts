import { describe, expect, it } from "vitest";
import { Rating, State } from "ts-fsrs";
import { deltaPercent, formatDuration, retentionWindows, timeBySubject, weeklyReport, type ReviewPoint } from "./stats";

const DAY = 86_400_000;
const NOW = new Date(2026, 9, 14, 8, 0).getTime(); // mercredi 14 octobre 2026, 8 h
const at = (daysAgo: number, hour = 7) => new Date(2026, 9, 14 - daysAgo, hour).getTime();

let n = 0;
const pt = (daysAgo: number, rating: number, extra: Partial<ReviewPoint> = {}): ReviewPoint => ({ t: at(daysAgo), rating, ms: 10_000, state: State.Review, ivl: 5, cardId: `c${n++}`, ...extra });

describe("retentionWindows", () => {
  const points = [
    // aujourd'hui et hier : 3 réussies sur 4 (cartes apprises), dont 1 ancienne ratée
    pt(0, Rating.Good), pt(0, Rating.Easy), pt(1, Rating.Again, { ivl: 40 }), pt(1, Rating.Good, { ivl: 40 }),
    // il y a 20 jours : 1 réussie sur 2
    pt(20, Rating.Hard), pt(20, Rating.Again),
    // il y a 60 jours
    pt(60, Rating.Good),
    // ne comptent pas : nouvelles cartes, anciennes entrées sans état
    pt(0, Rating.Again, { state: State.New }), pt(1, Rating.Again, { state: undefined }),
  ];
  const [w7, w30, w90] = retentionWindows(points, NOW);

  it("ne compte que les révisions de cartes déjà apprises", () => {
    expect(w7.all).toEqual({ n: 4, rate: 0.75 });
  });
  it("fenêtres de 7, 30 et 90 jours", () => {
    expect(w30.all).toEqual({ n: 6, rate: 4 / 6 });
    expect(w90.all).toEqual({ n: 7, rate: 5 / 7 });
  });
  it("isole les cartes anciennes (intervalle ≥ 21 jours)", () => {
    expect(w7.mature).toEqual({ n: 2, rate: 0.5 });
    expect(w30.mature.n).toBe(2);
  });
  it("sans révision : taux nul, pas de division par zéro", () => {
    expect(retentionWindows([], NOW)[0].all).toEqual({ n: 0, rate: null });
  });
});

describe("timeBySubject", () => {
  const subjects: Record<string, string> = { a: "École::Maths", b: "École::Maths", c: "École::PC", d: "Perso::Python" };
  const points = [
    pt(0, 3, { cardId: "a", ms: 30_000 }), pt(1, 3, { cardId: "b", ms: 20_000 }), pt(2, 3, { cardId: "c", ms: 90_000 }),
    pt(40, 3, { cardId: "d", ms: 999_000 }), pt(0, 3, { cardId: "zzz", ms: 5_000 }),
  ];
  it("additionne le temps par matière, du plus long au plus court, sur la fenêtre demandée", () => {
    expect(timeBySubject(points, (id) => subjects[id], NOW, 7)).toEqual([
      { subject: "École::PC", ms: 90_000, reviews: 1 },
      { subject: "École::Maths", ms: 50_000, reviews: 2 },
      { subject: "Autre", ms: 5_000, reviews: 1 },
    ]);
    expect(timeBySubject(points, (id) => subjects[id], NOW, 60)[0].subject).toBe("Perso::Python");
  });
});

describe("weeklyReport", () => {
  const points = [
    // cette semaine (du 8 au 14 octobre) : 3 jours actifs
    pt(0, 3), pt(0, 3), pt(0, 1), pt(2, 3), pt(2, 3, { state: State.New }), pt(6, 3),
    // semaine d'avant (du 1er au 7 octobre)
    pt(7, 1), pt(8, 3), pt(13, 3, { state: State.New }),
    // trop ancien
    pt(14, 3),
  ];
  const r = weeklyReport(points, NOW);

  it("résume la semaine en cours", () => {
    expect(r.thisWeek.reviews).toBe(6);
    expect(r.thisWeek.activeDays).toBe(3);
    expect(r.thisWeek.success).toBeCloseTo(5 / 6);
    expect(r.thisWeek.newCards).toBe(1);
    expect(r.thisWeek.ms).toBe(60_000);
    expect(r.thisWeek.bestDay).toEqual({ date: new Date(2026, 9, 14).getTime(), reviews: 3 });
  });
  it("résume la semaine précédente, sans déborder", () => {
    expect(r.lastWeek.reviews).toBe(3);
    expect(r.lastWeek.activeDays).toBe(3);
    expect(r.lastWeek.newCards).toBe(1);
  });
  it("semaine vide", () => {
    expect(weeklyReport([], NOW).thisWeek).toMatchObject({ reviews: 0, success: null, bestDay: null, activeDays: 0 });
  });
});

describe("utilitaires", () => {
  it("deltaPercent", () => {
    expect(deltaPercent(60, 50)).toBe(20);
    expect(deltaPercent(40, 50)).toBe(-20);
    expect(deltaPercent(5, 0)).toBeNull();
  });
  it("formatDuration", () => {
    expect(formatDuration(25 * 60_000)).toBe("25 min");
    expect(formatDuration(95 * 60_000)).toBe("1 h 35");
    expect(formatDuration(DAY / 24)).toBe("1 h 00");
  });
});

describe("cartes de contrôle", () => {
  it("sont exclues de la rétention réelle (tirées hors planning, elles la gonfleraient)", () => {
    const points = [pt(0, Rating.Again), pt(0, Rating.Good), pt(1, Rating.Good, { probe: true }), pt(1, Rating.Good, { probe: true }), pt(2, Rating.Good, { probe: true })];
    const [w7] = retentionWindows(points, NOW);
    expect(w7.all).toEqual({ n: 2, rate: 0.5 });
  });
});
