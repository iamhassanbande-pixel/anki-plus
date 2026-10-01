import { describe, expect, it } from "vitest";
import type { Deck } from "./db";
import { buildTree, visibleRows } from "./folders";

const deck = (id: number, name: string): Deck => ({ id, name, createdAt: new Date() });

describe("buildTree", () => {
  const decks = [deck(1, "École"), deck(2, "École::Maths"), deck(3, "École::Maths::Chapitre 10"), deck(4, "École::Maths::Chapitre 2"), deck(5, "Perso::Python")];
  const counts = new Map([
    [3, { total: 10, due: 4 }],
    [4, { total: 5, due: 1 }],
    [5, { total: 7, due: 2 }],
  ]);
  const tree = buildTree(decks, counts);

  it("groupe par dossier, tri naturel, parents implicites créés", () => {
    expect(tree.map((n) => n.name)).toEqual(["École", "Perso"]);
    const maths = tree[0].children[0];
    expect(maths.children.map((n) => n.name)).toEqual(["Chapitre 2", "Chapitre 10"]);
    expect(tree[1].deck).toBeUndefined();
  });

  it("agrège les compteurs sur les parents", () => {
    expect(tree[0]).toMatchObject({ total: 15, due: 5 });
    expect(tree[0].children[0]).toMatchObject({ total: 15, due: 5 });
    expect(tree[1]).toMatchObject({ total: 7, due: 2 });
  });

  it("n'affiche que les dossiers dépliés", () => {
    expect(visibleRows(tree, new Set()).map((n) => n.path)).toEqual(["École", "Perso"]);
    expect(visibleRows(tree, new Set(["École", "École::Maths"])).map((n) => n.depth)).toEqual([0, 1, 2, 2, 0]);
  });
});
