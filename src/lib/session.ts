// Moteur de sélection des cartes. Fonctions pures : l'état de la session est passé en paramètre.
//
// Session du jour (chronométrée) — ordre de priorité à chaque carte :
//   1. cartes en (ré)apprentissage dont l'heure est venue
//   2. nouvelle carte si le rythme d'introduction l'exige, sinon la révision la plus « en danger »
//      (rétrievabilité la plus basse), en alternant les matières
//   3. à défaut, une carte en apprentissage dont l'heure vient avant la fin du chrono
// Les cartes sœurs (même note) sont écartées pour le reste de la session.
//
// Entraînement par dossier : `focusRatio` des cartes tirées parmi les points faibles
// (probabilité ∝ faiblesse²), le reste au hasard dans tout le dossier.

import { Rating, State } from "ts-fsrs";
import { LEECH_LAPSES, SEP, type CardRec, type Note } from "./db";
import { EXAM_CAP_MIN_PICKS, EXAM_NEW_BOOST, EXAM_RANK_BOOST, EXAM_TARGET, examActive, examShareCap, examUrgency } from "./exams";
import { retrievability } from "./scheduler";

export interface Cand {
  card: CardRec;
  note: Note;
  /** Nom complet du dossier de la carte. */
  deckName: string;
  /** Matière (pour alterner et équilibrer les nouvelles cartes). */
  subject: string;
  /** Début du jour J de l'examen qui concerne cette carte (dossier ou parent), s'il y en a un à venir. */
  examAt?: number;
  /** Carte de contrôle servie hors planning (posée par pickDaily sur la copie renvoyée, jamais dans le pool). */
  probe?: boolean;
}

const natural = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

/** Matière d'une carte : 2 premiers niveaux pour « tout », sinon le niveau sous le dossier ouvert. */
export function subjectOf(deckName: string, scopeDepth: number): string {
  return deckName
    .split(SEP)
    .slice(0, scopeDepth === 0 ? 2 : scopeDepth + 1)
    .join(SEP);
}

const isLearning = (c: CardRec) => c.fsrs.state === State.Learning || c.fsrs.state === State.Relearning;

// ---------- faiblesse ----------

/** 0 (acquise ou jamais vue) → 1 (très fragile). Mélange oubli probable, difficulté, échecs, dernière réponse. */
export function weakness(card: CardRec, now = new Date(), retention?: number): number {
  const f = card.fsrs;
  if (f.state === State.New || f.reps === 0) return 0;
  const forgetting = 1 - retrievability(card, now, retention);
  const difficulty = Math.min(1, Math.max(0, (f.difficulty - 1) / 9));
  const lapses = Math.min(1, f.lapses / 3);
  const last = card.lastRating === Rating.Again ? 1 : card.lastRating === Rating.Hard ? 0.5 : 0;
  return Math.min(1, 0.35 * forgetting + 0.25 * difficulty + 0.2 * lapses + 0.1 * last + (isLearning(card) ? 0.1 : 0));
}

/** Cartes qui résistent : beaucoup d'échecs. */
export const isLeech = (card: CardRec) => card.fsrs.lapses >= LEECH_LAPSES;

/** Nombre d'oublis à partir duquel on suggère de reformuler la carte, avant qu'elle ne devienne « rebelle ». */
export const STRUGGLE_LAPSES = 3;
/** Carte qui résiste sans être encore rebelle : ratée plusieurs fois, probablement trop chargée. */
export const isStruggling = (card: CardRec) => card.fsrs.lapses >= STRUGGLE_LAPSES && card.fsrs.lapses < LEECH_LAPSES;

// ---------- session du jour ----------

