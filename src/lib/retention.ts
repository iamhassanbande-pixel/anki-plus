// Rétention visée par dossier : la probabilité de se souvenir d'une carte le jour où elle revient.
// Un dossier peut avoir la sienne ; ses sous-dossiers en héritent ; sinon c'est le réglage général.

import { SEP, type Deck } from "./db";

export const RETENTION_MIN = 0.8;
export const RETENTION_MAX = 0.97;

export const clampRetention = (r: number) => Math.min(RETENTION_MAX, Math.max(RETENTION_MIN, Math.round(r * 100) / 100));

const valid = (r: unknown): r is number => typeof r === "number" && r >= RETENTION_MIN - 1e-9 && r <= RETENTION_MAX + 1e-9;

/** Rétention applicable à chaque dossier (id → valeur) : la sienne, sinon celle du plus proche parent, sinon `fallback`. */
export function effectiveRetention(decks: Deck[], fallback: number): Map<string, number> {
  const own = new Map<string, number>();
  for (const d of decks) if (valid(d.retention)) own.set(d.name, d.retention);
  const out = new Map<string, number>();
  for (const d of decks) {
    let value = fallback;
    for (let p: string | null = d.name; p; p = p.includes(SEP) ? p.slice(0, p.lastIndexOf(SEP)) : null) {
      const r = own.get(p);
      if (r !== undefined) {
        value = r;
        break;
      }
    }
    out.set(d.id, value);
  }
  return out;
}
