// Migration des données « v3 » (identifiants numériques 1, 2, 3…) vers des UUID.
// Sert à deux endroits : la base locale de l'ancienne version, et l'import d'anciennes sauvegardes JSON.

import Dexie from "dexie";
import { newId } from "./id";
import type { AppDB } from "./db";

type Row = Record<string, unknown>;

export interface LegacyData {
  decks: Row[];
  notes: Row[];
  cards: Row[];
  reviews: Row[];
  images: Row[];
  settings: Row[];
}

const LEGACY_DB_NAME = "anki-plus";
const FLAG = "anki-plus:legacy-migrated";

/** Remplace les identifiants numériques par des UUID et réécrit toutes les références. */
export function convertLegacy(src: LegacyData): LegacyData {
  const map = (rows: Row[]) => new Map(rows.map((r) => [r.id as number, newId()]));
  const deckIds = map(src.decks);
  const noteIds = map(src.notes);
  const cardIds = map(src.cards);
  const imageIds = map(src.images);

  const fixTokens = (s: unknown) =>
    String(s ?? "").replace(/\[\[img:(\d+)\]\]/g, (m, n) => (imageIds.has(Number(n)) ? `[[img:${imageIds.get(Number(n))}]]` : m));

  const decks = src.decks.map((d) => ({ ...d, id: deckIds.get(d.id as number) }));
  const images = src.images.map((i) => ({ ...i, id: imageIds.get(i.id as number) }));
  const notes = src.notes
    .filter((n) => deckIds.has(n.deckId as number))
    .map((n) => ({ ...n, id: noteIds.get(n.id as number), deckId: deckIds.get(n.deckId as number), front: fixTokens(n.front), back: fixTokens(n.back) }));
  const liveNotes = new Set(notes.map((n) => n.id));
  const cards = src.cards
    .filter((c) => liveNotes.has(noteIds.get(c.noteId as number)))
    .map((c) => ({ ...c, id: cardIds.get(c.id as number), noteId: noteIds.get(c.noteId as number), deckId: deckIds.get(c.deckId as number) }));
  const liveCards = new Set(cards.map((c) => c.id));
  const reviews = src.reviews
    .filter((r) => liveCards.has(cardIds.get(r.cardId as number)))
    .map((r) => ({ ...r, id: newId(), cardId: cardIds.get(r.cardId as number) }));

  return { decks, notes, cards, reviews, images, settings: src.settings };
}

const hasLocalStorage = () => {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
};

/**
 * Au premier lancement de la nouvelle version : recopie l'ancienne base (« anki-plus ») dans la nouvelle,
 * avec des UUID. L'ancienne base n'est pas touchée (copie de sécurité).
 */
export async function migrateFromLegacyDb(target: AppDB): Promise<{ migrated: boolean }> {
  if (hasLocalStorage() && localStorage.getItem(FLAG)) return { migrated: false };
  const done = () => hasLocalStorage() && localStorage.setItem(FLAG, "1");

  if ((await target.notes.count()) > 0 || (await target.decks.count()) > 0 || !(await Dexie.exists(LEGACY_DB_NAME))) {
    done();
    return { migrated: false };
  }

  const legacy = new Dexie(LEGACY_DB_NAME);
  try {
    await legacy.open();
    const read = async (name: string): Promise<Row[]> => (legacy.tables.some((t) => t.name === name) ? ((await legacy.table(name).toArray()) as Row[]) : []);
    const data = convertLegacy({
      decks: await read("decks"),
      notes: await read("notes"),
      cards: await read("cards"),
      reviews: await read("reviews"),
      images: await read("images"),
      settings: await read("settings"),
    });
    await target.transaction("rw", [target.decks, target.notes, target.cards, target.reviews, target.images, target.settings], async () => {
      await target.decks.bulkAdd(data.decks as never[]);
      await target.notes.bulkAdd(data.notes as never[]);
      await target.cards.bulkAdd(data.cards as never[]);
      await target.reviews.bulkAdd(data.reviews as never[]);
      await target.images.bulkAdd(data.images as never[]);
      await target.settings.bulkAdd(data.settings as never[]);
    });
    done();
    return { migrated: true };
  } finally {
    legacy.close();
  }
}