export interface DailyState {
  now: number;
  /** Fin du chrono (ms) : sert à la « préparation » des cartes en apprentissage. */
  endsAt: number;
  /** 0 → 1 : part du temps déjà écoulée. */
  elapsedFrac: number;
  newQuota: number;
  newShown: number;
  /** Notes dont une carte a déjà été vue dans la session. */
  buried: Set<string>;
  /** Matières des dernières cartes (la plus récente en dernier). */
  recentSubjects: string[];
  /** Nouvelles cartes introduites aujourd'hui, par matière. */
  introduced: Map<string, number>;
  retention?: number;
  /** Cartes servies depuis le début de la session, dont celles qui relèvent d'un examen proche (plafond de part). */
  picked?: number;
  examPicked?: number;
  /** Urgence de l'examen le plus proche (0–1) : fixe le plafond. */
  examUrgency?: number;
  /** Cartes de contrôle voulues dans la session (0 : aucune) et déjà servies. */
  probeQuota?: number;
  probesShown?: number;
}

// ---------- cartes de contrôle ----------
// Quelques cartes déjà apprises, pas dues, tirées au hasard : leur réussite mesure l'oubli réel sans le biais du planning
// (qui ne montre une carte qu'au moment où l'on risque de l'oublier). Elles comptent comme des révisions normales.

/** Première carte de contrôle possible : après ce nombre de cartes servies (une session qui débute n'en contient pas). */
export const PROBE_START = 4;
/** Ensuite, une carte de contrôle toutes les PROBE_EVERY cartes, jusqu'au quota. */
export const PROBE_EVERY = 7;
/** Une carte vue il y a moins longtemps est trop fraîche pour apprendre quelque chose de l'oubli. */
export const PROBE_MIN_DAYS = 3;
export const PROBE_DEFAULT = 3;
export const PROBE_MAX = 10;

const probeTurn = (st: DailyState) => {
  const picked = st.picked ?? 0;
  return (st.probesShown ?? 0) < (st.probeQuota ?? 0) && picked >= PROBE_START && (picked - PROBE_START) % PROBE_EVERY === 0;
};

/** Part de la session après laquelle toutes les nouvelles cartes du jour doivent avoir été introduites. */
const NEW_DEADLINE = 0.7;
/** Parmi les K révisions les plus urgentes, on cherche une matière différente des deux précédentes. */
const INTERLEAVE_WINDOW = 6;

/**
 * Après un retour en arrière : la carte qui était affichée n'a pas été répondue, elle doit revenir juste après la
 * correction (et pas être remplacée par une autre tirée au sort). Renvoie sa version à jour dans le pool, avec son
 * drapeau de contrôle, ou null si elle ne peut plus être servie (supprimée, suspendue, note déjà vue aujourd'hui).
 */
export function resumeAfterUndo(pool: Cand[], skipped: Cand, isNoteSeen: (noteId: string) => boolean): Cand | null {
  const current = pool.find((c) => c.card.id === skipped.card.id);
  if (!current || isNoteSeen(current.note.id)) return null;
  return skipped.probe ? { ...current, probe: true } : current;
}

