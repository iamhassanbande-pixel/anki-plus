import { describe, expect, it } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import type { CardRec, Deck } from "./db";
import { buildTree, visibleRows } from "./folders";
import { emptyHealth, healthByDeck, type Health } from "./health";
import { backupReminder } from "./transfer";

const deck = (id: string, name: string): Deck => ({ id, name, createdAt: new Date() });
const h = (p: Partial<Health>): Health => ({ ...emptyHealth(), ...p });

describe("buildTree", () => {
  const decks = [deck("1", "École"), deck("2", "École::Maths"), deck("3", "École::Maths::Chapitre 10"), deck("4", "École::Maths::Chapitre 2"), deck("5", "Perso::Python")];
  const health = new Map([
    ["3", h({ total: 10, due: 4, fragile: 2 })],
    ["4", h({ total: 5, due: 1, suspended: 1 })],
    ["5", h({ total: 7, due: 2 })],
  ]);
  const tree = buildTree(decks, health);

  it("groupe par dossier, tri naturel, parents implicites créés", () => {
    expect(tree.map((n) => n.name)).toEqual(["École", "Perso"]);
    const maths = tree[0].children[0];
    expect(maths.children.map((n) => n.name)).toEqual(["Chapitre 2", "Chapitre 10"]);
    expect(tree[1].deck).toBeUndefined();
  });

  it("agrège tous les compteurs sur les parents", () => {
    expect(tree[0].stats).toMatchObject({ total: 15, due: 5, fragile: 2, suspended: 1 });
    expect(tree[0].children[0].stats).toMatchObject({ total: 15, due: 5 });
    expect(tree[1].stats).toMatchObject({ total: 7, due: 2 });
  });

  it("n'affiche que les dossiers dépliés", () => {
    expect(visibleRows(tree, new Set()).map((n) => n.path)).toEqual(["École", "Perso"]);
    expect(visibleRows(tree, new Set(["École", "École::Maths"])).map((n) => n.depth)).toEqual([0, 1, 2, 2, 0]);
  });
});

describe("healthByDeck", () => {
  const NOW = new Date("2026-10-05T07:00:00");
  const card = (over: Partial<Omit<CardRec, "fsrs">> & { fsrs?: Record<string, unknown> }): CardRec => {
    const fsrs = { ...createEmptyCard(NOW), ...over.fsrs } as CardRec["fsrs"];
    return { id: "c1", noteId: "n1", deckId: "d1", ord: 0, createdAt: NOW, due: fsrs.due, ...over, fsrs } as CardRec;
  };
  const review = (stab: number, ago: number, extra: Record<string, unknown> = {}) => ({
    state: State.Review,
    reps: 4,
    stability: stab,
    scheduled_days: Math.round(stab),
    difficulty: 5,
    last_review: new Date(NOW.getTime() - ago * 86_400_000),
    due: new Date(NOW.getTime() - 1000),
    ...extra,
  });

  it("classe les cartes et met les suspendues de côté", () => {
    const cards = [
      card({}), // nouvelle
      card({ fsrs: review(40, 1, { due: new Date(NOW.getTime() + 86_400_000) }) }), // mûre, pas due
      card({ fsrs: review(5, 3) }), // jeune, due
      card({ fsrs: { ...review(2, 10, { difficulty: 9, lapses: 3 }), state: State.Relearning } as never, lastRating: 1 }), // fragile en réapprentissage
      card({ suspended: true, fsrs: review(40, 1) }),
    ];
    const out = healthByDeck(cards, NOW).get("d1")!;
    expect(out).toMatchObject({ total: 4, fresh: 1, mature: 1, young: 1, learning: 1, suspended: 1, seen: 3, due: 2 });
    expect(out.fragile).toBeGreaterThanOrEqual(1);
  });
});

describe("backupReminder", () => {
  const now = new Date("2026-10-10T08:00:00Z");
  it("ne dérange pas tant qu'il y a peu de cartes", () => {
    expect(backupReminder({}, 5, now)).toBeNull();
  });
  it("rappelle si jamais sauvegardé, ou après 7 jours", () => {
    expect(backupReminder({}, 50, now)).toEqual({ days: null });
    expect(backupReminder({ lastAt: "2026-10-01T08:00:00Z" }, 50, now)).toEqual({ days: 9 });
    expect(backupReminder({ lastAt: "2026-10-08T08:00:00Z" }, 50, now)).toBeNull();
  });
  it("respecte « plus tard »", () => {
    expect(backupReminder({ snoozedUntil: "2026-10-11T00:00:00Z" }, 50, now)).toBeNull();
    expect(backupReminder({ snoozedUntil: "2026-10-09T00:00:00Z" }, 50, now)).toEqual({ days: null });
  });
});
