import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createNote,
  db,
  deleteNotes,
  duplicateDeckGroups,
  ensureDeckPath,
  mergeDuplicateDecks,
  mergeFolders,
  moveFolder,
  moveNotes,
  moveTargets,
  noteFlags,
  searchNotes,
  setExamDate,
  setNotesSuspended,
  updateNoteTags,
} from "./db";

const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const names = async () => (await db.decks.toArray()).map((d) => d.name).sort();
const add = (deckId: string, front: string, extra: Partial<{ back: string; tags: string[]; type: "basic" | "reversed" }> = {}) =>
  createNote({ deckId, type: extra.type ?? "basic", front, back: extra.back ?? "r", tags: extra.tags ?? [], mathematica: false });

beforeEach(async () => {
  await db.open();
  for (const t of [db.decks, db.notes, db.cards, db.reviews, db.images, db.settings, db.tombstones]) await t.clear();
});

describe("déplacer un dossier", () => {
  it("déplace le dossier et ses sous-dossiers, le contenu suit", async () => {
    await ensureDeckPath("École::Maths::Ch1");
    await ensureDeckPath("Perso");
    const ch1 = await ensureDeckPath("École::Maths::Ch1");
    await add(ch1, "q1");
    await moveFolder("École::Maths", "Perso");
    expect(await names()).toEqual(["Perso", "Perso::Maths", "Perso::Maths::Ch1", "École"]);
    const deck = await db.decks.get(ch1);
    expect(deck?.name).toBe("Perso::Maths::Ch1"); // même dossier, nouveau chemin
    expect((await db.notes.toArray())[0].deckId).toBe(ch1);
  });

  it("à la racine", async () => {
    await ensureDeckPath("École::Maths");
    await moveFolder("École::Maths", "");
    expect(await names()).toEqual(["Maths", "École"]);
  });

  it("déplace aussi un dossier de la racine (son nom reste intact)", async () => {
    await ensureDeckPath("Chapitre 2");
    await ensureDeckPath("École::Maths");
    await moveFolder("Chapitre 2", "École::Maths");
    expect(await names()).toEqual(["École", "École::Maths", "École::Maths::Chapitre 2"]);
    await moveFolder("École::Maths::Chapitre 2", "");
    expect(await names()).toEqual(["Chapitre 2", "École", "École::Maths"]);
  });

  it("refuse un dossier dans lui-même et signale un nom déjà pris", async () => {
    await ensureDeckPath("A::B");
    await ensureDeckPath("C::B");
    await expect(moveFolder("A", "A::B")).rejects.toThrow(/dans lui-même/);
    await expect(moveFolder("A::B", "C")).rejects.toThrow(/Fusionner/);
    expect(await names()).toEqual(["A", "A::B", "C", "C::B"]); // rien n'a changé
  });

  it("moveTargets exclut le dossier, ses sous-dossiers et son parent actuel", () => {
    const all = ["A", "A::B", "A::B::C", "D", "D::E"];
    expect(moveTargets(all, "A::B")).toEqual(["D", "D::E"]);
    expect(moveTargets(all, "D")).toEqual(["A", "A::B", "A::B::C"]);
  });
});

