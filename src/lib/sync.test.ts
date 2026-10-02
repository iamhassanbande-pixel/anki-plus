import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppDB, onLocalChange } from "./db";
import { convertLegacy } from "./legacy";
import { createSyncEngine, type PushRecord, type Remote, type RemoteRecord, type SyncOptions } from "./sync";

/** Serveur factice : mêmes règles que supabase/schema.sql (seq croissant, la version la plus récente gagne). */
class FakeRemote implements Remote {
  rows = new Map<string, RemoteRecord>();
  seq = 0;
  offline = false;
  async pull(after: number, limit: number) {
    if (this.offline) throw new TypeError("Failed to fetch");
    return [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit).map((r) => structuredClone(r));
  }
  async push(rows: PushRecord[]) {
    if (this.offline) throw new TypeError("Failed to fetch");
    for (const r of rows) {
      const key = `${r.kind}:${r.id}`;
      const ex = this.rows.get(key);
      if (ex && r.clientUpdatedAt < ex.clientUpdatedAt) continue;
      this.rows.set(key, { ...structuredClone(r), seq: ++this.seq });
    }
  }
}

let counter = 0;
function device(remote: Remote, opts?: SyncOptions) {
  const db = new AppDB(`dev-${++counter}`, { migrateLegacy: false });
  let c = 0;
  const cursor = { get: () => c, set: (v: number) => void (c = v) };
  return { db, cursor, engine: createSyncEngine(db, remote, cursor, opts) };
}

const T0 = new Date("2026-10-05T07:00:00Z").getTime();
const at = (ms: number) => vi.setSystemTime(T0 + ms);
const deck = (id: string, name = id) => ({ id, name, createdAt: new Date(T0) });
const note = (id: string, deckId: string, front = "q") => ({ id, deckId, type: "basic" as const, front, back: "a", tags: ["t"], mathematica: false, createdAt: new Date(T0) });
const fsrsCard = (due: Date) => ({ due, stability: 3, difficulty: 5, elapsed_days: 0, scheduled_days: 3, learning_steps: 0, reps: 2, lapses: 0, state: 2, last_review: new Date(T0) });
const card = (id: string, noteId: string, deckId = "d1") => ({ id, noteId, deckId, ord: 0, createdAt: new Date(T0), due: new Date(T0 + 86_400_000), fsrs: fsrsCard(new Date(T0 + 86_400_000)) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
});
afterEach(() => vi.useRealTimers());

