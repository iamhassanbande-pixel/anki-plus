// Optimisation des paramètres FSRS sur l'historique de révisions de l'utilisateur.
//
// Principe : pour chaque carte, on rejoue ses révisions avec les équations de ts-fsrs (celles du planificateur) et on mesure
// à quel point la probabilité de réussite prévue colle à ce qui s'est réellement passé (perte logarithmique). On cherche
// les 21 poids qui minimisent cette perte, avec un rappel faible vers les valeurs par défaut pour rester raisonnable
// quand l'historique est court. Recherche par coordonnées (sans dérivées, déterministe), dans les bornes officielles.
//
// Garde-fou : 20 % des cartes sont mises de côté (jamais vues par l'optimiseur). Les paramètres ne sont recommandés
// que s'ils améliorent aussi la perte sur ces cartes-là.

import { CLAMP_PARAMETERS, clipParameters, default_w, FSRSAlgorithm, generatorParameters, W17_W18_Ceiling, type FSRSState } from "ts-fsrs";
import { FSRS_WEIGHT_COUNT } from "./fsrs-weights";

const DAY = 86_400_000;

/** Nombre minimal de révisions « mesurables » (cartes déjà vues, au moins un jour après la précédente) pour oser optimiser. */
export const MIN_MEASURABLE_REVIEWS = 400;
/** Seuil conseillé : en dessous, le résultat est peu fiable. */
export const RECOMMENDED_REVIEWS = 1000;
/** On ne garde que les révisions les plus récentes : au-delà, le temps de calcul explose sans gain. */
const MAX_STEPS = 12_000;
const VALIDATION_SHARE = 5; // 1 carte sur 5

export interface RawReview {
  cardId: string;
  /** Instant de la réponse (ms). */
  t: number;
  /** 1 = À revoir … 4 = Facile. */
  rating: number;
}

interface Step {
  /** Jours entiers écoulés depuis la révision précédente de la carte (0 pour la première). */
  days: number;
  rating: number;
}
export type Sequence = Step[];

/** Regroupe les révisions par carte, dans l'ordre, avec les jours écoulés entre deux révisions. */
export function buildSequences(reviews: RawReview[]): Sequence[] {
  const byCard = new Map<string, RawReview[]>();
  for (const r of reviews) {
    if (r.rating < 1 || r.rating > 4) continue;
    const list = byCard.get(r.cardId);
    if (list) list.push(r);
    else byCard.set(r.cardId, [r]);
  }
  const out: Sequence[] = [];
  for (const list of byCard.values()) {
    list.sort((a, b) => a.t - b.t);
    out.push(list.map((r, i) => ({ days: i === 0 ? 0 : Math.max(0, Math.floor((r.t - list[i - 1].t) / DAY)), rating: r.rating })));
  }
  return out;
}

/** Nombre de révisions qui comptent dans la perte (pas la première d'une carte, pas celles du même jour). */
export const measurableCount = (seqs: Sequence[]) => seqs.reduce((n, s) => n + s.slice(1).filter((x) => x.days >= 1).length, 0);

export interface Loss {
  /** Perte logarithmique moyenne (plus bas = mieux). */
  loss: number;
  /** Révisions mesurées. */
  n: number;
}

const EPS = 1e-6;

/** Perte de ces poids sur ces cartes ; Infinity si les poids sont inutilisables. */
export function evaluate(w: readonly number[], seqs: Sequence[]): Loss {
  // ts-fsrs complète silencieusement un tableau trop court : on exige les 21 poids.
  if (w.length !== FSRS_WEIGHT_COUNT || w.some((x) => !Number.isFinite(x))) return { loss: Infinity, n: 0 };
  let algo: FSRSAlgorithm;
  try {
    algo = new FSRSAlgorithm(generatorParameters({ w: [...w] }));
  } catch {
    return { loss: Infinity, n: 0 };
  }
  let sum = 0;
  let n = 0;
  try {
    for (const seq of seqs) {
      let mem: FSRSState | null = null;
      for (let i = 0; i < seq.length; i++) {
        const { days, rating } = seq[i];
        if (i > 0 && days >= 1 && mem) {
          const r = Math.min(1 - EPS, Math.max(EPS, algo.forgetting_curve(days, mem.stability)));
          sum -= rating > 1 ? Math.log(r) : Math.log(1 - r);
          n++;
        }
        mem = algo.next_state(mem, i === 0 ? 0 : days, rating);
      }
    }
  } catch {
    return { loss: Infinity, n: 0 };
  }
  return { loss: n ? sum / n : Infinity, n };
}

/** Probabilité annoncée et issue réelle pour chaque révision mesurable (carte déjà vue, au moins un jour après la précédente). */
export function predictions(w: readonly number[], seqs: Sequence[]): { p: number; y: 0 | 1 }[] {
  if (w.length !== FSRS_WEIGHT_COUNT || w.some((x) => !Number.isFinite(x))) return [];
  const out: { p: number; y: 0 | 1 }[] = [];
  try {
    const algo = new FSRSAlgorithm(generatorParameters({ w: [...w] }));
    for (const seq of seqs) {
      let mem: FSRSState | null = null;
      for (let i = 0; i < seq.length; i++) {
        const { days, rating } = seq[i];
        if (i > 0 && days >= 1 && mem) out.push({ p: Math.min(1 - EPS, Math.max(EPS, algo.forgetting_curve(days, mem.stability))), y: rating > 1 ? 1 : 0 });
        mem = algo.next_state(mem, i === 0 ? 0 : days, rating);
      }
    }
  } catch {
    return [];
  }
  return out;
}

