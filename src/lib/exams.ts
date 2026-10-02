// Dates d'examen par dossier.
//
// Un dossier peut porter une date d'examen « AAAA-MM-JJ » ; ses sous-dossiers en héritent, sauf s'ils ont la leur
// (la date la plus proche de la carte l'emporte). À l'approche du jour J, la session du jour :
//   - rappelle les cartes dont la probabilité de réussite le jour J est sous EXAM_TARGET, même si elles ne sont
//     pas encore dues ;
//   - les classe devant les autres, de plus en plus à mesure que l'examen approche ;
//   - introduit plus vite les nouvelles cartes de ces dossiers.

import { SEP, type Deck } from "./db";

/** Au-delà, l'examen n'influence pas encore la session. */
export const EXAM_WINDOW_DAYS = 45;
/** Probabilité de se souvenir visée le jour J. */
export const EXAM_TARGET = 0.9;
/** Poids max de l'urgence dans le classement (0 = loin, 1 = le jour J). */
export const EXAM_RANK_BOOST = 0.2;
/** Une nouvelle carte d'un dossier à examen imminent compte jusqu'à (1 + ce facteur) fois plus. */
export const EXAM_NEW_BOOST = 2;

/**
 * Part maximale des cartes d'une session dues à l'examen : 50 % quand il est loin, 90 % la veille.
 * Au-delà, les autres matières reprennent la main (elles ne sont pas laissées de côté pendant des semaines).
 */
export const examShareCap = (urgency: number) => 0.5 + 0.4 * urgency;
/** Le plafond ne s'applique qu'après quelques cartes : une session qui débute n'a pas de « part » à respecter. */
export const EXAM_CAP_MIN_PICKS = 4;

const DAY = 86_400_000;

export interface ExamInfo {
  /** Début du jour J (ms). */
  at: number;
  /** Chemin du dossier qui porte la date. */
  from: string;
}

export const startOfDayMs = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** « AAAA-MM-JJ » → début du jour (heure locale) ; null si invalide. */
export function parseExamDate(s: string | undefined): number | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 ? null : d.getTime();
}

export const toExamDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Jours restants avant l'examen (0 = aujourd'hui). */
export const daysToExam = (at: number, now: number) => Math.round((at - startOfDayMs(now)) / DAY);

/** 0 (loin / hors fenêtre) → 1 (le jour J). */
export function examUrgency(at: number, now: number): number {
  const d = daysToExam(at, now);
  if (d < 0 || d > EXAM_WINDOW_DAYS) return 0;
  return 1 - d / EXAM_WINDOW_DAYS;
}

/** L'examen est-il à venir (ou aujourd'hui) et dans la fenêtre d'influence ? */
export const examActive = (at: number | undefined, now: number): at is number => at !== undefined && daysToExam(at, now) >= 0 && daysToExam(at, now) <= EXAM_WINDOW_DAYS;

/**
 * Examen applicable à chaque dossier (id → info) : sa propre date, sinon celle du plus proche parent.
 * Seuls les examens d'aujourd'hui ou à venir sont retenus.
 */
export function effectiveExams(decks: Deck[], now = Date.now()): Map<string, ExamInfo> {
  const own = new Map<string, number>();
  for (const d of decks) {
    const at = parseExamDate(d.examDate);
    if (at !== null && at >= startOfDayMs(now)) own.set(d.name, at);
  }
  const out = new Map<string, ExamInfo>();
  for (const d of decks) {
    for (let p: string | null = d.name; p; p = p.includes(SEP) ? p.slice(0, p.lastIndexOf(SEP)) : null) {
      const at = own.get(p);
      if (at !== undefined) {
        out.set(d.id, { at, from: p });
        break;
      }
    }
  }
  return out;
}

/** Prochain examen (le plus proche) parmi les dossiers qui portent une date. */
export function nextExam(decks: Deck[], now = Date.now()): { name: string; at: number } | null {
  let best: { name: string; at: number } | null = null;
  for (const d of decks) {
    const at = parseExamDate(d.examDate);
    if (at !== null && at >= startOfDayMs(now) && (!best || at < best.at)) best = { name: d.name, at };
  }
  return best;
}

/** « J-12 », « Demain », « Aujourd'hui ». */
export function examCountdown(at: number, now = Date.now()): string {
  const d = daysToExam(at, now);
  return d <= 0 ? "Aujourd’hui" : d === 1 ? "Demain" : `J-${d}`;
}
