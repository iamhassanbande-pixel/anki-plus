import Dexie, { type EntityTable } from "dexie";
import { createEmptyCard, type Card as FsrsCard, type Grade } from "ts-fsrs";

export interface Deck {
  id: number;
  /** Les sous-paquets s'écrivent « Maths::Analyse ». */
  name: string;
  createdAt: Date;
}

export type NoteType = "basic" | "reversed" | "cloze" | "typed";

export const NOTE_TYPE_LABEL: Record<NoteType, string> = {
  basic: "Basique",
  reversed: "Recto-verso",
  cloze: "Trous",
  typed: "Saisie",
};

/** Le contenu : une note génère une ou plusieurs cartes à réviser. */
export interface Note {
  id: number;
  deckId: number;
  type: NoteType;
  front: string;
  back: string;
  tags: string[];
  /** Les formules entre $…$ sont écrites en syntaxe Mathematica au lieu de LaTeX. */
  mathematica: boolean;
  createdAt: Date;
}

export interface CardRec {
  id: number;
  noteId: number;
  /** Copie de note.deckId, indexée pour les requêtes. */
  deckId: number;
  /** basic/typed : 0 ; recto-verso : 0 (recto→verso) ou 1 ; trous : numéro du trou. */
  ord: number;
  createdAt: Date;
  /** Copie de fsrs.due, indexée pour les requêtes. */
  due: Date;
  fsrs: FsrsCard;
  /** Dernière réponse donnée (1 = À revoir … 4 = Facile). */
  lastRating?: Grade;
  /** Carte mise de côté : jamais proposée tant qu'elle n'est pas réactivée. */
  suspended?: boolean;
}

export interface ImageRec {
  id: number;
  /** Data URL JPEG compressée. */
  data: string;
}

export interface ReviewRec {
  id: number;
  cardId: number;
  rating: Grade;
  reviewedAt: Date;
  durationMs: number;
  /** État FSRS de la carte avant la réponse (0 = nouvelle). Absent des anciennes entrées. */
  state?: number;
}

export interface SettingRec {
  key: string;
  value: unknown;
}

export type NoteInput = Pick<Note, "deckId" | "type" | "front" | "back" | "tags" | "mathematica">;