export function pickDaily(pool: Cand[], st: DailyState, rng: () => number = Math.random): Cand | null {
  const now = new Date(st.now);
  const eligible = (c: Cand) => !st.buried.has(c.note.id) || isLearning(c.card);

  const learning = pool.filter((c) => isLearning(c.card) && eligible(c));
  const due = learning.filter((c) => c.card.due.getTime() <= st.now);
  if (due.length) return due.reduce((a, b) => (b.card.due < a.card.due ? b : a));

  if (probeTurn(st)) {
    const probes = pool.filter(
      (c) =>
        c.card.fsrs.state === State.Review &&
        eligible(c) &&
        c.card.due.getTime() > st.now &&
        c.card.fsrs.last_review &&
        st.now - new Date(c.card.fsrs.last_review).getTime() >= PROBE_MIN_DAYS * 86_400_000,
    );
    if (probes.length) return { ...probes[Math.floor(rng() * probes.length)], probe: true };
  }

  // Plafond : si les cartes d'examen ont déjà pris trop de place, ce choix-ci n'en tient pas compte.
  const picked = st.picked ?? 0;
  const capped = picked >= EXAM_CAP_MIN_PICKS && (st.examPicked ?? 0) / picked > examShareCap(st.examUrgency ?? 0);
  const exam = (c: Cand): c is Cand & { examAt: number } => !capped && examActive(c.examAt, st.now);
  // Révisions : cartes dues, plus celles qui ne seront pas assez sûres le jour de l'examen.
  const atExamRisk = (c: Cand) => exam(c) && retrievability(c.card, new Date(c.examAt), st.retention) < EXAM_TARGET;
  const reviews = pool.filter((c) => c.card.fsrs.state === State.Review && eligible(c) && (c.card.due.getTime() <= st.now || atExamRisk(c)));
  const fresh = st.newShown < st.newQuota ? pool.filter((c) => c.card.fsrs.state === State.New && eligible(c)) : [];

  const expectedNew = Math.ceil(st.newQuota * Math.min(1, (st.elapsedFrac + 0.05) / NEW_DEADLINE));
  if (fresh.length && (reviews.length === 0 || st.newShown < expectedNew)) return pickNew(fresh, st.introduced, st.now);

  if (reviews.length) {
    const ranked = reviews
      .map((c) => ({ c, r: exam(c) ? retrievability(c.card, new Date(c.examAt), st.retention) - EXAM_RANK_BOOST * examUrgency(c.examAt, st.now) : retrievability(c.card, now, st.retention) }))
      .sort((a, b) => a.r - b.r)
      .slice(0, INTERLEAVE_WINDOW);
    const recent = st.recentSubjects.slice(-2);
    return (ranked.find((x) => !recent.includes(x.c.subject)) ?? ranked[0]).c;
  }

  const ahead = learning.filter((c) => c.card.due.getTime() <= st.endsAt);
  if (ahead.length) return ahead.reduce((a, b) => (b.card.due < a.card.due ? b : a));
  return null;
}

/** Nouvelle carte : matière la moins avancée aujourd'hui, puis ordre naturel des chapitres et de création. */
function pickNew(fresh: Cand[], introduced: Map<string, number>, now: number): Cand {
  const subjects = [...new Set(fresh.map((c) => c.subject))].sort(natural);
  // Une matière dont l'examen approche compte davantage : elle reçoit plus de nouvelles cartes.
  const weight = (subject: string) => 1 + EXAM_NEW_BOOST * Math.max(0, ...fresh.filter((c) => c.subject === subject).map((c) => (c.examAt === undefined ? 0 : examUrgency(c.examAt, now))));
  const share = (subject: string) => (introduced.get(subject) ?? 0) / weight(subject);
  const subject = subjects.reduce((a, b) => (share(b) < share(a) ? b : a));
  return fresh
    .filter((c) => c.subject === subject)
    .sort((a, b) => natural(a.deckName, b.deckName) || a.note.createdAt.getTime() - b.note.createdAt.getTime() || (a.note.id < b.note.id ? -1 : a.note.id > b.note.id ? 1 : 0) || a.card.ord - b.card.ord)[0];
}

// ---------- charge prévisionnelle ----------

export interface Plan {
  /** Révisions dues (cartes déjà apprises). */
  dueReviews: number;
  /** Cartes en apprentissage dues maintenant. */
  dueLearning: number;
  /** Cartes pas encore dues mais à consolider avant un examen proche. */
  examExtra: number;
  /** Nouvelles cartes disponibles aujourd'hui. */
  newToday: number;
  /** Cartes qu'on peut traiter dans le temps restant, au rythme habituel. */
  capacity: number;
  /** Trop de retard : les nouvelles cartes sont suspendues. */
  newSuspended: boolean;
}

/** Au-delà de ce multiple de la capacité en retard, on cesse d'introduire du neuf. */
export const BACKLOG_FACTOR = 1.5;

export interface PlanCounts {
  dueReviews: number;
  dueLearning: number;
  newAvailable: number;
  examExtra: number;
}

