import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { AppDB, db, isSyncedSetting, type Deck } from "./db";
import { toExamDate, startOfDayMs } from "./exams";
import {
  deleteExam, entryFromForm, entryStatus, formFromEntry, groupByFolder, loadExams, on20, parseNumber, reviveEntry, saveExam, topFolder, validateForm, weightedAverage,
  type ExamEntry, type ExamForm,
} from "./grades";

const NOW = new Date(2026, 9, 5, 9, 0).getTime();
const day = (n: number) => toExamDate(startOfDayMs(NOW) + n * 86_400_000 + 3_600_000);
const deck = (id: string, name: string): Deck => ({ id, name, createdAt: new Date(2026, 0, 1) });
const entry = (id: string, deckId: string, o: Partial<ExamEntry> = {}): ExamEntry => ({ id, deckId, label: "", kind: "composition", date: day(-3), coef: 1, outOf: 20, ...o });
const form = (o: Partial<ExamForm> = {}): ExamForm => ({ deckId: "d1", label: "", kind: "final", date: day(5), coef: "2", outOf: "20", score: "", ...o });

describe("saisie", () => {
  it("lit les nombres avec virgule ou point et refuse le reste", () => {
    expect(parseNumber("14,5")).toBe(14.5);
    expect(parseNumber(" 12 ")).toBe(12);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBeNull();
    expect(parseNumber("-3")).toBeNull();
    expect(parseNumber("1e3")).toBeNull();
  });

  it("valide le formulaire et dit pourquoi il refuse", () => {
    expect(validateForm(form())).toBeNull();
    expect(validateForm(form({ deckId: "" }))).toMatch(/dossier/);
    expect(validateForm(form({ date: "2026-02-30" }))).toMatch(/date/);
    expect(validateForm(form({ coef: "0" }))).toMatch(/coefficient/);
    expect(validateForm(form({ coef: "101" }))).toMatch(/coefficient/);
    expect(validateForm(form({ outOf: "0" }))).toMatch(/barème/);
    expect(validateForm(form({ score: "x" }))).toMatch(/note/);
    expect(validateForm(form({ score: "21" }))).toMatch(/dépasse/);
    expect(validateForm(form({ score: "20" }))).toBeNull();
    expect(validateForm(form({ score: "0" }))).toBeNull();
  });

  it("aller-retour formulaire ↔ échéance, note vide = pas de note", () => {
    const e = entryFromForm(form({ label: "  Chapitre 4  ", score: "14,5", coef: "2,5" }), "x1");
    expect(e).toEqual({ id: "x1", deckId: "d1", label: "Chapitre 4", kind: "final", date: day(5), coef: 2.5, outOf: 20, score: 14.5 });
    expect(formFromEntry(e)).toMatchObject({ score: "14,5", coef: "2,5" });
    expect("score" in entryFromForm(form(), "x2")).toBe(false);
  });
});

describe("moyennes", () => {
  it("ramène sur 20 et pondère par le coefficient, sans compter les épreuves non notées", () => {
    expect(on20(entry("a", "d", { score: 15, outOf: 30 }))).toBe(10);
    expect(on20(entry("a", "d"))).toBeNull();
    const list = [entry("a", "d", { score: 10, coef: 1 }), entry("b", "d", { score: 16, coef: 3 }), entry("c", "d", { coef: 5 })];
    expect(weightedAverage(list)).toBe(14.5);
    expect(weightedAverage([entry("c", "d")])).toBeNull();
    expect(weightedAverage([])).toBeNull();
  });

  it("un zéro est une note, pas une absence", () => {
    expect(weightedAverage([entry("a", "d", { score: 0 }), entry("b", "d", { score: 20 })])).toBe(10);
  });
});

describe("statut", () => {
  it("noté, à venir (aujourd'hui compris) ou note à saisir", () => {
    expect(entryStatus(entry("a", "d", { score: 12, date: day(10) }), NOW)).toBe("graded");
    expect(entryStatus(entry("a", "d", { date: day(0) }), NOW)).toBe("upcoming");
    expect(entryStatus(entry("a", "d", { date: day(9) }), NOW)).toBe("upcoming");
    expect(entryStatus(entry("a", "d", { date: day(-1) }), NOW)).toBe("awaiting");
  });
});

describe("regroupement par grand dossier", () => {
  const decks = [deck("m", "Maths"), deck("ma", "Maths::Analyse"), deck("e", "Anglais")];
  it("rassemble les sous-dossiers, trie par prochaine échéance, range les dossiers supprimés en dernier", () => {
    expect(topFolder("Maths::Analyse::Limites")).toBe("Maths");
    const groups = groupByFolder(
      [
        entry("1", "ma", { score: 12, date: day(-10) }),
        entry("2", "m", { date: day(20) }),
        entry("3", "e", { date: day(4) }),
        entry("4", "perdu", { date: day(1) }),
        entry("5", "e", { score: 8, coef: 3, date: day(-2) }),
      ],
      decks,
      NOW,
    );
    expect(groups.map((g) => g.folder)).toEqual(["Anglais", "Maths", null]);
    const [en, ma, lost] = groups;
    expect(en.next?.id).toBe("3");
    expect(en.average).toBe(8);
    expect(en.entries.map((e) => e.id)).toEqual(["5", "3"]);
    expect(ma.entries.map((e) => e.id)).toEqual(["1", "2"]);
    expect(ma.graded).toBe(1);
    expect(lost.average).toBeNull();
  });
});