/** Numéros de trous {{cN::…}} présents dans le texte, triés. */
export function clozeNumbers(text: string): number[] {
  const nums = new Set<number>();
  for (const m of text.matchAll(/\{\{c(\d+)::/g)) nums.add(Number(m[1]));
  return [...nums].sort((a, b) => a - b);
}

class AppDB extends Dexie {
  decks!: EntityTable<Deck, "id">;
  notes!: EntityTable<Note, "id">;
  cards!: EntityTable<CardRec, "id">;
  reviews!: EntityTable<ReviewRec, "id">;
  images!: EntityTable<ImageRec, "id">;
  settings!: EntityTable<SettingRec, "key">;

  constructor() {
    super("anki-plus");
    this.version(1).stores({
      decks: "++id, name",
      cards: "++id, deckId, due, *tags",
      reviews: "++id, cardId, reviewedAt",
    });
    // v2 : séparation note / carte, images.
    this.version(2)
      .stores({
        decks: "++id, name",
        notes: "++id, deckId, *tags",
        cards: "++id, noteId, deckId, due",
        reviews: "++id, cardId, reviewedAt",
        images: "++id",
      })
      .upgrade(async (tx) => {
        const cards = tx.table("cards");
        const notes = tx.table("notes");
        for (const c of await cards.toArray()) {
          const cloze = clozeNumbers(c.front ?? "");
          const noteId = await notes.add({
            deckId: c.deckId,
            type: cloze.length ? "cloze" : "basic",
            front: c.front ?? "",
            back: c.back ?? "",
            tags: c.tags ?? [],
            mathematica: !!c.mathematica,
            createdAt: c.createdAt,
          });
          await cards.put({ id: c.id, deckId: c.deckId, createdAt: c.createdAt, due: c.due, fsrs: c.fsrs, noteId, ord: cloze[0] ?? 0 });
        }
      });
    // v3 : réglages ; tous les dossiers parents existent réellement.
    this.version(3)
      .stores({
        decks: "++id, name",
        notes: "++id, deckId, *tags",
        cards: "++id, noteId, deckId, due",
        reviews: "++id, cardId, reviewedAt",
        images: "++id",
        settings: "key",
      })
      .upgrade(async (tx) => {
        const decks = tx.table("decks");
        const all = await decks.toArray();
        const names = new Set<string>(all.map((d) => d.name));
        for (const d of all) {
          const parts = d.name.split("::");
          for (let i = 1; i < parts.length; i++) {
            const parent = parts.slice(0, i).join("::");
            if (!names.has(parent)) {
              names.add(parent);
              await decks.add({ name: parent, createdAt: new Date() });
            }
          }
        }
      });
  }
}

export const db = new AppDB();

// ---------- notes et cartes ----------

function normalizeType(n: Pick<Note, "type" | "front">): NoteType {
  if (clozeNumbers(n.front).length) return "cloze";
  return n.type === "cloze" ? "basic" : n.type;
}

/** Les cartes dont la note a besoin. */
export function neededOrds(n: Pick<Note, "type" | "front">): number[] {
  if (n.type === "cloze") return clozeNumbers(n.front);
  return n.type === "reversed" ? [0, 1] : [0];
}

/** Crée les cartes manquantes, supprime celles en trop, aligne le paquet. */
async function syncCards(noteId: number) {
  const note = await db.notes.get(noteId);
  if (!note) return;
  const ords = neededOrds(note);
  const existing = await db.cards.where("noteId").equals(noteId).toArray();
  const now = new Date();
  for (const c of existing) {
    if (!ords.includes(c.ord)) await db.cards.delete(c.id);
    else if (c.deckId !== note.deckId) await db.cards.update(c.id, { deckId: note.deckId });
  }
  for (const ord of ords) {
    if (existing.some((c) => c.ord === ord)) continue;
    const fsrs = createEmptyCard(now);
    await db.cards.add({ noteId, deckId: note.deckId, ord, createdAt: now, due: fsrs.due, fsrs } as CardRec);
  }
}

export function createNote(input: NoteInput): Promise<number> {
  return db.transaction("rw", db.notes, db.cards, async () => {
    const id = await db.notes.add({ ...input, type: normalizeType(input), createdAt: new Date() } as Note);
    await syncCards(id);
    return id;
  });
}

export function updateNote(id: number, input: NoteInput) {
  return db.transaction("rw", db.notes, db.cards, async () => {
    await db.notes.update(id, { ...input, type: normalizeType(input) });
    await syncCards(id);
  });
}

export const moveNote = (id: number, deckId: number) =>
  db.transaction("rw", db.notes, db.cards, async () => {
    await db.notes.update(id, { deckId });
    await syncCards(id);
  });

/** Suspend ou réactive toutes les cartes d'une note. */
export const setNoteSuspended = (noteId: number, suspended: boolean) =>
  db.cards.where("noteId").equals(noteId).modify({ suspended });

export async function duplicateNote(id: number): Promise<number | undefined> {
  const n = await db.notes.get(id);
  if (!n) return;
  return createNote({ deckId: n.deckId, type: n.type, front: n.front, back: n.back, tags: n.tags, mathematica: n.mathematica });
}

export async function deleteNote(id: number) {
  await db.transaction("rw", db.notes, db.cards, async () => {
    await db.cards.where("noteId").equals(id).delete();
    await db.notes.delete(id);
  });
  await gcImages();
}

export async function deleteDeck(id: number) {
  await db.transaction("rw", db.decks, db.notes, db.cards, async () => {
    const noteIds = await db.notes.where("deckId").equals(id).primaryKeys();
    await db.cards.where("noteId").anyOf(noteIds).delete();
    await db.notes.bulkDelete(noteIds);
    await db.decks.delete(id);
  });
  await gcImages();
}

// ---------- dossiers ----------

export const SEP = "::";

/** Crée le dossier et tous ses parents manquants ; renvoie l'id du dossier. */
export async function ensureDeckPath(path: string): Promise<number> {
  const parts = path.split(SEP).map((s) => s.trim()).filter(Boolean);
  let id = 0;
  for (let i = 1; i <= parts.length; i++) {
    const name = parts.slice(0, i).join(SEP);
    const existing = await db.decks.where("name").equals(name).first();
    id = existing ? existing.id : ((await db.decks.add({ name, createdAt: new Date() } as never)) as number);
  }
  return id;
}

const inFolder = (name: string, path: string) => name === path || name.startsWith(path + SEP);

/** Renomme le dernier segment du chemin, sous-dossiers compris. */
export async function renameFolder(path: string, newName: string) {
  const clean = newName.replaceAll(SEP, ":").trim();
  if (!clean) return;
  const parts = path.split(SEP);
  parts[parts.length - 1] = clean;
  const newPath = parts.join(SEP);
  if (newPath === path) return;
  await db.transaction("rw", db.decks, async () => {
    if (await db.decks.filter((d) => inFolder(d.name, newPath)).first()) throw new Error("Ce nom existe déjà.");
    for (const d of await db.decks.filter((x) => inFolder(x.name, path)).toArray()) {
      await db.decks.update(d.id, { name: newPath + d.name.slice(path.length) });
    }
  });
}

/** Supprime le dossier, ses sous-dossiers et toutes leurs cartes. */
export async function deleteFolder(path: string) {
  const decks = (await db.decks.filter((d) => inFolder(d.name, path)).toArray()).sort((a, b) => b.name.length - a.name.length);
  for (const d of decks) await deleteDeck(d.id);
}

export async function findDuplicate(front: string, excludeId?: number) {
  const f = front.trim();
  return db.notes.filter((n) => n.id !== excludeId && n.front.trim() === f).first();
}

// ---------- images ----------

export const IMG_TOKEN = /\[\[img:(\d+)\]\]/g;

/** Supprime les images qu'aucune note ne référence plus. */
export async function gcImages() {
  const used = new Set<number>();
  await db.notes.each((n) => {
    for (const m of (n.front + "\n" + n.back).matchAll(IMG_TOKEN)) used.add(Number(m[1]));
  });
  const orphans = (await db.images.toCollection().primaryKeys()).filter((id) => !used.has(id));
  if (orphans.length) await db.images.bulkDelete(orphans);
}

// ---------- divers ----------

/** Le paquet et tous ses sous-paquets. */
export function deckFamily(decks: Deck[], deckId: number): number[] {
  const root = decks.find((d) => d.id === deckId);
  if (!root) return [];
  return decks.filter((d) => d.id === root.id || d.name.startsWith(root.name + "::")).map((d) => d.id);
}

export function parseTags(s: string): string[] {
  return [...new Set(s.split(/[\s,#]+/).filter(Boolean).map((t) => t.toLowerCase()))];
}
