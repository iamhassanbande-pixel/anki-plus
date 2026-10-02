// Paramètres FSRS personnalisés (21 poids), utilisés par le planificateur à la place des valeurs par défaut.
// Module séparé pour que les réglages et le planificateur puissent le partager sans dépendance circulaire.

export const FSRS_WEIGHT_COUNT = 21;

let weights: readonly number[] | undefined;

export const getFsrsWeights = () => weights;

/** Active (ou, avec null / une liste invalide, désactive) les paramètres personnalisés. */
export function setFsrsWeights(w: readonly number[] | null | undefined) {
  weights = w && w.length === FSRS_WEIGHT_COUNT && w.every((x) => Number.isFinite(x)) ? [...w] : undefined;
}

/** Identifiant des paramètres actifs, pour le cache des planificateurs. */
export const weightsKey = () => (weights ? weights.map((x) => x.toFixed(6)).join(",") : "default");
