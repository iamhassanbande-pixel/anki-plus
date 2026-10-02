// Moteur de synchronisation « local d'abord ».
//
// Chaque appareil garde sa base complète (Dexie) et marche hors-ligne. La synchro échange des
// enregistrements avec un serveur via l'interface `Remote` :
//   - envoi : les lignes marquées `_dirty` + les suppressions (tombstones)
//   - réception : tout ce qui a un numéro de séquence (`seq`) plus grand que le curseur local
// Conflit sur un même enregistrement : la modification la plus récente (`updatedAt`) gagne.
// Les révisions (historique) ne se modifient jamais : elles se fusionnent sans conflit.

import { isSyncedSetting, KINDS, type AppDB, type Kind } from "./db";

export interface RemoteRecord {
  kind: Kind;
  id: string;
  /** Contenu sérialisé (JSON) ; null pour une suppression. */
  data: unknown | null;
  deleted: boolean;
  clientUpdatedAt: number;
  /** Numéro d'ordre attribué par le serveur à chaque écriture. */
  seq: number;
}
export type PushRecord = Omit<RemoteRecord, "seq">;

export interface Remote {
  /** Enregistrements dont seq > afterSeq, par seq croissant, au plus `limit`. */
  pull(afterSeq: number, limit: number): Promise<RemoteRecord[]>;
  /** Écrit ces enregistrements (le serveur ignore ceux qui sont plus anciens que sa version). */
  push(rows: PushRecord[]): Promise<void>;
}

export interface CursorStore {
  get(): number;
  set(seq: number): void;
}

export interface SyncOptions {
  pageSize?: number;
  /** Relit les dernières écritures à chaque synchro : rattrape celles validées dans le désordre côté serveur. */
  overlap?: number;
  /** Taille max (caractères) d'un envoi ; les images sont lourdes. */
  maxPushChars?: number;
  maxPushRows?: number;
}

export interface SyncResult {
  pulled: number;
  pushed: number;
}

type Row = Record<string, unknown> & { updatedAt?: number; _dirty?: 1 };

const DATE_FIELDS: Record<Kind, string[]> = {
  decks: ["createdAt"],
  notes: ["createdAt"],
  cards: ["createdAt", "due"],
  reviews: ["reviewedAt"],
  images: [],
  settings: [],
};

const rowId = (kind: Kind, r: Row) => String(kind === "settings" ? r.key : r.id);

/** Ligne locale → JSON (les dates deviennent des chaînes ISO ; le marqueur `_dirty` reste local). */
export function serializeRow(row: object): unknown {
  const copy = { ...row } as Row;
  delete copy._dirty;
  return JSON.parse(JSON.stringify(copy));
}

/** JSON → ligne locale (dates reconstituées). */
export function reviveRow(kind: Kind, data: unknown): Row {
  const r = { ...(data as Row) };
  for (const f of DATE_FIELDS[kind]) if (r[f]) r[f] = new Date(r[f] as string);
  if (kind === "cards" && r.fsrs) {
    const fsrs = { ...(r.fsrs as Record<string, unknown>) };
    fsrs.due = new Date(fsrs.due as string);
    if (fsrs.last_review) fsrs.last_review = new Date(fsrs.last_review as string);
    r.fsrs = fsrs;
  }
  return r;
}

/** Nombre de modifications locales pas encore envoyées. */
export async function pendingCount(db: AppDB): Promise<number> {
  let n = await db.tombstones.count();
  for (const kind of KINDS) n += await db.table(kind).where("_dirty").equals(1).count();
  return n;
}