describe("fusionner des dossiers", () => {
  it("fusionne un dossier et ses sous-dossiers dans un autre, chemins relatifs conservés", async () => {
    const aCh1 = await ensureDeckPath("Ancien::Maths::Ch1");
    const aRoot = await ensureDeckPath("Ancien::Maths");
    const nRoot = await ensureDeckPath("École::Maths");
    const nCh1 = await ensureDeckPath("École::Maths::Ch1");
    await add(aCh1, "ancien ch1");
    await add(aRoot, "ancien racine");
    await add(nCh1, "nouveau ch1");
    await add(await ensureDeckPath("Ancien::Maths::Ch2"), "ancien ch2 (dossier absent côté cible)");

    const res = await mergeFolders("Ancien::Maths", "École::Maths");
    expect(res.notes).toBe(3);
    expect(await names()).toEqual(["Ancien", "École", "École::Maths", "École::Maths::Ch1", "École::Maths::Ch2"]);
    const byDeck = async (name: string) => {
      const d = (await db.decks.toArray()).find((x) => x.name === name)!;
      return (await db.notes.where("deckId").equals(d.id).toArray()).map((n) => n.front).sort();
    };
    expect(await byDeck("École::Maths::Ch1")).toEqual(["ancien ch1", "nouveau ch1"]);
    expect(await byDeck("École::Maths")).toEqual(["ancien racine"]);
    expect(await byDeck("École::Maths::Ch2")).toEqual(["ancien ch2 (dossier absent côté cible)"]);
    expect(nRoot).toBeTruthy();
    // les cartes ont suivi leurs notes
    const cards = await db.cards.toArray();
    const known = new Set((await db.decks.toArray()).map((d) => d.id));
    expect(cards.every((c) => known.has(c.deckId))).toBe(true);
  });

  it("refuse les fusions absurdes", async () => {
    await ensureDeckPath("A::B");
    await expect(mergeFolders("A", "A")).rejects.toThrow(/différents/);
    await expect(mergeFolders("A", "A::B")).rejects.toThrow(/sous-dossiers/);
  });

  it("les dossiers en double sont fusionnés dans le plus ancien, la date d'examen est conservée", async () => {
    const t = (n: number) => new Date(2026, 0, n);
    await db.decks.bulkAdd([
      { id: "z-recent", name: "École", createdAt: t(5), examDate: "2026-12-01" },
      { id: "a-ancien", name: "École", createdAt: t(1) },
      { id: "m", name: "Perso", createdAt: t(2) },
    ]);
    await add("z-recent", "dans le doublon");
    await add("a-ancien", "dans l'original");
    expect(duplicateDeckGroups(await db.decks.toArray()).map((g) => g.map((d) => d.id))).toEqual([["a-ancien", "z-recent"]]);

    expect(await mergeDuplicateDecks()).toBe(1);
    expect((await db.decks.toArray()).map((d) => d.id).sort()).toEqual(["a-ancien", "m"]);
    expect((await db.notes.toArray()).every((n) => n.deckId === "a-ancien")).toBe(true);
    expect((await db.cards.toArray()).every((c) => c.deckId === "a-ancien")).toBe(true);
    expect((await db.decks.get("a-ancien"))?.examDate).toBe("2026-12-01");
    expect(await mergeDuplicateDecks()).toBe(0); // idempotent
    await wait();
    expect((await db.tombstones.toArray()).map((x) => x.key)).toContain("decks:z-recent");
  });
});

describe("actions groupées sur les notes", () => {
  it("déplace, tague, suspend et supprime plusieurs notes à la fois", async () => {
    const a = await ensureDeckPath("A");
    const b = await ensureDeckPath("B");
    const ids = [await add(a, "n1", { tags: ["x"] }), await add(a, "n2", { type: "reversed" }), await add(a, "n3", { tags: ["x", "y"] })];

    await moveNotes([ids[0], ids[1]], b);
    expect((await db.notes.bulkGet(ids)).map((n) => n!.deckId)).toEqual([b, b, a]);
    expect((await db.cards.where("noteId").equals(ids[1]).toArray()).every((c) => c.deckId === b)).toBe(true); // 2 cartes recto-verso

    await updateNoteTags(ids, ["nouveau", "x"], "add");
    expect((await db.notes.get(ids[0]))?.tags).toEqual(["x", "nouveau"]);
    expect((await db.notes.get(ids[1]))?.tags).toEqual(["nouveau", "x"]);
    await updateNoteTags(ids, ["x"], "remove");
    expect((await db.notes.bulkGet(ids)).map((n) => n!.tags)).toEqual([["nouveau"], ["nouveau"], ["y", "nouveau"]]);

    await setNotesSuspended([ids[1]], true);
    expect((await db.cards.where("noteId").equals(ids[1]).toArray()).every((c) => c.suspended)).toBe(true);
    expect((await noteFlags()).suspended).toEqual(new Set([ids[1]]));
    await setNotesSuspended([ids[1]], false);
    expect((await noteFlags()).suspended.size).toBe(0);

    await deleteNotes([ids[0], ids[2]]);
    await wait();
    expect(await db.notes.count()).toBe(1);
    expect(await db.cards.count()).toBe(2);
    expect((await db.tombstones.toArray()).filter((t) => t.kind === "notes")).toHaveLength(2);
  });

  it("les modifications groupées sont marquées à envoyer", async () => {
    const a = await ensureDeckPath("A");
    const id = await add(a, "n1");
    await db.notes.update(id, { _dirty: undefined });
    await updateNoteTags([id], ["t"], "add");
    expect((await db.notes.get(id))?._dirty).toBe(1);
  });
});