describe("données lues dans les réglages", () => {
  it("rejette ou corrige ce qui est inutilisable", () => {
    expect(reviveEntry("a", null)).toBeNull();
    expect(reviveEntry("a", { deckId: "d", date: "n'importe quoi" })).toBeNull();
    expect(reviveEntry("a", { deckId: 3, date: day(1) })).toBeNull();
    const e = reviveEntry("a", { deckId: "d", date: day(1), kind: "bizarre", coef: -2, outOf: 0, score: 99, label: 5 })!;
    expect(e).toMatchObject({ kind: "other", coef: 1, outOf: 20, label: "" });
    expect("score" in e).toBe(false);
  });
});

describe("stockage", () => {
  it("les échéances sont des réglages synchronisés, enregistrés, relus et supprimés", async () => {
    expect(isSyncedSetting("exam:abc")).toBe(true);
    expect(isSyncedSetting("backup")).toBe(false);
    await db.settings.clear();
    await saveExam(entry("e1", "d1", { score: 13, date: day(-1) }));
    await saveExam(entry("e2", "d1", { date: day(7) }));
    await db.settings.put({ key: "app", value: { dailyMinutes: 20 } });
    expect((await loadExams()).map((e) => e.id).sort()).toEqual(["e1", "e2"]);
    expect((await db.settings.get("exam:e1"))?._dirty).toBe(1); // marquée « à envoyer »
    await deleteExam("e1");
    expect((await loadExams()).map((e) => e.id)).toEqual(["e2"]);
    expect(await db.tombstones.get("settings:exam:e1")).toBeDefined();
  });

  it("une base à part ne voit pas les échéances de l'autre", async () => {
    const other = new AppDB("autre-appareil", { migrateLegacy: false });
    expect(await other.settings.where("key").startsWith("exam:").count()).toBe(0);
  });
});

import { Rating, State } from "ts-fsrs";
import { loadPreparations, prepWindow, PREP_DAYS, subtreeIds, summarizePrep } from "./grades";

describe("préparation avant une épreuve", () => {
  const decks = [deck("m", "Maths"), deck("ma", "Maths::Analyse"), deck("mb", "Mathématiques appliquées"), deck("e", "Anglais")];
  const DAY = 86_400_000;
  const exam = entry("x", "m", { date: day(-1), score: 12 });
  const win = prepWindow(exam, NOW)!;
  const rev = (daysBefore: number, cardId: string, extra: Partial<Parameters<typeof summarizePrep>[1][number]> = {}) =>
    ({ t: win.to - daysBefore * DAY + 3_600_000, cardId, rating: Rating.Good, ms: 10_000, state: State.Review, ...extra });

  it("le dossier et ses sous-dossiers, sans les dossiers de nom voisin", () => {
    expect([...subtreeIds("m", decks)].sort()).toEqual(["m", "ma"]);
    expect([...subtreeIds("inconnu", decks)]).toEqual([]);
  });

  it("fenêtre : 30 jours avant le jour J ; pour une épreuve à venir, 30 jours jusqu'à maintenant", () => {
    expect(win.to - win.from).toBeGreaterThanOrEqual(PREP_DAYS * DAY - DAY);
    const future = prepWindow(entry("y", "m", { date: day(10) }), NOW)!;
    expect(future.to).toBe(NOW);
    expect(prepWindow(entry("z", "m", { date: "nimporte" }), NOW)).toBeNull();
  });

  it("compte révisions, jours actifs, minutes et réussite ; ignore l'extérieur de la fenêtre, d'autres dossiers et les cartes de contrôle", () => {
    const cards = new Set(["c1", "c2"]);
    const prep = summarizePrep(win, [
      rev(3, "c1"), rev(3, "c2", { rating: Rating.Again }), rev(10, "c1"), rev(29, "c1"),
      rev(5, "c1", { state: State.Learning }), // compté, mais pas dans la réussite
      rev(6, "c1", { probe: true }), // compté dans l'activité, pas dans la réussite
      rev(40, "c1"), // trop tôt
      { ...rev(0, "c1"), t: win.to + 1000 }, // le jour J lui-même : exclu
      rev(3, "autre"), // autre dossier
    ], cards);
    expect(prep.reviews).toBe(6);
    expect(prep.days).toBe(5);
    expect(prep.ms).toBe(60_000);
    expect(prep.success).toEqual({ n: 4, ok: 3 });
  });

  it("lecture dans la base : seules les cartes du dossier et de ses sous-dossiers comptent", async () => {
    await db.decks.clear(); await db.cards.clear(); await db.reviews.clear();
    await db.decks.bulkAdd(decks);
    const base = { noteId: "n", ord: 0, createdAt: new Date(), due: new Date(), fsrs: {} as never };
    await db.cards.bulkAdd([{ ...base, id: "k1", deckId: "ma" }, { ...base, id: "k2", deckId: "e" }]);
    const t = (n: number) => new Date(win.to - n * DAY + 3_600_000);
    await db.reviews.bulkAdd([
      { id: "r1", cardId: "k1", rating: Rating.Good, reviewedAt: t(2), durationMs: 5000, state: State.Review },
      { id: "r2", cardId: "k2", rating: Rating.Good, reviewedAt: t(2), durationMs: 5000, state: State.Review },
    ]);
    const preps = await loadPreparations([exam, entry("q", "e", { date: day(-1), score: 10 })], decks, NOW);
    expect(preps.get("x")?.reviews).toBe(1);
    expect(preps.get("q")?.reviews).toBe(1);
    expect(preps.get("absent")).toBeUndefined();
    expect((await loadPreparations([entry("s", "disparu", { date: day(-1), score: 5 })], decks, NOW)).size).toBe(0);
  });
});
