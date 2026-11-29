import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { Rating, State } from "ts-fsrs";
import { createNote, db, ensureDeckPath } from "./db";
import { reviewCard } from "./scheduler";
import { calibration, type ReviewPoint } from "./stats";

beforeEach(async () => {
  await db.open();
  for (const t of [db.decks, db.notes, db.cards, db.reviews, db.images, db.settings, db.tombstones]) await t.clear();
});

async function oneCard() {
  const deckId = await ensureDeckPath("Test");
  await createNote({ deckId, type: "basic", front: "q", back: "r", tags: [], mathematica: false });
  const [card] = await db.cards.toArray();
  return card;
}

describe("reviewCard : confiance", () => {
  it("enregistre la confiance annoncée dans l'historique", async () => {
    const card = await oneCard();
    await reviewCard(card, Rating.Good, 4000, 0.9, "sure");
    expect((await db.reviews.toArray())[0].conf).toBe("sure");
  });
  it("sans confiance : aucun champ `conf` (anciennes entrées inchangées)", async () => {
    const card = await oneCard();
    await reviewCard(card, Rating.Good, 4000, 0.9);
    const rec = (await db.reviews.toArray())[0];
    expect("conf" in rec).toBe(false);
  });
});

const NOW = new Date(2026, 9, 14, 8).getTime();
const at = (daysAgo: number) => new Date(2026, 9, 14 - daysAgo, 7).getTime();
let n = 0;
const pt = (conf: "sure" | "unsure" | undefined, rating: number, extra: Partial<ReviewPoint> = {}): ReviewPoint => ({ t: at(1), rating, ms: 5000, state: State.Review, ivl: 5, cardId: `c${n++}`, conf, ...extra });

describe("calibration", () => {
  const points = [
    pt("sure", Rating.Good), pt("sure", Rating.Easy), pt("sure", Rating.Again), pt("sure", Rating.Good),
    pt("unsure", Rating.Again), pt("unsure", Rating.Hard),
    pt(undefined, Rating.Again), // sans confiance : ignorée
    pt("sure", Rating.Again, { state: State.New }), // nouvelle carte : ignorée
    pt("sure", Rating.Again, { t: at(40) }), // hors fenêtre de 30 jours
  ];
  const cal = calibration(points, NOW);

  it("réussite quand on dit « Je sais »", () => {
    expect(cal.sure).toEqual({ n: 4, rate: 3 / 4 });
  });
  it("réussite quand on hésite", () => {
    expect(cal.unsure).toEqual({ n: 2, rate: 1 / 2 });
  });
  it("compte les « Je sais » suivis d'un oubli", () => {
    expect(cal.overconfident).toBe(1);
  });
  it("sans données : tout à zéro", () => {
    expect(calibration([], NOW)).toEqual({ sure: { n: 0, rate: null }, unsure: { n: 0, rate: null }, overconfident: 0 });
  });
});