describe("suivi des modifications (hooks)", () => {
  it("marque les écritures locales, pas celles venant de la synchro", async () => {
    const { db } = device(new FakeRemote());
    at(10);
    await db.decks.add(deck("d1"));
    expect(await db.decks.get("d1")).toMatchObject({ _dirty: 1, updatedAt: T0 + 10 });

    await db.syncTransaction(async () => {
      await db.decks.put({ ...deck("d2"), updatedAt: 5 });
    });
    const d2 = await db.decks.get("d2");
    expect(d2?._dirty).toBeUndefined();
    expect(d2?.updatedAt).toBe(5);
  });

  it("met à jour updatedAt à chaque modification et trace les suppressions", async () => {
    const { db } = device(new FakeRemote());
    await db.notes.add(note("n1", "d1"));
    at(500);
    await db.notes.update("n1", { front: "nouveau" });
    expect((await db.notes.get("n1"))?.updatedAt).toBe(T0 + 500);
    at(900);
    await db.notes.delete("n1");
    await new Promise((r) => setTimeout(r, 20)); // le tombstone s'écrit à la fin de la transaction
    expect(await db.tombstones.toArray()).toEqual([{ key: "notes:n1", kind: "notes", id: "n1", at: T0 + 900 }]);
  });

  it("les réglages propres à l'appareil ne sont jamais envoyés", async () => {
    const { db, engine } = device(new FakeRemote());
    await db.settings.put({ key: "backup", value: { lastAt: "x" } });
    await db.settings.put({ key: "app", value: { dailyMinutes: 25 } });
    await db.settings.put({ key: "daily:2026-10-05", value: { spentMs: 1 } });
    expect((await db.settings.get("backup"))?._dirty).toBeUndefined();
    expect(await engine.pendingCount()).toBe(2);
  });

  it("prévient les écouteurs après une modification locale", async () => {
    const { db } = device(new FakeRemote());
    const spy = vi.fn();
    const off = onLocalChange(spy);
    await db.decks.add(deck("d1"));
    expect(spy).toHaveBeenCalledTimes(1);
    await db.syncTransaction(async () => void (await db.decks.put(deck("d2"))));
    expect(spy).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("synchronisation entre deux appareils", () => {
  it("un appareil crée, l'autre reçoit (dates reconstituées, rien à renvoyer)", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    await A.db.decks.add(deck("d1", "École::Maths"));
    await A.db.notes.add(note("n1", "d1", "Dérivée de $x^n$"));
    await A.db.cards.add(card("c1", "n1"));

    expect(await A.engine.pendingCount()).toBe(3);
    expect(await A.engine.syncNow()).toEqual({ pulled: 0, pushed: 3 });
    expect(await A.engine.pendingCount()).toBe(0);

    expect(await B.engine.syncNow()).toEqual({ pulled: 3, pushed: 0 });
    const c = await B.db.cards.get("c1");
    expect(c?.due).toBeInstanceOf(Date);
    expect(c?.fsrs.due).toBeInstanceOf(Date);
    expect(c?.fsrs.last_review).toBeInstanceOf(Date);
    expect(c?._dirty).toBeUndefined();
    expect((await B.db.notes.get("n1"))?.front).toBe("Dérivée de $x^n$");
    expect(await B.engine.pendingCount()).toBe(0);
    expect(await B.engine.syncNow()).toEqual({ pulled: expect.any(Number), pushed: 0 });
  });

  it("la modification la plus récente gagne, dans les deux sens", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    await A.db.notes.add(note("n1", "d1", "v0"));
    await A.engine.syncNow();
    await B.engine.syncNow();

    at(1_000);
    await A.db.notes.update("n1", { front: "A à t+1000" });
    at(2_000);
    await B.db.notes.update("n1", { front: "B à t+2000" });

    await A.engine.syncNow(); // A envoie sa version (plus ancienne que B, pas encore connue)
    await B.engine.syncNow(); // B envoie la sienne : plus récente, elle gagne
    await A.engine.syncNow();
    await B.engine.syncNow();
    expect((await A.db.notes.get("n1"))?.front).toBe("B à t+2000");
    expect((await B.db.notes.get("n1"))?.front).toBe("B à t+2000");
    expect(await A.engine.pendingCount()).toBe(0);
    expect(await B.engine.pendingCount()).toBe(0);
  });

  it("une modification plus ancienne ne remplace pas une plus récente déjà envoyée", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    await A.db.notes.add(note("n1", "d1", "v0"));
    await A.engine.syncNow();
    await B.engine.syncNow();

    at(5_000);
    await B.db.notes.update("n1", { front: "récent" });
    await B.engine.syncNow();
    // A avait modifié « avant » mais synchronise après
    vi.setSystemTime(T0 + 1_000);
    await A.db.notes.update("n1", { front: "ancien" });
    at(6_000);
    await A.engine.syncNow();
    expect((await A.db.notes.get("n1"))?.front).toBe("récent");
    expect(remote.rows.get("notes:n1")?.data).toMatchObject({ front: "récent" });
  });

  it("propage les suppressions et nettoie les tombstones", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    await A.db.notes.add(note("n1", "d1"));
    await A.db.cards.add(card("c1", "n1"));
    await A.engine.syncNow();
    await B.engine.syncNow();
    expect(await B.db.notes.count()).toBe(1);

    at(1_000);
    await B.db.cards.where("noteId").equals("n1").delete();
    await B.db.notes.delete("n1");
    await new Promise((r) => setTimeout(r, 20));
    expect(await B.db.tombstones.count()).toBe(2);
    await B.engine.syncNow();
    expect(await B.db.tombstones.count()).toBe(0);

    await A.engine.syncNow();
    expect(await A.db.notes.count()).toBe(0);
    expect(await A.db.cards.count()).toBe(0);
    expect(await A.engine.pendingCount()).toBe(0);
  });

  it("suppression contre modification : la plus récente l'emporte", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    await A.db.notes.add(note("n1", "d1"));
    await A.db.notes.add(note("n2", "d1"));
    await A.engine.syncNow();
    await B.engine.syncNow();

    at(1_000);
    await A.db.notes.delete("n1"); // supprimée à t+1000
    await A.db.notes.delete("n2");
    at(2_000);
    await B.db.notes.update("n1", { front: "modifiée après la suppression" }); // t+2000 : gagne
    at(500);
    await B.db.notes.update("n2", { front: "modifiée avant la suppression" }); // t+500 : perd
    await new Promise((r) => setTimeout(r, 20));

    await A.engine.syncNow();
    await B.engine.syncNow();
    await A.engine.syncNow();
    expect((await A.db.notes.get("n1"))?.front).toBe("modifiée après la suppression");
    expect(await A.db.notes.get("n2")).toBeUndefined();
    expect(await B.db.notes.get("n2")).toBeUndefined();
    expect((await B.db.notes.get("n1"))?.front).toBe("modifiée après la suppression");
  });

  it("l'historique de révisions des deux appareils est fusionné", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote);
    const review = (id: string, cardId: string) => ({ id, cardId, rating: 3 as const, reviewedAt: new Date(T0), durationMs: 4000 });
    await A.db.reviews.add(review("r-a1", "c1"));
    await B.db.reviews.add(review("r-b1", "c2"));
    await B.db.reviews.add(review("r-b2", "c2"));
    await A.engine.syncNow();
    await B.engine.syncNow();
    await A.engine.syncNow();
    expect((await A.db.reviews.toArray()).map((r) => r.id).sort()).toEqual(["r-a1", "r-b1", "r-b2"]);
    expect((await B.db.reviews.toArray()).map((r) => r.id).sort()).toEqual(["r-a1", "r-b1", "r-b2"]);
    expect((await A.db.reviews.get("r-b1"))?.reviewedAt).toBeInstanceOf(Date);
  });

  it("pagine les gros volumes et tolère un serveur injoignable", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    const B = device(remote, { pageSize: 50, overlap: 10 });
    await A.db.reviews.bulkAdd(Array.from({ length: 230 }, (_, i) => ({ id: `r${i}`, cardId: "c", rating: 3 as const, reviewedAt: new Date(T0), durationMs: 1 })));
    await A.engine.syncNow();

    remote.offline = true;
    await expect(B.engine.syncNow()).rejects.toThrow("Failed to fetch");
    expect(await B.db.reviews.count()).toBe(0);

    remote.offline = false;
    await B.engine.syncNow();
    expect(await B.db.reviews.count()).toBe(230);

    // Envoi interrompu : rien n'est perdu, tout repart à la synchro suivante.
    await B.db.decks.add(deck("d9"));
    remote.offline = true;
    await expect(B.engine.syncNow()).rejects.toThrow();
    expect(await B.engine.pendingCount()).toBe(1);
    remote.offline = false;
    await B.engine.syncNow();
    expect(remote.rows.has("decks:d9")).toBe(true);
    expect(await B.engine.pendingCount()).toBe(0);
  });

  it("découpe les envois volumineux (images)", async () => {
    const remote = new FakeRemote();
    const pushes: number[] = [];
    const spy: Remote = { pull: (a, l) => remote.pull(a, l), push: async (rows) => (pushes.push(rows.length), remote.push(rows)) };
    const A = device(spy, { maxPushChars: 5_000 });
    await A.db.images.bulkAdd(Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, data: "x".repeat(2_000) })));
    await A.engine.syncNow();
    expect(pushes.length).toBeGreaterThan(1);
    expect(pushes.reduce((a, b) => a + b, 0)).toBe(6);
    expect(remote.rows.size).toBe(6);
  });

  it("une modification faite pendant l'envoi reste à envoyer", async () => {
    const remote = new FakeRemote();
    const A = device({
      pull: (a, l) => remote.pull(a, l),
      push: async (rows) => {
        await remote.push(rows);
        at(9_000);
        await A.db.decks.update("d1", { name: "modifié pendant l'envoi" });
      },
    });
    at(1_000);
    await A.db.decks.add(deck("d1", "avant"));
    const first = await A.engine.syncNow();
    // le tour suivant de la même synchro a renvoyé la version modifiée
    expect(first.pushed).toBe(2);
    expect(remote.rows.get("decks:d1")?.data).toMatchObject({ name: "modifié pendant l'envoi" });
    expect(await A.engine.pendingCount()).toBe(0);
  });

  it("markAllDirty : les données locales rejoignent un nouveau compte", async () => {
    const remote = new FakeRemote();
    const A = device(remote);
    await A.db.decks.add(deck("d1"));
    await A.engine.syncNow();
    expect(await A.engine.pendingCount()).toBe(0);
    await A.engine.markAllDirty();
    expect(await A.engine.pendingCount()).toBe(1);

    const other = new FakeRemote(); // autre compte
    const engine = createSyncEngine(A.db, other, { get: () => 0, set: () => {} });
    await engine.syncNow();
    expect(other.rows.has("decks:d1")).toBe(true);
  });
});