export function createSyncEngine(db: AppDB, remote: Remote, cursor: CursorStore, opts: SyncOptions = {}) {
  const PAGE = opts.pageSize ?? 1000;
  const OVERLAP = opts.overlap ?? 100;
  const MAX_CHARS = opts.maxPushChars ?? 1_500_000;
  const MAX_ROWS = opts.maxPushRows ?? 400;
  const table = (kind: Kind) => db.table<Row, string>(kind);

  // ----- réception -----

  async function applyRemote(recs: RemoteRecord[]) {
    await db.syncTransaction(async () => {
      for (const kind of KINDS) {
        const group = recs.filter((r) => r.kind === kind && (kind !== "settings" || isSyncedSetting(r.id)));
        if (!group.length) continue;
        const ids = group.map((r) => r.id);
        const existing = await table(kind).bulkGet(ids);
        const tombs = await db.tombstones.bulkGet(ids.map((id) => `${kind}:${id}`));
        const toPut: Row[] = [];
        const toDelete: string[] = [];
        const dropTombs: string[] = [];

        group.forEach((rec, i) => {
          const ex = existing[i];
          const tomb = tombs[i];
          if (rec.deleted) {
            if (ex && (ex.updatedAt ?? 0) > rec.clientUpdatedAt) return; // modifié ici depuis la suppression : la modification gagne
            if (ex) toDelete.push(rec.id);
            if (tomb) dropTombs.push(tomb.key); // le serveur a déjà cette suppression
            return;
          }
          if (tomb && tomb.at > rec.clientUpdatedAt) return; // supprimé ici plus récemment : la suppression gagne
          if (ex && (ex.updatedAt ?? 0) > rec.clientUpdatedAt) return; // version locale plus récente : elle sera envoyée
          toPut.push({ ...reviveRow(kind, rec.data), updatedAt: rec.clientUpdatedAt });
          if (tomb) dropTombs.push(tomb.key); // ressuscitée
        });

        if (toPut.length) await table(kind).bulkPut(toPut);
        if (toDelete.length) await table(kind).bulkDelete(toDelete);
        if (dropTombs.length) await db.tombstones.bulkDelete(dropTombs);
      }
    });
  }

  async function pull(): Promise<number> {
    let applied = 0;
    let after = Math.max(0, cursor.get() - OVERLAP);
    for (;;) {
      const recs = await remote.pull(after, PAGE);
      if (!recs.length) break;
      await applyRemote(recs);
      applied += recs.length;
      after = Math.max(...recs.map((r) => r.seq));
      cursor.set(Math.max(cursor.get(), after));
      if (recs.length < PAGE) break;
    }
    return applied;
  }

  // ----- envoi -----

  interface Ref {
    kind: Kind;
    id: string;
    /** updatedAt envoyé (ligne) ou date de suppression (tombstone). */
    version: number;
    tomb: boolean;
  }
  interface Item {
    rec: PushRecord;
    ref: Ref;
    size: number;
  }

  async function collectDirty(): Promise<Item[]> {
    const items: Item[] = [];
    for (const kind of KINDS) {
      const rows = await table(kind).where("_dirty").equals(1).toArray();
      for (const row of rows) {
        const id = rowId(kind, row);
        if (kind === "settings" && !isSyncedSetting(id)) continue;
        const clientUpdatedAt = row.updatedAt ?? Date.now();
        const rec: PushRecord = { kind, id, data: serializeRow(row), deleted: false, clientUpdatedAt };
        items.push({ rec, ref: { kind, id, version: row.updatedAt ?? 0, tomb: false }, size: JSON.stringify(rec).length });
      }
    }
    for (const t of await db.tombstones.toArray()) {
      items.push({ rec: { kind: t.kind, id: t.id, data: null, deleted: true, clientUpdatedAt: t.at }, ref: { kind: t.kind, id: t.id, version: t.at, tomb: true }, size: 120 });
    }
    return items;
  }

  function* chunks(items: Item[]): Generator<Item[]> {
    let cur: Item[] = [];
    let chars = 0;
    for (const it of items) {
      if (cur.length && (cur.length >= MAX_ROWS || chars + it.size > MAX_CHARS)) {
        yield cur;
        cur = [];
        chars = 0;
      }
      cur.push(it);
      chars += it.size;
    }
    if (cur.length) yield cur;
  }

  /** Retire le marqueur « à envoyer » des lignes envoyées, sauf si elles ont changé entre-temps. */
  async function markClean(sent: Item[]) {
    await db.syncTransaction(async () => {
      for (const kind of KINDS) {
        const refs = sent.filter((s) => s.ref.kind === kind && !s.ref.tomb).map((s) => s.ref);
        if (refs.length) {
          const current = await table(kind).bulkGet(refs.map((r) => r.id));
          const changes = refs
            .filter((r, i) => current[i] && (current[i]!.updatedAt ?? 0) === r.version)
            .map((r) => ({ key: r.id, changes: { _dirty: undefined } }));
          if (changes.length) await table(kind).bulkUpdate(changes);
        }
      }
      const tombRefs = sent.filter((s) => s.ref.tomb).map((s) => s.ref);
      if (tombRefs.length) {
        const current = await db.tombstones.bulkGet(tombRefs.map((r) => `${r.kind}:${r.id}`));
        const done = tombRefs.filter((r, i) => current[i]?.at === r.version).map((r) => `${r.kind}:${r.id}`);
        if (done.length) await db.tombstones.bulkDelete(done);
      }
    });
  }

  async function push(): Promise<number> {
    let total = 0;
    // Plusieurs tours : ce qui est modifié pendant l'envoi part au tour suivant.
    for (let round = 0; round < 10; round++) {
      const items = await collectDirty();
      if (!items.length) break;
      for (const chunk of chunks(items)) {
        await remote.push(chunk.map((c) => c.rec));
        await markClean(chunk);
        total += chunk.length;
      }
    }
    return total;
  }

  return {
    /** Réception puis envoi. Lève une erreur si le serveur est injoignable ; rien n'est perdu, tout repart à la prochaine synchro. */
    async syncNow(): Promise<SyncResult> {
      const pulled = await pull();
      const pushed = await push();
      return { pulled, pushed };
    },

    pendingCount: () => pendingCount(db),

    /** Marque tout comme « à envoyer » (nouveau compte sur cet appareil : les données locales doivent le rejoindre). */
    async markAllDirty() {
      await db.syncTransaction(async () => {
        for (const kind of KINDS) {
          await table(kind)
            .toCollection()
            .modify((r) => {
              if (kind !== "settings" || isSyncedSetting(String(r.key))) r._dirty = 1;
            });
        }
      });
    },
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
