import { describe, expect, it } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import type { CardRec, Deck } from "./db";
import { clampRetention, effectiveRetention } from "./retention";
import { previewIntervals } from "./scheduler";

const deck = (id: string, name: string, retention?: number): Deck => ({ id, name, createdAt: new Date(2026, 0, 1), retention });

describe("effectiveRetention", () => {
  const decks = [
    deck("1", "École"),
    deck("2", "École::Maths", 0.95),
    deck("3", "École::Maths::Ch1"),
    deck("4", "École::Maths::Ch2", 0.85),
    deck("5", "École::PC"),
    deck("6", "Perso", 0.5), // hors bornes : ignorée
  ];
  const r = effectiveRetention(decks, 0.9);

  it("un dossier hérite du plus proche parent, sa propre valeur l'emporte, sinon le réglage général", () => {
    expect(r.get("1")).toBe(0.9);
    expect(r.get("2")).toBe(0.95);
    expect(r.get("3")).toBe(0.95);
    expect(r.get("4")).toBe(0.85);
    expect(r.get("5")).toBe(0.9);
  });

  it("ignore une valeur hors bornes", () => {
    expect(r.get("6")).toBe(0.9);
  });

  it("clampRetention reste entre 80 % et 97 %", () => {
    expect(clampRetention(0.5)).toBe(0.8);
    expect(clampRetention(0.999)).toBe(0.97);
    expect(clampRetention(0.934)).toBe(0.93);
  });
});

describe("la rétention change les intervalles proposés", () => {
  it("plus la rétention visée est haute, plus l'intervalle est court", () => {
    const NOW = new Date(2026, 9, 5, 7);
    const base = createEmptyCard(NOW);
    const card = {
      id: "c", noteId: "n", deckId: "d", ord: 0, createdAt: NOW, due: NOW,
      fsrs: { ...base, state: State.Review, reps: 6, stability: 40, difficulty: 5, scheduled_days: 40, last_review: new Date(NOW.getTime() - 40 * 86_400_000), due: NOW },
    } as CardRec;
    const days = (retention: number) => Number(previewIntervals(card, NOW, retention)[3].replace(/[^\d.]/g, ""));
    expect(days(0.85)).toBeGreaterThan(days(0.9));
    expect(days(0.9)).toBeGreaterThan(days(0.95));
  });
});
