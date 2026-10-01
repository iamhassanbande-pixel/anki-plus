import Dexie, { type EntityTable } from "dexie";
import { createEmptyCard, type Card as FsrsCard, type Grade } from "ts-fsrs";

export interface Deck {
  id: number;
  /** Les sous-paquets s'écrivent « Maths::Analyse ». */
  name: string;
  createdAt: Date;
}

export interface CardRec {
  id: number;
  deckId: number;
  front: string;
  back: string;
  tags: string[];
  /** Les formules entre $…$ sont écrites en syntaxe Mathematica au lieu de LaTeX. */
  mathematica: boolean;
  createdAt: Date;
  /** Copie de fsrs.due, indexée pour les requêtes. */
  due: Date;
  fsrs: FsrsCard;
}

export interface ReviewRec {
  id: number;
  cardId: number;
  rating: Grade;
  reviewedAt: Date;
  durationMs: number;
}

class AppDB extends Dexie {
  decks!: EntityTable<Deck, "id">;
  cards!: EntityTable<CardRec, "id">;
  reviews!: EntityTable<ReviewRec, "id">;

  constructor() {
    super("anki-plus");
    this.version(1).stores({
      decks: "++id, name",
      cards: "++id, deckId, due, *tags",
      reviews: "++id, cardId, reviewedAt",
    });
  }
}

export const db = new AppDB();

export async function addCard(input: {
  deckId: number;
  front: string;
  back: string;
  tags: string[];
  mathematica: boolean;
}) {
  const now = new Date();
  const fsrs = createEmptyCard(now);
  return db.cards.add({ ...input, createdAt: now, due: fsrs.due, fsrs } as CardRec);
}

/** Le paquet et tous ses sous-paquets. */
export function deckFamily(decks: Deck[], deckId: number): number[] {
  const root = decks.find((d) => d.id === deckId);
  if (!root) return [];
  return decks.filter((d) => d.id === root.id || d.name.startsWith(root.name + "::")).map((d) => d.id);
}

export function parseTags(s: string): string[] {
  return [...new Set(s.split(/[\s,#]+/).filter(Boolean).map((t) => t.toLowerCase()))];
}
