import Dexie, { type EntityTable, type Transaction } from "dexie";
import { createEmptyCard, type Card as FsrsCard, type Grade } from "ts-fsrs";
import { newId } from "./id";
import { migrateFromLegacyDb } from "./legacy";

/** Champs ajoutés automatiquement à chaque enregistrement pour la synchronisation. */
interface Syncable {
  /** Dernière modification locale (ms). Départage deux versions : la plus récente gagne. */
  updatedAt?: number;
  /** 1 = modifié depuis le dernier envoi au serveur. */
  _dirty?: 1;
}

export interface Deck extends Syncable {
  id: string;
  /** Les sous-paquets s'écrivent « Maths::Analyse ». */
  name: string;
  createdAt: Date;
  /** Jour de l'examen « AAAA-MM-JJ ». Les sous-dossiers en héritent, sauf s'ils ont leur propre date. */
  examDate?: string;
  /** Rétention visée propre à ce dossier (0,80–0,97) ; héritée par les sous-dossiers. Absente : réglage général. */
  retention?: number;
}

export type NoteType = "basic" | "reversed" | "cloze" | "typed";

export const NOTE_TYPE_LABEL: Record<NoteType, string> = {
  basic: "Basique",
  reversed: "Recto-verso",
  cloze: "Trous",
  typed: "Saisie",
};

/** Le contenu : une note génère une ou plusieurs cartes à réviser. */
export interface Note extends Syncable {
  id: string;
  deckId: string;
  type: NoteType;
  front: string;
  back: string;
  tags: string[];
  /** Les formules entre $…$ sont écrites en syntaxe Mathematica au lieu de LaTeX. */
  mathematica: boolean;
  createdAt: Date;
}