/**
 * Évaluation rétrospective : rejoue l'historique avec les poids donnés (ou ceux par défaut de FSRS) et juge les prédictions.
 * Avec des poids optimisés, seules les cartes de validation comptent (l'optimiseur ne les a pas utilisées pour s'ajuster) ;
 * avec les poids par défaut, toutes les cartes sont hors échantillon.
 */
export function retrospectivePredictions(allReviews: RawReview[], customWeights?: readonly number[]): { preds: { p: number; y: 0 | 1 }[]; scope: "validation" | "all" } {
  const sorted = [...allReviews].sort((a, b) => a.t - b.t);
  const reviews = sorted.length > MAX_STEPS ? sorted.slice(sorted.length - MAX_STEPS) : sorted;
  const w = customWeights ?? generatorParameters().w;
  if (customWeights) return { preds: predictions(w, splitSequences(reviews).validation), scope: "validation" };
  return { preds: predictions(w, buildSequences(reviews)), scope: "all" };
}

/** Hachage stable d'un identifiant → carte d'entraînement ou de validation. */
function isValidationCard(cardId: string): boolean {
  let h = 2166136261;
  for (let i = 0; i < cardId.length; i++) h = Math.imul(h ^ cardId.charCodeAt(i), 16777619);
  return (h >>> 0) % VALIDATION_SHARE === 0;
}

export function splitSequences(reviews: RawReview[]): { train: Sequence[]; validation: Sequence[] } {
  const train: RawReview[] = [];
  const validation: RawReview[] = [];
  for (const r of reviews) (isValidationCard(r.cardId) ? validation : train).push(r);
  return { train: buildSequences(train), validation: buildSequences(validation) };
}

export interface OptimizeResult {
  /** Poids proposés (21). */
  w: number[];
  defaultW: number[];
  /** Perte avec les poids par défaut / proposés, sur les cartes d'entraînement et sur celles de validation. */
  before: { train: number; validation: number };
  after: { train: number; validation: number };
  counts: { reviews: number; train: number; validation: number };
  /** Les poids proposés améliorent-ils nettement la validation ? */
  improved: boolean;
  evaluations: number;
}

export interface OptimizeOptions {
  /** 0 → 1. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Poids de départ (par défaut : ceux de FSRS). */
  startW?: readonly number[];
  /** Nombre de passes de la recherche (8 par défaut : au-delà, le gain devient marginal). */
  passes?: number;
}

/** Amélioration minimale de la perte de validation pour recommander les nouveaux poids. */
export const MIN_VALIDATION_GAIN = 0.002;

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

export class OptimizationAborted extends Error {
  constructor() {
    super("Optimisation annulée");
  }
}

export async function optimizeWeights(allReviews: RawReview[], opts: OptimizeOptions = {}): Promise<OptimizeResult> {
  // Les plus récentes d'abord : on garde de quoi apprendre sans exploser le temps de calcul.
  const sorted = [...allReviews].sort((a, b) => a.t - b.t);
  const reviews = sorted.length > MAX_STEPS ? sorted.slice(sorted.length - MAX_STEPS) : sorted;
  const { train, validation } = splitSequences(reviews);
  const trainN = measurableCount(train);
  if (trainN < 200) throw new Error("Pas assez de révisions mesurables pour optimiser.");

  const defaultW = [...(opts.startW ?? default_w)];
  const bounds = CLAMP_PARAMETERS(W17_W18_Ceiling, true);
  const range = bounds.map(([lo, hi]) => hi - lo);
  // Rappel vers les valeurs par défaut : fort quand les données sont rares, faible quand elles abondent.
  const gamma = Math.min(0.02, Math.max(0.002, 10 / trainN));
  const objective = (w: number[]) => {
    const { loss } = evaluate(w, train);
    let reg = 0;
    for (let i = 0; i < FSRS_WEIGHT_COUNT; i++) reg += ((w[i] - defaultW[i]) / range[i]) ** 2;
    return loss + gamma * reg;
  };

  const passes = opts.passes ?? 8;
  const stepFractions = Array.from({ length: passes }, (_, p) => 0.12 / 2 ** p);
  const totalWork = passes * FSRS_WEIGHT_COUNT;
  let w = [...defaultW];
  let best = objective(w);
  let evaluations = 1;
  let done = 0;

  for (const fraction of stepFractions) {
    for (let i = 0; i < FSRS_WEIGHT_COUNT; i++) {
      if (opts.signal?.aborted) throw new OptimizationAborted();
      const delta = fraction * range[i];
      for (const dir of [1, -1]) {
        // On avance dans la direction qui améliore tant que ça s'améliore.
        for (let guard = 0; guard < 6; guard++) {
          const cand = w[i] + dir * delta;
          if (cand < bounds[i][0] || cand > bounds[i][1]) break;
          const next = [...w];
          next[i] = cand;
          const value = objective(next);
          evaluations++;
          if (value < best - 1e-9) {
            best = value;
            w = next;
          } else break;
        }
      }
      done++;
      opts.onProgress?.(done / totalWork);
      if (done % 2 === 0) await yieldToUi();
    }
  }

  const finalW = clipParameters(w, 1, true).map((x) => Math.round(x * 1e6) / 1e6);
  const lossOn = (weights: number[], seqs: Sequence[]) => evaluate(weights, seqs).loss;
  const before = { train: lossOn(defaultW, train), validation: lossOn(defaultW, validation) };
  const after = { train: lossOn(finalW, train), validation: lossOn(finalW, validation) };
  const validated = Number.isFinite(before.validation) && Number.isFinite(after.validation) && measurableCount(validation) >= 60;
  const improved = after.train < before.train && (validated ? before.validation - after.validation >= MIN_VALIDATION_GAIN : false);
  return {
    w: finalW,
    defaultW,
    before,
    after,
    counts: { reviews: reviews.length, train: trainN, validation: measurableCount(validation) },
    improved,
    evaluations,
  };
}
