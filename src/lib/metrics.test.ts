import { generatorParameters } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { buildSequences, predictions, retrospectivePredictions, splitSequences } from "./fsrs-optimize";
import { auc, calibrationBins, compareToPrediction, MIN_FOR_QUALITY, modelQuality, wilson, type Prediction } from "./metrics";

const group = (p: number, n: number, successes: number): Prediction[] => Array.from({ length: n }, (_, i) => ({ p, y: i < successes ? 1 : 0 }));

/** Référence : AUC par comparaison de toutes les paires. */
function bruteAuc(preds: Prediction[]): number {
  let wins = 0;
  let pairs = 0;
  for (const a of preds) for (const b of preds) if (a.y === 1 && b.y === 0) { pairs++; wins += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0; }
  return wins / pairs;
}

describe("intervalle de Wilson", () => {
  it("valeurs connues et bornes", () => {
    const a = wilson(9, 10)!;
    expect(a.lo).toBeCloseTo(0.596, 2);
    expect(a.hi).toBeCloseTo(0.982, 2);
    const b = wilson(50, 100)!;
    expect(b.lo).toBeCloseTo(0.404, 2);
    expect(b.hi).toBeCloseTo(0.596, 2);
    expect(wilson(0, 0)).toBeNull();
    expect(wilson(20, 20)!.hi).toBe(1);
    expect(wilson(0, 20)!.lo).toBe(0);
  });

  it("plus il y a de réponses, plus l'intervalle se resserre", () => {
    const w = (n: number) => { const i = wilson(0.9 * n, n)!; return i.hi - i.lo; };
    expect(w(1000)).toBeLessThan(w(100));
    expect(w(100)).toBeLessThan(w(20));
  });
});

describe("AUC", () => {
  it("séparation parfaite = 1, inverse = 0, probabilités identiques = 0,5", () => {
    expect(auc([...group(0.9, 5, 5), ...group(0.2, 5, 0)])).toBe(1);
    expect(auc([...group(0.9, 5, 0), ...group(0.2, 5, 5)])).toBe(0);
    expect(auc(group(0.8, 10, 7))).toBe(0.5);
    expect(auc(group(0.8, 10, 10))).toBeNull();
  });

  it("égale la comparaison de toutes les paires, ex æquo compris", () => {
    const preds: Prediction[] = [];
    let s = 7;
    for (let i = 0; i < 300; i++) {
      s = (s * 1103515245 + 12345) % 2147483648;
      const p = Math.round((0.5 + (s % 500) / 1000) * 20) / 20; // beaucoup d'ex æquo
      preds.push({ p, y: ((s >> 7) % 100) / 100 < p ? 1 : 0 });
    }
    expect(auc(preds)).toBeCloseTo(bruteAuc(preds), 10);
  });
});

describe("qualité du modèle", () => {
  it("refuse de conclure sous le seuil", () => {
    expect(modelQuality(group(0.9, MIN_FOR_QUALITY - 1, 180))).toBeNull();
    expect(modelQuality(group(0.9, MIN_FOR_QUALITY, 180))).not.toBeNull();
  });

  it("modèle bien calibré et discriminant : calibration ≈ 0, compétence > 0, AUC > 0,5", () => {
    const q = modelQuality([...group(0.6, 100, 60), ...group(0.95, 100, 95)])!;
    expect(q.observed).toBeCloseTo(0.775, 6);
    expect(q.meanPredicted).toBeCloseTo(0.775, 6);
    expect(q.brier).toBeCloseTo(0.14375, 6);
    expect(q.brierNaive).toBeCloseTo(0.174375, 6);
    expect(q.skill).toBeCloseTo(0.1756, 3);
    expect(q.calibrationRmse).toBeLessThan(0.01);
    expect(q.auc).toBeGreaterThan(0.5);
    expect(q.observedCI.lo).toBeLessThan(0.775);
    expect(q.observedCI.hi).toBeGreaterThan(0.775);
  });

  it("modèle trop optimiste : l'écart de calibration apparaît, la compétence s'effondre", () => {
    const q = modelQuality([...group(0.95, 200, 160), ...group(0.6, 200, 160)])!; // même taux réel (80 %) annoncé à 95 % et à 60 %
    expect(q.calibrationRmse).toBeGreaterThan(0.15);
    expect(q.skill!).toBeLessThan(0);
    expect(q.auc).toBe(0.5);
  });

  it("calibration : tranches d'effectif égal, ordonnées", () => {
    const bins = calibrationBins([...group(0.6, 100, 60), ...group(0.95, 100, 95)]);
    expect(bins.length).toBe(2); // deux valeurs de probabilité : jamais coupées en deux
    expect(bins.map((b) => b.n)).toEqual([100, 100]);
    expect(bins.reduce((s, b) => s + b.n, 0)).toBe(200);
    for (let i = 1; i < bins.length; i++) expect(bins[i].predicted).toBeGreaterThanOrEqual(bins[i - 1].predicted);
  });
});

describe("comparaison à la prédiction", () => {
  it("trop peu de réponses : on ne conclut pas ; sinon cohérent, pire ou meilleur que prévu", () => {
    expect(compareToPrediction(20, 25, 0.9)).toBe("unknown");
    expect(compareToPrediction(90, 100, 0.9)).toBe("consistent");
    expect(compareToPrediction(70, 100, 0.9)).toBe("worse");
    expect(compareToPrediction(98, 100, 0.8)).toBe("better");
  });
});

describe("évaluation rétrospective", () => {
  const w = generatorParameters().w;
  const DAY = 86_400_000;
  const reviews = Array.from({ length: 40 }, (_, c) =>
    [0, 1, 4, 11, 30].map((d, i) => ({ cardId: `c${c}`, t: d * DAY, rating: i === 3 && c % 4 === 0 ? 1 : 3 })),
  ).flat();

  it("une prédiction par révision mesurable (première révision et même jour exclues)", () => {
    const preds = predictions(w, buildSequences(reviews));
    expect(preds).toHaveLength(40 * 4);
    expect(preds.every((x) => x.p > 0 && x.p < 1)).toBe(true);
    expect(preds.filter((x) => x.y === 0)).toHaveLength(10);
    expect(predictions([1, 2, 3], buildSequences(reviews))).toEqual([]); // poids inutilisables
  });

  it("poids par défaut : toutes les cartes ; poids personnalisés : cartes de validation seulement", () => {
    const all = retrospectivePredictions(reviews);
    expect(all.scope).toBe("all");
    expect(all.preds).toHaveLength(160);
    const custom = retrospectivePredictions(reviews, w);
    expect(custom.scope).toBe("validation");
    expect(custom.preds.length).toBe(predictions(w, splitSequences(reviews).validation).length);
    expect(custom.preds.length).toBeLessThan(160);
  });
});