export interface CardRec extends Syncable {
  id: string;
  noteId: string;
  /** Copie de note.deckId, indexée pour les requêtes. */
  deckId: string;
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

export interface ImageRec extends Syncable {
  id: string;
  /** Data URL JPEG compressée. */
  data: string;
}

/** Avant de voir la réponse : « Je sais » (sure) ou « Pas sûr » (unsure). */
export type Confidence = "sure" | "unsure";

export interface ReviewRec extends Syncable {
  id: string;
  cardId: string;
  rating: Grade;
  reviewedAt: Date;
  durationMs: number;
  /** État FSRS de la carte avant la réponse (0 = nouvelle). Absent des anciennes entrées. */
  state?: number;
  /** Intervalle (jours) de la carte avant la réponse : sert à isoler les cartes « anciennes ». Absent des anciennes entrées. */
  ivl?: number;
  /** Confiance annoncée avant la réponse ; absente si non demandée (nouvelle carte, saisie, réglage désactivé). */
  conf?: Confidence;
  /**
   * Probabilité de réussite prédite par FSRS juste avant la réponse (0–1). Enregistrée seulement pour une carte déjà
   * en révision, revue au moins un jour après la précédente : c'est ce qu'on peut juger (ni apprentissage, ni même jour).
   */
  r?: number;
  /** Carte de contrôle : tirée au hasard hors planning pour mesurer l'oubli réel, sans le biais du planning. */
  probe?: true;
}

export interface SettingRec extends Syncable {
  key: string;
  value: unknown;
}

/** Suppression locale à répercuter sur le serveur. */
export interface Tombstone {
  /** « kind:id » */
  key: string;
  kind: Kind;
  id: string;
  at: number;
}

export type Kind = "decks" | "notes" | "cards" | "reviews" | "images" | "settings";
export const KINDS: Kind[] = ["decks", "notes", "cards", "reviews", "images", "settings"];

export type NoteInput = Pick<Note, "deckId" | "type" | "front" | "back" | "tags" | "mathematica">;

/** Numéros de trous {{cN::…}} présents dans le texte, triés. */
export function clozeNumbers(text: string): number[] {
  const nums = new Set<number>();
  for (const m of text.matchAll(/\{\{c(\d+)::/g)) nums.add(Number(m[1]));
  return [...nums].sort((a, b) => a - b);
}

// ---------- suivi des modifications (synchronisation) ----------

/** Seuls ces réglages sont synchronisés (réglages « app », temps du jour, échéances d'examen) ; les autres restent sur l'appareil. */
export const isSyncedSetting = (key: string) => key === "app" || key.startsWith("daily:") || key.startsWith("exam:");

type SyncTrans = Transaction & { isSync?: boolean; _notified?: boolean; _tombs?: Tombstone[] };

const listeners = new Set<() => void>();
/** Appelle `fn` après chaque transaction qui a modifié des données (hors synchronisation). */
export function onLocalChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export class AppDB extends Dexie {
  decks!: EntityTable<Deck, "id">;
  notes!: EntityTable<Note, "id">;
  cards!: EntityTable<CardRec, "id">;
  reviews!: EntityTable<ReviewRec, "id">;
  images!: EntityTable<ImageRec, "id">;
  settings!: EntityTable<SettingRec, "key">;
  tombstones!: EntityTable<Tombstone, "key">;

  constructor(name = "anki-plus-v4", opts: { migrateLegacy?: boolean } = { migrateLegacy: true }) {
    super(name);
    // Identifiants UUID (texte) : la base « anki-plus » d'avant utilisait des numéros, d'où le nouveau nom.
    this.version(1).stores({
      decks: "id, name, _dirty",
      notes: "id, deckId, *tags, _dirty",
      cards: "id, noteId, deckId, due, _dirty",
      reviews: "id, cardId, reviewedAt, _dirty",
      images: "id, _dirty",
      settings: "key, _dirty",
      tombstones: "key",
    });
    this.installSyncHooks();
    if (opts.migrateLegacy) this.on("ready", () => migrateFromLegacyDb(this));
  }

  private installSyncHooks() {
    const tables: [Kind, EntityTable<{ updatedAt?: number; _dirty?: 1 } & Record<string, unknown>, never>][] = [
      ["decks", this.decks as never],
      ["notes", this.notes as never],
      ["cards", this.cards as never],
      ["reviews", this.reviews as never],
      ["images", this.images as never],
      ["settings", this.settings as never],
    ];
    const notify = (trans: SyncTrans) => {
      if (trans._notified) return;
      trans._notified = true;
      trans.on("complete", () => listeners.forEach((l) => l()));
    };
    const skip = (kind: Kind, row: object) => kind === "settings" && !isSyncedSetting(String((row as { key?: unknown }).key));

    for (const [kind, table] of tables) {
      table.hook("creating", (_pk, obj, trans) => {
        if ((trans as SyncTrans).isSync || skip(kind, obj)) return;
        obj.updatedAt = Date.now();
        obj._dirty = 1;
        notify(trans as SyncTrans);
      });
      table.hook("updating", (_mods, _pk, obj, trans) => {
        if ((trans as SyncTrans).isSync || skip(kind, obj)) return;
        notify(trans as SyncTrans);
        return { updatedAt: Date.now(), _dirty: 1 };
      });
      table.hook("deleting", (pk, obj, trans) => {
        const t = trans as SyncTrans;
        if (t.isSync || skip(kind, obj)) return;
        if (!t._tombs) {
          t._tombs = [];
          t.on("complete", () => void this.tombstones.bulkPut(t._tombs!));
        }
        t._tombs.push({ key: `${kind}:${pk}`, kind, id: String(pk), at: Date.now() });
        notify(t);
      });
    }
  }

  /** Exécute `fn` dans une transaction dont les écritures ne sont PAS marquées « à envoyer » (données venant du serveur). */
  syncTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.transaction("rw", [this.decks, this.notes, this.cards, this.reviews, this.images, this.settings, this.tombstones], async (tx) => {
      (tx as SyncTrans).isSync = true;
      return fn();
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
async function syncCards(noteId: string) {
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
    await db.cards.add({ id: newId(), noteId, deckId: note.deckId, ord, createdAt: now, due: fsrs.due, fsrs });
  }
}

/** Horodatage strictement croissant : les notes créées à la suite (import) gardent leur ordre. */
let lastCreated = 0;
const nextCreatedAt = () => new Date((lastCreated = Math.max(Date.now(), lastCreated + 1)));

export function createNote(input: NoteInput): Promise<string> {
  return db.transaction("rw", db.notes, db.cards, async () => {
    const id = newId();
    await db.notes.add({ ...input, id, type: normalizeType(input), createdAt: nextCreatedAt() });
    await syncCards(id);
    return id;
  });
}

export function updateNote(id: string, input: NoteInput) {
  return db.transaction("rw", db.notes, db.cards, async () => {
    await db.notes.update(id, { ...input, type: normalizeType(input) });
    await syncCards(id);
  });
}

export const moveNote = (id: string, deckId: string) =>
  db.transaction("rw", db.notes, db.cards, async () => {
    await db.notes.update(id, { deckId });
    await syncCards(id);
  });

/** Suspend ou réactive toutes les cartes d'une note. */
export const setNoteSuspended = (noteId: string, suspended: boolean) =>
  db.cards.where("noteId").equals(noteId).modify({ suspended });

export async function duplicateNote(id: string): Promise<string | undefined> {
  const n = await db.notes.get(id);
  if (!n) return;
  return createNote({ deckId: n.deckId, type: n.type, front: n.front, back: n.back, tags: n.tags, mathematica: n.mathematica });
}

export async function deleteNote(id: string) {
  await db.transaction("rw", db.notes, db.cards, async () => {
    await db.cards.where("noteId").equals(id).delete();
    await db.notes.delete(id);
  });
  await gcImages();
}

export async function deleteDeck(id: string) {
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
export async function ensureDeckPath(path: string): Promise<string> {
  const parts = path.split(SEP).map((s) => s.trim()).filter(Boolean);
  let id = "";
  for (let i = 1; i <= parts.length; i++) {
    const name = parts.slice(0, i).join(SEP);
    const existing = await db.decks.where("name").equals(name).first();
    if (existing) id = existing.id;
    else {
      id = newId();
      await db.decks.add({ id, name, createdAt: new Date() });
    }
  }
  return id;
}

export const inFolder = (name: string, path: string) => name === path || name.startsWith(path + SEP);

/** Change le chemin d'un dossier et de tous ses sous-dossiers (renommer ou déplacer). */
async function relocateFolder(path: string, newPath: string) {
  await db.transaction("rw", db.decks, async () => {
    if (await db.decks.filter((d) => inFolder(d.name, newPath)).first()) throw new Error("Un dossier de ce nom existe déjà à cet endroit : utilise « Fusionner ».");
    for (const d of await db.decks.filter((x) => inFolder(x.name, path)).toArray()) {
      await db.decks.update(d.id, { name: newPath + d.name.slice(path.length) });
    }
  });
}

/** Renomme le dernier segment du chemin, sous-dossiers compris. */
export async function renameFolder(path: string, newName: string) {
  const clean = newName.replaceAll(SEP, ":").trim();
  if (!clean) return;
  const parts = path.split(SEP);
  parts[parts.length - 1] = clean;
  const newPath = parts.join(SEP);
  if (newPath !== path) await relocateFolder(path, newPath);
}

/** Dossiers où `path` peut être déplacé : pas lui-même, pas ses sous-dossiers, pas son parent actuel. */
export function moveTargets(allPaths: string[], path: string): string[] {
  const parent = path.includes(SEP) ? path.slice(0, path.lastIndexOf(SEP)) : "";
  return allPaths.filter((p) => !inFolder(p, path) && p !== parent);
}

/** Déplace le dossier (et ses sous-dossiers) sous `destParent` ; « » = à la racine. */
export async function moveFolder(path: string, destParent: string) {
  if (inFolder(destParent, path)) throw new Error("Impossible de déplacer un dossier dans lui-même.");
  const cut = path.lastIndexOf(SEP);
  const last = cut < 0 ? path : path.slice(cut + SEP.length); // un dossier à la racine n'a pas de séparateur
  const newPath = destParent ? `${destParent}${SEP}${last}` : last;
  if (newPath === path) return;
  if (destParent) await ensureDeckPath(destParent);
  await relocateFolder(path, newPath);
}

/** Déplace toutes les notes et cartes d'un dossier vers un autre (sans toucher aux dossiers). */
async function moveDeckContents(fromId: string, toId: string): Promise<number> {
  const count = await db.notes.where("deckId").equals(fromId).count();
  if (count) await db.notes.where("deckId").equals(fromId).modify({ deckId: toId });
  await db.cards.where("deckId").equals(fromId).modify({ deckId: toId });
  return count;
}

/**
 * Fusionne le dossier `source` (et ses sous-dossiers) dans `target` : les notes passent dans le dossier de
 * même chemin relatif sous `target` (créé au besoin), puis les dossiers sources sont supprimés.
 */
export async function mergeFolders(source: string, target: string): Promise<{ notes: number }> {
  if (source === target) throw new Error("Choisis deux dossiers différents.");
  if (inFolder(target, source)) throw new Error("Impossible de fusionner un dossier dans l'un de ses sous-dossiers.");
  return db.transaction("rw", db.decks, db.notes, db.cards, async () => {
    const decks = (await db.decks.filter((d) => inFolder(d.name, source)).toArray()).sort((a, b) => a.name.length - b.name.length);
    let notes = 0;
    for (const d of decks) {
      const destId = await ensureDeckPath(target + d.name.slice(source.length));
      notes += await moveDeckContents(d.id, destId);
    }
    // Les dates d'examen du dossier fusionné ne remplacent pas celles de la destination.
    for (const d of decks.reverse()) await db.decks.delete(d.id);
    return { notes };
  });
}

/** Groupes de dossiers portant exactement le même nom (créés sur deux appareils avant la synchro). */
export function duplicateDeckGroups(decks: Deck[]): Deck[][] {
  const byName = new Map<string, Deck[]>();
  for (const d of decks) byName.set(d.name, [...(byName.get(d.name) ?? []), d]);
  const time = (d: Deck) => new Date(d.createdAt).getTime();
  return [...byName.values()]
    .filter((g) => g.length > 1)
    // Le plus ancien est conservé ; ordre déterministe pour que deux appareils choisissent le même.
    .map((g) => g.sort((a, b) => time(a) - time(b) || (a.id < b.id ? -1 : 1)));
}

/** Fusionne les dossiers en double : tout va dans le plus ancien. Renvoie le nombre de dossiers supprimés. */
export async function mergeDuplicateDecks(): Promise<number> {
  return db.transaction("rw", db.decks, db.notes, db.cards, async () => {
    let removed = 0;
    for (const [keeper, ...others] of duplicateDeckGroups(await db.decks.toArray())) {
      for (const d of others) {
        await moveDeckContents(d.id, keeper.id);
        if (d.examDate && !keeper.examDate) await db.decks.update(keeper.id, { examDate: d.examDate });
        if (d.retention && !keeper.retention) await db.decks.update(keeper.id, { retention: d.retention });
        await db.decks.delete(d.id);
        removed++;
      }
    }
    return removed;
  });
}

/** Fixe ou efface (null : hérite) la rétention visée d'un dossier. */
export const setDeckRetention = (deckId: string, retention: number | null) => db.decks.update(deckId, { retention: retention ?? undefined });

/** Fixe (« AAAA-MM-JJ ») ou efface (null) la date d'examen d'un dossier. */
export const setExamDate = (deckId: string, date: string | null) => db.decks.update(deckId, { examDate: date ?? undefined });

/** Supprime le dossier, ses sous-dossiers et toutes leurs cartes. */
export async function deleteFolder(path: string) {
  const decks = (await db.decks.filter((d) => inFolder(d.name, path)).toArray()).sort((a, b) => b.name.length - a.name.length);
  for (const d of decks) await deleteDeck(d.id);
}

export async function findDuplicate(front: string, excludeId?: string) {
  const f = front.trim();
  return db.notes.filter((n) => n.id !== excludeId && n.front.trim() === f).first();
}

// ---------- actions groupées sur les notes ----------

/** Déplace des notes (et leurs cartes) dans un dossier. */
export function moveNotes(ids: string[], deckId: string) {
  return db.transaction("rw", db.notes, db.cards, async () => {
    await db.notes.where("id").anyOf(ids).modify({ deckId });
    await db.cards.where("noteId").anyOf(ids).modify({ deckId });
  });
}

/** Ajoute ou retire des tags à des notes. */
export function updateNoteTags(ids: string[], tags: string[], mode: "add" | "remove") {
  const set = new Set(tags);
  return db.notes.where("id").anyOf(ids).modify((n) => {
    n.tags = mode === "add" ? [...new Set([...n.tags, ...tags])] : n.tags.filter((t) => !set.has(t));
  });
}

/** Suspend ou réactive toutes les cartes de ces notes. */
export function setNotesSuspended(ids: string[], suspended: boolean) {
  return db.cards.where("noteId").anyOf(ids).modify({ suspended });
}

export async function deleteNotes(ids: string[]) {
  await db.transaction("rw", db.notes, db.cards, async () => {
    await db.cards.where("noteId").anyOf(ids).delete();
    await db.notes.bulkDelete(ids);
  });
  await gcImages();
}

// ---------- recherche (écran Cartes) ----------

/** Trop d'oublis : la carte est « rebelle ». */
export const LEECH_LAPSES = 8;

export type NoteFlagFilter = "all" | "leech" | "suspended";

export interface NoteQuery {
  /** Texte libre ; « #tag » filtre sur un tag. */
  text?: string;
  /** Dossiers inclus (déjà étendus aux sous-dossiers). */
  deckIds?: string[];
  flag?: NoteFlagFilter;
}

/** Notes rebelles (au moins une carte active avec beaucoup d'oublis) et notes entièrement suspendues. */
export async function noteFlags(): Promise<{ leech: Set<string>; suspended: Set<string> }> {
  const leech = new Set<string>();
  const hasSuspended = new Set<string>();
  const hasActive = new Set<string>();
  await db.cards.each((c) => {
    if (c.suspended) hasSuspended.add(c.noteId);
    else {
      hasActive.add(c.noteId);
      if (c.fsrs.lapses >= LEECH_LAPSES) leech.add(c.noteId);
    }
  });
  return { leech, suspended: new Set([...hasSuspended].filter((id) => !hasActive.has(id))) };
}

/** Notes correspondant à la recherche, de la plus récente à la plus ancienne. */
export async function searchNotes(q: NoteQuery): Promise<Note[]> {
  const text = (q.text ?? "").trim().toLowerCase();
  const tag = text.startsWith("#") ? text.slice(1) : null;
  const decks = await db.decks.toArray();
  const deckName = new Map(decks.map((d) => [d.id, d.name.toLowerCase()]));

  let source = q.deckIds ? db.notes.where("deckId").anyOf(q.deckIds) : tag ? db.notes.where("tags").equals(tag) : db.notes.toCollection();
  if (q.flag && q.flag !== "all") {
    const flags = await noteFlags();
    const wanted = q.flag === "leech" ? flags.leech : flags.suspended;
    source = source.and((n) => wanted.has(n.id));
  }
  if (tag !== null) source = source.and((n) => n.tags.includes(tag));
  else if (text) {
    source = source.and(
      (n) =>
        n.front.toLowerCase().includes(text) ||
        n.back.toLowerCase().includes(text) ||
        n.tags.some((t) => t.includes(text)) ||
        (deckName.get(n.deckId) ?? "").includes(text),
    );
  }
  const notes = await source.toArray();
  return notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// ---------- images ----------

export const IMG_TOKEN = /\[\[img:([\w-]+)\]\]/g;

/** Supprime les images qu'aucune note ne référence plus. */
export async function gcImages() {
  const used = new Set<string>();
  await db.notes.each((n) => {
    for (const m of (n.front + "\n" + n.back).matchAll(IMG_TOKEN)) used.add(m[1]);
  });
  const orphans = (await db.images.toCollection().primaryKeys()).filter((id) => !used.has(id));
  if (orphans.length) await db.images.bulkDelete(orphans);
}

// ---------- divers ----------

/** Le paquet et tous ses sous-paquets. */
export function deckFamily(decks: Deck[], deckId: string): string[] {
  const root = decks.find((d) => d.id === deckId);
  if (!root) return [];
  return decks.filter((d) => d.id === root.id || d.name.startsWith(root.name + "::")).map((d) => d.id);
}

export function parseTags(s: string): string[] {
  return [...new Set(s.split(/[\s,#]+/).filter(Boolean).map((t) => t.toLowerCase()))];
}