/**
 * Compteur à alimenter carte par carte (parcours en flux : on n'a pas besoin de charger toutes les cartes en mémoire).
 * `examAt` : jour J (ms) par id de dossier, pour les dossiers dont l'examen est à venir.
 */
export function makePlanCounter(now: Date, exam?: { examAt: Map<string, number>; retention?: number }) {
  const t = now.getTime();
  const counts: PlanCounts = { dueReviews: 0, dueLearning: 0, newAvailable: 0, examExtra: 0 };
  return {
    counts,
    add(c: CardRec) {
      if (c.suspended) return;
      const s = c.fsrs.state;
      if (s === State.New) counts.newAvailable++;
      else if (c.due.getTime() <= t) {
        if (s === State.Review) counts.dueReviews++;
        else counts.dueLearning++;
      } else if (s === State.Review && exam) {
        const at = exam.examAt.get(c.deckId);
        if (examActive(at, t) && retrievability(c, new Date(at), exam.retention) < EXAM_TARGET) counts.examExtra++;
      }
    },
  };
}

export function planFromCounts(counts: PlanCounts, opts: { newDoneToday: number; newPerDay: number; remainingMs: number; avgMs: number }): Plan {
  const { dueReviews, dueLearning, newAvailable, examExtra } = counts;
  const capacity = Math.floor(opts.remainingMs / opts.avgMs);
  const newSuspended = dueReviews + dueLearning > capacity * BACKLOG_FACTOR && dueReviews + dueLearning > 0;
  const quota = newSuspended ? 0 : Math.max(0, opts.newPerDay - opts.newDoneToday);
  return { dueReviews, dueLearning, examExtra, newToday: Math.min(quota, newAvailable), capacity, newSuspended };
}

export function planStats(
  cards: Iterable<CardRec>,
  opts: { now: Date; newDoneToday: number; newPerDay: number; remainingMs: number; avgMs: number; exam?: { examAt: Map<string, number>; retention?: number } },
): Plan {
  const counter = makePlanCounter(opts.now, opts.exam);
  for (const c of cards) counter.add(c);
  return planFromCounts(counter.counts, opts);
}

/** Durée médiane (ms) d'une carte, bornée pour écarter les pauses ; 20 s par défaut. */
export function medianCardMs(durations: number[]): number {
  const d = durations.map((x) => Math.min(90_000, Math.max(3_000, x))).sort((a, b) => a - b);
  return d.length >= 10 ? d[Math.floor(d.length / 2)] : 20_000;
}

// ---------- entraînement par dossier ----------

export interface FocusState {
  now: number;
  /** Part de cartes « points faibles » (0–1). */
  ratio: number;
  /** Cartes déjà montrées pendant ce tour. */
  seen: Set<string>;
  buried: Set<string>;
  /** Dernières cartes montrées, pour éviter une répétition immédiate. */
  recentIds: string[];
  retention?: number;
}

export function pickFocus(pool: Cand[], st: FocusState, rng: () => number = Math.random): Cand | null {
  const now = new Date(st.now);
  const candidates = () => pool.filter((c) => !st.seen.has(c.card.id) && !st.buried.has(c.note.id));
  let avail = candidates();
  if (avail.length === 0) {
    // Tour terminé : on repart de zéro.
    st.seen.clear();
    st.buried.clear();
    avail = candidates();
  }
  if (avail.length === 0) return null;
  const spaced = avail.filter((c) => !st.recentIds.includes(c.card.id));
  if (spaced.length) avail = spaced;

  const weak = avail
    .map((c) => ({ c, w: weakness(c.card, now, st.retention) }))
    .filter((x) => x.w > 0);
  if (weak.length && rng() < st.ratio) {
    const weights = weak.map((x) => Math.max(x.w, 0.02) ** 2);
    let r = rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weak.length; i++) {
      r -= weights[i];
      if (r <= 0) return weak[i].c;
    }
    return weak[weak.length - 1].c;
  }
  return avail[Math.floor(rng() * avail.length)];
}
