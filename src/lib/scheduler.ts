import { fsrs, generatorParameters, Rating, State, type Grade } from "ts-fsrs";
import { db, type CardRec } from "./db";

const scheduler = fsrs(generatorParameters({ enable_fuzz: true }));

export const GRADES: { grade: Grade; label: string; style: string }[] = [
  { grade: Rating.Again, label: "À revoir", style: "bg-red-600 hover:bg-red-500" },
  { grade: Rating.Hard, label: "Difficile", style: "bg-orange-500 hover:bg-orange-400" },
  { grade: Rating.Good, label: "Bon", style: "bg-green-600 hover:bg-green-500" },
  { grade: Rating.Easy, label: "Facile", style: "bg-sky-600 hover:bg-sky-500" },
];

export function formatInterval(from: Date, to: Date): string {
  const min = Math.max(1, Math.round((to.getTime() - from.getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} j`;
  if (d < 365) return `${(d / 30).toFixed(1).replace(/\.0$/, "")} mois`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, "")} an`;
}

/** Intervalle prévu pour chacune des 4 réponses. */
export function previewIntervals(card: CardRec, now = new Date()): Record<Grade, string> {
  const rec = scheduler.repeat(card.fsrs, now);
  const out = {} as Record<Grade, string>;
  for (const { grade } of GRADES) out[grade] = formatInterval(now, rec[grade].card.due);
  return out;
}

/** Applique une réponse, enregistre la carte et l'historique. */
export async function reviewCard(card: CardRec, grade: Grade, durationMs: number): Promise<{ card: CardRec; reviewId: number }> {
  const now = new Date();
  const { card: next } = scheduler.next(card.fsrs, now, grade);
  const updated: CardRec = { ...card, fsrs: next, due: next.due };
  const reviewId = await db.transaction("rw", db.cards, db.reviews, async () => {
    await db.cards.put(updated);
    return db.reviews.add({ cardId: card.id, rating: grade, reviewedAt: now, durationMs } as never);
  });
  return { card: updated, reviewId };
}

/** Annule une réponse : restaure la carte d'avant et efface l'entrée d'historique. */
export async function undoReview(previous: CardRec, reviewId: number) {
  await db.transaction("rw", db.cards, db.reviews, async () => {
    await db.cards.put(previous);
    await db.reviews.delete(reviewId);
  });
}

export { State };
