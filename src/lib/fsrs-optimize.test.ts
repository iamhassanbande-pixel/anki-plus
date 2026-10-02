import { describe, expect, it } from "vitest";
import { default_w, FSRSAlgorithm, generatorParameters, type FSRSState } from "ts-fsrs";
import { buildSequences, evaluate, measurableCount, optimizeWeights, OptimizationAborted, splitSequences, type RawReview } from "./fsrs-optimize";
import { getFsrsWeights, setFsrsWeights, weightsKey } from "./fsrs-weights";
import { previewIntervals } from "./scheduler";

const DAY = 86_400_000;

/** Générateur pseudo-aléatoire reproductible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Historique simulé : un « élève » dont la mémoire suit les poids `w`. */
function simulate(w: number[], cards: number, seed: number): RawReview[] {
  const rand = rng(seed);
  const algo = new FSRSAlgorithm(generatorParameters({ w }));
  const out: RawReview[] = [];
  const pick = (probs: number[]) => {
    const x = rand();
    let acc = 0;
    for (let i = 0; i < probs.length; i++) if (x < (acc += probs[i])) return i + 1;
    return probs.length;
  };
  for (let c = 0; c < cards; c++) {
    let t = Date.UTC(2026, 0, 1) + Math.floor(rand() * 60) * DAY;
    let rating = pick([0.1, 0.2, 0.5, 0.2]);
    let mem: FSRSState | null = algo.next_state(null, 0, rating);
    out.push({ cardId: `card-${c}`, t, rating });
    for (let k = 0; k < 6; k++) {
      // Écarts variés (de 0,5 à 4 fois la stabilité) pour observer des probabilités de réussite très différentes.
      const gap = Math.max(1, Math.round(mem.stability * [0.5, 0.8, 1, 1.5, 2.5, 4][Math.floor(rand() * 6)]));
      const r = algo.forgetting_curve(gap, mem.stability);
      rating = rand() < r ? pick([0, 0.15, 0.7, 0.15]) + 0 : 1;
      if (rating === 0) rating = 3;
      rating = Math.max(1, rating);
      t += gap * DAY;
      out.push({ cardId: `card-${c}`, t, rating });
      mem = algo.next_state(mem, gap, rating);
    }
  }
  return out;
}

// Des paramètres sensiblement différents de ceux par défaut (mémoire « plus tenace » et courbe d'oubli plus plate).
const TRUE_W = [...default_w];
TRUE_W[8] = 2.5;
TRUE_W[9] = 0.45;
TRUE_W[10] = 1.4;
TRUE_W[11] = 1.9;
TRUE_W[14] = 1.0;
TRUE_W[20] = 0.3;

describe("préparation des données", () => {
  const T = Date.UTC(2026, 5, 1);
  const reviews: RawReview[] = [
    { cardId: "a", t: T + 5 * DAY, rating: 3 },
    { cardId: "a", t: T, rating: 3 },
    { cardId: "a", t: T + 5 * DAY + 600_000, rating: 1 }, // même jour que la précédente
    { cardId: "b", t: T, rating: 2 },
    { cardId: "b", t: T + 2 * DAY + 3_600_000, rating: 4 },
    { cardId: "c", t: T, rating: 0 }, // note invalide : ignorée
  ];
  it("regroupe par carte, trie, calcule les jours écoulés", () => {
    const seqs = buildSequences(reviews);
    expect(seqs).toHaveLength(2);
    expect(seqs.find((s) => s.length === 3)!.map((s) => s.days)).toEqual([0, 5, 0]);
    expect(seqs.find((s) => s.length === 2)!.map((s) => s.rating)).toEqual([2, 4]);
  });
  it("ne mesure que les révisions d'au moins un jour après la précédente", () => {
    expect(measurableCount(buildSequences(reviews))).toBe(2);
  });
  it("sépare entraînement et validation de façon stable (même carte, même côté)", () => {
    const data = simulate(TRUE_W, 300, 7);
    const a = splitSequences(data);
    const b = splitSequences(data);
    expect(a.validation.length).toBe(b.validation.length);
    expect(a.validation.length / (a.train.length + a.validation.length)).toBeGreaterThan(0.1);
    expect(a.validation.length / (a.train.length + a.validation.length)).toBeLessThan(0.3);
  });
});

