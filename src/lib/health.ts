import { State } from "ts-fsrs";
import type { CardRec } from "./db";
import { weakness } from "./session";

/** État d'un ensemble de cartes (un dossier, un sous-arbre). Les cartes suspendues sont comptées à part. */
export interface Health {
  /** Cartes actives (hors suspendues). */
  total: number;
  /** Dues maintenant (cartes déjà vues). */
  due: number;
  fresh: number;
  learning: number;
  /** Révision, intervalle < 21 jours. */
  young: number;
  /** Révision, intervalle ≥ 21 jours. */
  mature: number;
  /** Cartes vues dont la faiblesse dépasse FRAGILE_AT. */
  fragile: number;
  suspended: number;
  /** Cartes déjà vues (base du taux de fragilité). */
  seen: number;
}

export const FRAGILE_AT = 0.5;
export const MATURE_DAYS = 21;

export const emptyHealth = (): Health => ({ total: 0, due: 0, fresh: 0, learning: 0, young: 0, mature: 0, fragile: 0, suspended: 0, seen: 0 });

export function addCard(h: Health, c: CardRec, now: Date, retention?: number) {
  if (c.suspended) {
    h.suspended++;
    return;
  }
  h.total++;
  const s = c.fsrs.state;
  if (s === State.New) {
    h.fresh++;
    return;
  }
  h.seen++;
  if (c.due.getTime() <= now.getTime()) h.due++;
  if (s === State.Learning || s === State.Relearning) h.learning++;
  else if (c.fsrs.scheduled_days < MATURE_DAYS) h.young++;
  else h.mature++;
  if (weakness(c, now, retention) >= FRAGILE_AT) h.fragile++;
}

export function mergeHealth(into: Health, from: Health) {
  for (const k of Object.keys(into) as (keyof Health)[]) into[k] += from[k];
}

export function healthByDeck(cards: CardRec[], now: Date, retention?: number): Map<number, Health> {
  const out = new Map<number, Health>();
  for (const c of cards) {
    let h = out.get(c.deckId);
    if (!h) out.set(c.deckId, (h = emptyHealth()));
    addCard(h, c, now, retention);
  }
  return out;
}