describe("migration depuis la base à identifiants numériques", () => {
  beforeEach(async () => {
    await Dexie.delete("anki-plus");
  });

  const legacyData = () => ({
    decks: [
      { id: 1, name: "École", createdAt: new Date(T0) },
      { id: 2, name: "École::Maths", createdAt: new Date(T0) },
    ],
    notes: [
      { id: 10, deckId: 2, type: "basic", front: "Photo [[img:7]] et [[img:99]]", back: "r", tags: ["a"], mathematica: true, createdAt: new Date(T0) },
      { id: 11, deckId: 2, type: "cloze", front: "{{c1::x}} {{c2::y}}", back: "", tags: [], mathematica: false, createdAt: new Date(T0) },
      { id: 12, deckId: 404, type: "basic", front: "orpheline", back: "", tags: [], mathematica: false, createdAt: new Date(T0) },
    ],
    cards: [
      { id: 100, noteId: 10, deckId: 2, ord: 0, createdAt: new Date(T0), due: new Date(T0), fsrs: fsrsCard(new Date(T0)) },
      { id: 101, noteId: 11, deckId: 2, ord: 1, createdAt: new Date(T0), due: new Date(T0), fsrs: fsrsCard(new Date(T0)) },
      { id: 102, noteId: 11, deckId: 2, ord: 2, createdAt: new Date(T0), due: new Date(T0), fsrs: fsrsCard(new Date(T0)) },
    ],
    reviews: [
      { id: 1000, cardId: 100, rating: 3, reviewedAt: new Date(T0), durationMs: 1, state: 0 },
      { id: 1001, cardId: 555, rating: 3, reviewedAt: new Date(T0), durationMs: 1 },
    ],
    images: [{ id: 7, data: "data:image/jpeg;base64,AAA" }],
    settings: [{ key: "app", value: { dailyMinutes: 20 } }],
  });

  it("convertLegacy : UUID partout, références et jetons d'image réécrits, orphelins écartés", () => {
    const out = convertLegacy(legacyData());
    const uuid = /^[0-9a-f-]{36}$/;
    expect(out.decks.every((d) => uuid.test(String(d.id)))).toBe(true);
    const maths = out.decks.find((d) => d.name === "École::Maths")!;
    expect(out.notes).toHaveLength(2); // la note dont le dossier n'existe pas est écartée
    const n10 = out.notes.find((n) => String(n.front).startsWith("Photo"))!;
    expect(n10.deckId).toBe(maths.id);
    const img = out.images[0];
    expect(n10.front).toBe(`Photo [[img:${img.id}]] et [[img:99]]`);
    expect(out.cards).toHaveLength(3);
    expect(out.cards.every((c) => out.notes.some((n) => n.id === c.noteId))).toBe(true);
    expect(out.reviews).toHaveLength(1); // la révision d'une carte inconnue est écartée
    expect(out.reviews[0].cardId).toBe(out.cards.find((c) => c.ord === 0 && c.noteId === n10.id)!.id);
  });

  it("recopie l'ancienne base au premier lancement, sans la modifier, une seule fois", async () => {
    const legacy = new Dexie("anki-plus");
    legacy.version(3).stores({ decks: "++id, name", notes: "++id, deckId, *tags", cards: "++id, noteId, deckId, due", reviews: "++id, cardId, reviewedAt", images: "++id", settings: "key" });
    const d = legacyData();
    await legacy.table("decks").bulkAdd(d.decks);
    await legacy.table("notes").bulkAdd(d.notes);
    await legacy.table("cards").bulkAdd(d.cards);
    await legacy.table("reviews").bulkAdd(d.reviews);
    await legacy.table("images").bulkAdd(d.images);
    await legacy.table("settings").bulkAdd(d.settings);
    legacy.close();

    const target = new AppDB(`migrated-${++counter}`);
    await target.open();
    expect(await target.decks.count()).toBe(2);
    expect(await target.notes.count()).toBe(2);
    expect(await target.cards.count()).toBe(3);
    expect(await target.reviews.count()).toBe(1);
    expect(await target.images.count()).toBe(1);
    expect((await target.settings.get("app"))?.value).toEqual({ dailyMinutes: 20 });
    // tout est à envoyer au serveur
    expect((await target.decks.toArray()).every((x) => x._dirty === 1)).toBe(true);
    expect((await target.cards.toArray())[0].due).toBeInstanceOf(Date);

    // L'ancienne base est intacte
    const again = new Dexie("anki-plus");
    await again.open();
    expect(await again.table("notes").count()).toBe(3);
    again.close();

    // Relancer ne duplique rien
    target.close();
    await target.open();
    expect(await target.notes.count()).toBe(2);
  });
});