describe("evaluate", () => {
  const data = simulate(TRUE_W, 400, 11);
  const { train } = splitSequences(data);

  it("les poids qui ont produit les données les expliquent mieux que ceux par défaut", () => {
    expect(evaluate(TRUE_W, train).loss).toBeLessThan(evaluate([...default_w], train).loss);
  });
  it("des poids inutilisables donnent une perte infinie, sans lever d'erreur", () => {
    expect(evaluate([1, 2, 3], train).loss).toBe(Infinity);
  });
});

describe("optimizeWeights", () => {
  it("retrouve de meilleurs paramètres, validés sur des cartes que l'optimiseur n'a pas vues", async () => {
    const data = simulate(TRUE_W, 650, 42);
    const progress: number[] = [];
    const res = await optimizeWeights(data, { onProgress: (p) => progress.push(p) });

    expect(res.counts.validation).toBeGreaterThan(100);
    expect(res.after.train).toBeLessThan(res.before.train);
    expect(res.after.validation).toBeLessThan(res.before.validation - 0.002);
    expect(res.improved).toBe(true);
    expect(res.w).toHaveLength(21);
    // Dans la direction des vrais paramètres : la stabilité après réussite (w8) et la courbe de l'oubli (w20) se rapprochent
    expect(Math.abs(res.w[20] - TRUE_W[20])).toBeLessThan(Math.abs(default_w[20] - TRUE_W[20]));
    // Presque aussi bien que les poids qui ont généré les données
    const trueLoss = evaluate(TRUE_W, splitSequences(data).validation).loss;
    expect(res.after.validation - trueLoss).toBeLessThan((res.before.validation - trueLoss) * 0.5);
    // progression croissante jusqu'à 1
    expect(progress[progress.length - 1]).toBeCloseTo(1);
    expect(progress.every((p, i) => i === 0 || p >= progress[i - 1])).toBe(true);
  }, 240_000);

  it("ne recommande rien quand les données suivent déjà les paramètres par défaut", async () => {
    const data = simulate([...default_w], 650, 5);
    const res = await optimizeWeights(data);
    expect(res.improved).toBe(false);
  }, 240_000);

  it("refuse un historique trop court et peut être annulé", async () => {
    await expect(optimizeWeights(simulate(TRUE_W, 20, 1))).rejects.toThrow(/Pas assez/);
    const controller = new AbortController();
    controller.abort();
    await expect(optimizeWeights(simulate(TRUE_W, 300, 3), { signal: controller.signal })).rejects.toBeInstanceOf(OptimizationAborted);
  }, 120_000);
});

describe("planificateur avec paramètres personnalisés", () => {
  it("les paramètres actifs changent les intervalles proposés, et leur retrait rétablit les valeurs par défaut", async () => {
    const { createEmptyCard, State } = await import("ts-fsrs");
    const NOW = new Date(2026, 9, 5, 7);
    const base = createEmptyCard(NOW);
    const card = {
      id: "c", noteId: "n", deckId: "d", ord: 0, createdAt: NOW, due: NOW,
      fsrs: { ...base, state: State.Review, reps: 6, stability: 30, difficulty: 5, scheduled_days: 30, last_review: new Date(NOW.getTime() - 30 * 86_400_000), due: NOW },
    };
    setFsrsWeights(null);
    const standard = previewIntervals(card as never, NOW, 0.9)[3];
    expect(weightsKey()).toBe("default");

    setFsrsWeights(TRUE_W);
    expect(getFsrsWeights()).toHaveLength(21);
    const custom = previewIntervals(card as never, NOW, 0.9)[3];
    expect(custom).not.toBe(standard);

    setFsrsWeights([1, 2, 3]); // invalide : ignoré
    expect(getFsrsWeights()).toBeUndefined();
    expect(previewIntervals(card as never, NOW, 0.9)[3]).toBe(standard);
  });
});
