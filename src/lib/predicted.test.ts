import "fake-indexeddb/auto";
import { createEmptyCard, Rating } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { db, type CardRec } from "./db";
import { predictedRecall, reviewCard, State } from "./scheduler";

const DAY = 86_400_000;
const NOW = new Date(2026, 9, 5, 9, 0);

function reviewCardRec(id: string, o: { daysAgo: number; state?: number }): CardRec {
  const f = createEmptyCard(new Date(NOW.getTime() - 40 * DAY));
  Object.assign(f, { state: o.state ?? State.Review, stability: 12, difficulty: 5, scheduled_days: 10, reps: 5, last_review: new Date(NOW.getTime() - o.daysAgo * DAY) });
  return { id, noteId: `n-${id}`, deckId: "d", ord: 0, createdAt: new Date(2026, 0, 1), due: new Date(NOW.getTime() + DAY), fsrs: f };
}

describe("probabilité prédite", () => {
  it("n'existe que pour une carte en révision, revue au moins un jour plus tôt", () => {
    const p = predictedRecall(reviewCardRec("a", { daysAgo: 10 }), NOW);
    expect(p).toBeGreaterThan(0.5);
    expect(p).toBeLessThan(1);
    expect(predictedRecall(reviewCardRec("b", { daysAgo: 0.5 }), NOW)).toBeUndefined();
    expect(predictedRecall(reviewCardRec("c", { daysAgo: 10, state: State.Learning }), NOW)).toBeUndefined();
    expect(predictedRecall({ ...reviewCardRec("d", { daysAgo: 10 }), fsrs: createEmptyCard(NOW) }, NOW)).toBeUndefined();
  });

  it("plus la carte est ancienne, plus la probabilité baisse", () => {
    const a = predictedRecall(reviewCardRec("a", { daysAgo: 5 }), NOW)!;
    const b = predictedRecall(reviewCardRec("b", { daysAgo: 40 }), NOW)!;
    expect(b).toBeLessThan(a);
  });

  it("arrondie à 4 décimales", () => {
    const p = predictedRecall(reviewCardRec("a", { daysAgo: 13 }), NOW)!;
    expect(Math.round(p * 10_000) / 10_000).toBe(p);
  });
});

describe("reviewCard enregistre la prédiction", () => {
  it("r et sonde sont écrits dans l'historique ; pas de r pour une carte nouvelle", async () => {
    const old = reviewCardRec("old", { daysAgo: Math.round((Date.now() - NOW.getTime()) / DAY) + 10 });
    await db.cards.add(old);
    const { reviewId } = await reviewCard(old, Rating.Good, 5000, 0.9, "sure", { probe: true });
    const rec = (await db.reviews.get(reviewId))!;
    expect(rec.r).toBeGreaterThan(0.3);
    expect(rec.r).toBeLessThan(1);
    expect(rec.probe).toBe(true);
    expect(rec.conf).toBe("sure");

    const fresh: CardRec = { ...old, id: "fresh", fsrs: createEmptyCard(new Date()) };
    await db.cards.add(fresh);
    const second = (await db.reviews.get((await reviewCard(fresh, Rating.Good, 5000)).reviewId))!;
    expect("r" in second).toBe(false);
    expect("probe" in second).toBe(false);
  });
});