describe("sauvegardes JSON", () => {
  it("export puis import : mêmes données, dates reconstituées, ce qui disparaît est supprimé sur le serveur", async () => {
    const { db: g } = await import("./db");
    const { exportBackup, importBackup } = await import("./transfer");
    await g.open();
    for (const t of [g.decks, g.notes, g.cards, g.reviews, g.images, g.settings, g.tombstones]) await t.clear();

    await g.decks.add(deck("d1", "École::Maths"));
    await g.notes.add(note("n1", "d1", "Photo [[img:i1]]"));
    await g.cards.add(card("c1", "n1"));
    await g.images.add({ id: "i1", data: "data:image/jpeg;base64,AAA" });
    await g.settings.put({ key: "app", value: { dailyMinutes: 15 } });
    const json = await exportBackup();
    expect(JSON.parse(json).version).toBe(4);
    expect(json).not.toContain("_dirty");

    await g.decks.add(deck("d2", "Ajouté après la sauvegarde"));
    await g.settings.put({ key: "backup", value: { lastAt: "x" } }); // réglage local : jamais supprimé à distance
    const res = await importBackup(json);
    expect(res).toEqual({ notes: 1, cards: 1 });

    expect((await g.decks.toArray()).map((d) => d.id)).toEqual(["d1"]);
    expect((await g.cards.get("c1"))?.due).toBeInstanceOf(Date);
    expect((await g.cards.get("c1"))?.fsrs.last_review).toBeInstanceOf(Date);
    expect((await g.settings.get("app"))?.value).toEqual({ dailyMinutes: 15 });
    // les lignes restaurées sont à envoyer ; la ligne disparue a sa suppression à envoyer ; pas de suppression des restaurées
    expect((await g.decks.get("d1"))?._dirty).toBe(1);
    expect((await g.tombstones.toArray()).map((t) => t.key)).toEqual(["decks:d2"]);
  });

  it("importe une ancienne sauvegarde v3 (identifiants numériques)", async () => {
    const { db: g } = await import("./db");
    const { importBackup } = await import("./transfer");
    await g.open();
    const v3 = {
      app: "anki-plus", version: 3,
      decks: [{ id: 1, name: "Maths", createdAt: new Date(T0).toISOString() }],
      notes: [{ id: 5, deckId: 1, type: "basic", front: "q [[img:2]]", back: "a", tags: [], mathematica: false, createdAt: new Date(T0).toISOString() }],
      cards: [{ id: 9, noteId: 5, deckId: 1, ord: 0, createdAt: new Date(T0).toISOString(), due: new Date(T0).toISOString(), fsrs: { ...fsrsCard(new Date(T0)), due: new Date(T0).toISOString(), last_review: new Date(T0).toISOString() } }],
      reviews: [{ id: 3, cardId: 9, rating: 3, reviewedAt: new Date(T0).toISOString(), durationMs: 5 }],
      images: [{ id: 2, data: "data:image/jpeg;base64,BBB" }],
    };
    expect(await importBackup(JSON.stringify(v3))).toEqual({ notes: 1, cards: 1 });
    const n = (await g.notes.toArray())[0];
    const img = (await g.images.toArray())[0];
    expect(n.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(n.front).toBe(`q [[img:${img.id}]]`);
    expect((await g.cards.toArray())[0].noteId).toBe(n.id);
    expect((await g.reviews.toArray())[0].reviewedAt).toBeInstanceOf(Date);
    await expect(importBackup('{"app":"autre"}')).rejects.toThrow(/sauvegarde Anki\+ valide/);
  });
});