describe("recherche", () => {
  async function seed() {
    const maths = await ensureDeckPath("École::Maths::Ch1");
    const pc = await ensureDeckPath("École::PC");
    const perso = await ensureDeckPath("Perso");
    const n1 = await add(maths, "Dérivée de x^n", { back: "n x^(n-1)", tags: ["analyse"] });
    await wait(3);
    const n2 = await add(pc, "Loi d'Ohm", { back: "U = R I", tags: ["electricite"] });
    await wait(3);
    const n3 = await add(perso, "len([1,2])", { back: "2", tags: ["python"] });
    return { maths, pc, perso, n1, n2, n3 };
  }

  it("filtre par texte, #tag, dossier (sous-dossiers compris) ; plus récent d'abord", async () => {
    const s = await seed();
    expect((await searchNotes({})).map((n) => n.id)).toEqual([s.n3, s.n2, s.n1]);
    expect((await searchNotes({ text: "ohm" })).map((n) => n.id)).toEqual([s.n2]);
    expect((await searchNotes({ text: "U = R" })).map((n) => n.id)).toEqual([s.n2]); // dans le verso
    expect((await searchNotes({ text: "#python" })).map((n) => n.id)).toEqual([s.n3]);
    expect((await searchNotes({ text: "électricité" })).length).toBe(0);
    expect((await searchNotes({ text: "maths" })).map((n) => n.id)).toEqual([s.n1]); // nom du dossier
    const ecole = (await db.decks.toArray()).filter((d) => d.name.startsWith("École")).map((d) => d.id);
    expect((await searchNotes({ deckIds: ecole })).map((n) => n.id)).toEqual([s.n2, s.n1]);
    expect((await searchNotes({ deckIds: ecole, text: "#analyse" })).map((n) => n.id)).toEqual([s.n1]);
  });

  it("filtre rebelles et suspendues", async () => {
    const s = await seed();
    await db.cards.where("noteId").equals(s.n1).modify((c) => { c.fsrs.lapses = 9; });
    await setNotesSuspended([s.n3], true);
    expect((await searchNotes({ flag: "leech" })).map((n) => n.id)).toEqual([s.n1]);
    expect((await searchNotes({ flag: "suspended" })).map((n) => n.id)).toEqual([s.n3]);
    // une carte rebelle suspendue n'est plus « rebelle » (elle n'est plus proposée)
    await setNotesSuspended([s.n1], true);
    expect((await searchNotes({ flag: "leech" })).length).toBe(0);
  });
});

describe("date d'examen", () => {
  it("se fixe et s'efface", async () => {
    const id = await ensureDeckPath("Maths");
    await setExamDate(id, "2026-11-20");
    expect((await db.decks.get(id))?.examDate).toBe("2026-11-20");
    await setExamDate(id, null);
    expect((await db.decks.get(id))?.examDate).toBeUndefined();
    expect("examDate" in ((await db.decks.get(id)) ?? {})).toBe(false);
  });
});
