// Indicateurs de fiabilité : à quel point les probabilités de réussite annoncées par FSRS collent à ce qui arrive.
// Fonctions pures, sans accès à la base.
//
// Repères (benchmark open source de FSRS, sur de nombreux utilisateurs) : écart de calibration ≈ 0,05–0,06, AUC ≈ 0,75.
// Un seul utilisateur avec peu de révisions fluctue beaucoup autour de ces valeurs : d'où les seuils minimaux et les
// intervalles de confiance.

/** Une prédiction jugée : probabilité annoncée et issue réelle (1 = réussie, 0 = oubliée). */
export interface Prediction {
  p: number;
  y: 0 | 1;
}

/** En dessous, aucune statistique de modèle n'est affichée : elle serait du bruit. */
export const MIN_FOR_QUALITY = 200;
/** Nombre minimal de réponses pour comparer un taux de réussite à une prédiction. */
export const MIN_FOR_COMPARISON = 30;

const EPS = 1e-6;

export interface Interval {
  lo: number;
  hi: number;
}

/** Intervalle de confiance de Wilson (95 % par défaut) d'une proportion ; null sans observation. */
export function wilson(successes: number, n: number, z = 1.96): Interval | null {
  if (n <= 0) return null;
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

export interface CalibrationBin {
  n: number;
  /** Probabilité moyenne annoncée. */
  predicted: number;
  /** Taux de réussite observé. */
  observed: number;
}

export interface ModelQuality {
  n: number;
  meanPredicted: number;
  /** Taux de réussite observé. */
  observed: number;
  observedCI: Interval;
  /** Erreur quadratique moyenne des probabilités (plus bas = mieux). */
  brier: number;
  /** Brier d'un prédicteur naïf qui annonce toujours le taux moyen observé. */
  brierNaive: number;
  /** 1 − brier / brierNaive : > 0 si le modèle distingue mieux que le taux moyen ; null si tout a la même issue. */
  skill: number | null;
  /** Perte logarithmique moyenne (plus bas = mieux). */
  logLoss: number;
  /** Probabilité qu'une carte réussie ait reçu une probabilité plus haute qu'une carte oubliée (0,5 = hasard) ; null sans les deux issues. */
  auc: number | null;
  /** Écart quadratique pondéré entre annoncé et observé, par tranches d'effectif égal. */
  calibrationRmse: number;
  bins: CalibrationBin[];
}

/** Aire sous la courbe ROC (Mann-Whitney, ex æquo comptés pour moitié). */
export function auc(preds: Prediction[]): number | null {
  const pos = preds.filter((x) => x.y === 1).length;
  const neg = preds.length - pos;
  if (pos === 0 || neg === 0) return null;
  const sorted = [...preds].sort((a, b) => a.p - b.p);
  let rankSumPos = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].p === sorted[i].p) j++;
    const avgRank = (i + j) / 2 + 1; // rangs de 1 à n
    for (let k = i; k <= j; k++) if (sorted[k].y === 1) rankSumPos += avgRank;
    i = j + 1;
  }
  return (rankSumPos - (pos * (pos + 1)) / 2) / (pos * neg);
}

/**
 * Tranches d'effectif à peu près égal selon la probabilité annoncée : 3 à 10, au moins ~40 réponses chacune.
 * Des probabilités identiques restent toujours dans la même tranche : les séparer fabriquerait un faux écart.
 */
export function calibrationBins(preds: Prediction[]): CalibrationBin[] {
  const k = Math.min(10, Math.max(3, Math.floor(preds.length / 40)));
  if (preds.length < k) return [];
  const sorted = [...preds].sort((a, b) => a.p - b.p);
  const target = Math.ceil(sorted.length / k);
  const bins: CalibrationBin[] = [];
  for (let start = 0; start < sorted.length; ) {
    let end = Math.min(sorted.length, start + target);
    while (end < sorted.length && sorted[end].p === sorted[end - 1].p) end++;
    const slice = sorted.slice(start, end);
    bins.push({
      n: slice.length,
      predicted: slice.reduce((s, x) => s + x.p, 0) / slice.length,
      observed: slice.reduce((s, x) => s + x.y, 0) / slice.length,
    });
    start = end;
  }
  return bins;
}

/** Indicateurs de qualité ; null sous MIN_FOR_QUALITY prédictions. */
export function modelQuality(preds: Prediction[]): ModelQuality | null {
  const n = preds.length;
  if (n < MIN_FOR_QUALITY) return null;
  const successes = preds.reduce((s, x) => s + x.y, 0);
  const observed = successes / n;
  const brier = preds.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / n;
  const brierNaive = observed * (1 - observed);
  const logLoss = -preds.reduce((s, x) => s + (x.y ? Math.log(Math.max(EPS, x.p)) : Math.log(Math.max(EPS, 1 - x.p))), 0) / n;
  const bins = calibrationBins(preds);
  return {
    n,
    meanPredicted: preds.reduce((s, x) => s + x.p, 0) / n,
    observed,
    observedCI: wilson(successes, n)!,
    brier,
    brierNaive,
    skill: brierNaive > 0 ? 1 - brier / brierNaive : null,
    logLoss,
    auc: auc(preds),
    calibrationRmse: Math.sqrt(bins.reduce((s, b) => s + b.n * (b.predicted - b.observed) ** 2, 0) / n),
    bins,
  };
}

export type Comparison = "unknown" | "consistent" | "worse" | "better";

/**
 * Le taux observé est-il compatible avec la probabilité annoncée ?
 * « worse » : on réussit moins que prévu (l'intervalle de confiance est entièrement sous la prédiction).
 */
export function compareToPrediction(successes: number, n: number, predicted: number): Comparison {
  if (n < MIN_FOR_COMPARISON) return "unknown";
  const ci = wilson(successes, n)!;
  if (predicted > ci.hi) return "worse";
  if (predicted < ci.lo) return "better";
  return "consistent";
}
