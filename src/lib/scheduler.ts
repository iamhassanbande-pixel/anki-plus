import { fsrs, generatorParameters, Rating, State, type FSRS, type Grade } from "ts-fsrs";
import { db, type CardRec, type Confidence } from "./db";
import { getFsrsWeights, weightsKey } from "./fsrs-weights";
import { newId } from "./id";
import { DEFAULT_SETTINGS } from "./settings";

export const GRADES: { grade: Grade; label: string; style: string }[] = [
  { grade: Rating.Again, label: "À revoir", style: "bg-rate-again text-on-rate" },
  { grade: Rating.Hard, label: "Difficile", style: "bg-rate-hard text-on-rate" },
  { grade: Rating.Good, label: "Bon", style: "bg-rate-good text-on-rate" },
  { grade: Rating.Easy, label: "Facile", style: "bg-rate-easy text-on-rate" },
];

// Le fuzz et l'échéance sont gérés ici (lissage de charge), pas par ts-fsrs.
const cache = new Map<string, FSRS>();
function scheduler(retention: number): FSRS {
  const r = Math.round(retention * 1000);
  const key = `${r}|${weightsKey()}`;
  let s = cache.get(key);
  if (!s) {
    const w = getFsrsWeights();
    // Paramètres personnalisés (optimisation sur l'historique) si présents, sinon valeurs par défaut de FSRS.
    s = fsrs(generatorParameters({ request_retention: r / 1000, enable_fuzz: false, ...(w ? { w: [...w] } : {}) }));
    cache.set(key, s);
  }
  return s;
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());

/** Probabilité de se souvenir de la carte maintenant (0 pour une carte jamais vue). */
export function retrievability(card: CardRec, now = new Date(), retention = DEFAULT_SETTINGS.retention): number {
  const f = card.fsrs;
  if (f.state === State.New || f.reps === 0 || !f.last_review) return 0;
  // Même calcul que FSRS.get_retrievability (jours entiers écoulés, courbe de l'oubli), sans recopier la carte :
  // appelé pour chaque carte à chaque affichage de l'accueil, la différence se voit avec des milliers de cartes.
  const days = Math.max(Math.floor((now.getTime() - new Date(f.last_review).getTime()) / 86_400_000), 0);
  return scheduler(retention).forgetting_curve(days, +f.stability.toFixed(8));
}

/**
 * Probabilité de réussite à enregistrer avec la révision : seulement pour une carte en révision, revue au moins un jour
 * plus tôt (même périmètre que ce que l'optimiseur sait juger). Arrondie à 4 décimales pour alléger l'historique.
 */
export function predictedRecall(card: CardRec, now = new Date(), retention = DEFAULT_SETTINGS.retention): number | undefined {
  const f = card.fsrs;
  if (f.state !== State.Review || !f.last_review) return undefined;
  if (now.getTime() - new Date(f.last_review).getTime() < 86_400_000) return undefined;
  return Math.round(retrievability(card, now, retention) * 10_000) / 10_000;
}

export function formatInterval(from: Date, to: Date): string {
  const min = Math.max(1, Math.round((to.getTime() - from.getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  return formatDays(Math.round(h / 24));
}

export function formatDays(d: number): string {
  if (d < 30) return `${d} j`;
  if (d < 365) return `${(d / 30).toFixed(1).replace(/\.0$/, "")} mois`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, "")} an`;
}

/** Intervalle prévu pour chacune des 4 réponses. */
export function previewIntervals(card: CardRec, now = new Date(), retention = DEFAULT_SETTINGS.retention): Record<Grade, string> {
  const rec = scheduler(retention).repeat(card.fsrs, now);
  const out = {} as Record<Grade, string>;
  for (const { grade } of GRADES) {
    const next = rec[grade].card;
    out[grade] = next.state === State.Review && next.scheduled_days >= 1 ? formatDays(next.scheduled_days) : formatInterval(now, next.due);
  }
  return out;
}

/** Plage de jours autorisée autour d'un intervalle (même règle que Anki / FSRS). */
export function fuzzRange(interval: number, maxInterval = 36500): [number, number] {
  if (interval < 2.5) return [Math.round(interval), Math.round(interval)];
  const ranges = [
    { start: 2.5, end: 7, factor: 0.15 },
    { start: 7, end: 20, factor: 0.1 },
    { start: 20, end: Infinity, factor: 0.05 },
  ];
  let delta = 1;
  for (const r of ranges) delta += r.factor * Math.max(Math.min(interval, r.end) - r.start, 0);
  const hi = Math.min(Math.round(interval + delta), maxInterval);
  const lo = Math.min(Math.max(2, Math.round(interval - delta)), hi);
  return [lo, hi];
}

/** Parmi les jours autorisés, le moins chargé en révisions (à égalité : le plus proche de l'intervalle idéal). */
async function lightestDay(interval: number, now: Date): Promise<number> {
  const [lo, hi] = fuzzRange(interval);
  if (lo === hi) return lo;
  let best = lo;
  let bestLoad = Infinity;
  for (let d = lo; d <= hi; d++) {
    const from = startOfDay(addDays(now, d));
    const to = startOfDay(addDays(now, d + 1));
    const load = await db.cards.where("due").between(from, to, true, false).count();
    if (load < bestLoad || (load === bestLoad && Math.abs(d - interval) < Math.abs(best - interval))) {
      best = d;
      bestLoad = load;
    }
  }
  return best;
}

/** Applique une réponse, enregistre la carte et l'historique. */
export async function reviewCard(
  card: CardRec,
  grade: Grade,
  durationMs: number,
  retention = DEFAULT_SETTINGS.retention,
  confidence?: Confidence,
  opts: { probe?: boolean } = {},
): Promise<{ card: CardRec; reviewId: string }> {
  const now = new Date();
  const r = predictedRecall(card, now, retention);
  const { card: next } = scheduler(retention).next(card.fsrs, now, grade);
  // Une carte à long terme est due dès le début du jour choisi : la révision du matin la trouve.
  if (next.state === State.Review && next.scheduled_days >= 1) {
    next.due = startOfDay(addDays(now, await lightestDay(next.scheduled_days, now)));
  }
  const updated: CardRec = { ...card, fsrs: next, due: next.due, lastRating: grade };
  const reviewId = await db.transaction("rw", db.cards, db.reviews, async () => {
    // Seuls les champs de planification sont écrits : un déplacement ou une synchro survenus pendant la session ne sont pas écrasés.
    await db.cards.update(card.id, { fsrs: next, due: next.due, lastRating: grade });
    const id = newId();
    await db.reviews.add({ id, cardId: card.id, rating: grade, reviewedAt: now, durationMs, state: card.fsrs.state, ivl: card.fsrs.scheduled_days, ...(confidence ? { conf: confidence } : {}), ...(r === undefined ? {} : { r }), ...(opts.probe ? { probe: true as const } : {}) });
    return id;
  });
  return { card: updated, reviewId };
}

/** Annule une réponse : restaure la carte d'avant et efface l'entrée d'historique. */
export async function undoReview(previous: CardRec, reviewId: string) {
  await db.transaction("rw", db.cards, db.reviews, async () => {
    await db.cards.update(previous.id, { fsrs: previous.fsrs, due: previous.due, lastRating: previous.lastRating });
    await db.reviews.delete(reviewId);
  });
}

export { State };
