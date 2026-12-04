// Notation par glissement : on fait glisser la carte dans la direction de la note.
//   ← À revoir    → Bon    ↑ Facile    ↓ Difficile

import { Rating, type Grade } from "ts-fsrs";

/** Distance (px) à partir de laquelle un glissement valide la note. */
export const SWIPE_THRESHOLD = 90;
/** Mouvement sous lequel on considère que c'est un appui, pas un glissement. */
export const SWIPE_DEADZONE = 10;

export interface SwipeState {
  /** Note qui serait donnée si on relâchait maintenant, ou null (seuil pas atteint). */
  grade: Grade | null;
  /** 0 → 1 : avancement vers le seuil (pour l'affichage). */
  progress: number;
  /** Déplacement à afficher (l'axe vertical est bloqué si `vertical` est faux). */
  dx: number;
  dy: number;
}

/** Note associée à une direction (axe dominant). */
export function directionGrade(dx: number, dy: number): Grade {
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? Rating.Again : Rating.Good;
  return dy < 0 ? Rating.Easy : Rating.Hard;
}

/**
 * Interprète un déplacement. `vertical` : les glissements haut/bas sont-ils permis ? (Non quand la page défile : le
 * défilement vertical reste alors au navigateur et seuls ← → notent.)
 */
export function swipeState(rawDx: number, rawDy: number, vertical: boolean): SwipeState {
  const dx = rawDx;
  const dy = vertical ? rawDy : 0;
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  if (dist < SWIPE_DEADZONE) return { grade: null, progress: 0, dx, dy };
  return { grade: dist >= SWIPE_THRESHOLD ? directionGrade(dx, dy) : null, progress: Math.min(1, dist / SWIPE_THRESHOLD), dx, dy };
}

export const SWIPE_LABEL: Record<Grade, { text: string; arrow: string; color: string }> = {
  [Rating.Again]: { text: "À revoir", arrow: "←", color: "bg-rate-again text-on-rate" },
  [Rating.Hard]: { text: "Difficile", arrow: "↓", color: "bg-rate-hard text-on-rate" },
  [Rating.Good]: { text: "Bon", arrow: "→", color: "bg-rate-good text-on-rate" },
  [Rating.Easy]: { text: "Facile", arrow: "↑", color: "bg-rate-easy text-on-rate" },
};
