// Le vrai client, le vrai Worker et le vrai schéma, reliés sans réseau : D1 est remplacé par le SQLite de Node.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type D1Statement, type Env } from "../../worker";
import { AppDB } from "./db";
import { createSyncEngine, type PushRecord } from "./sync";
import { explain, httpRemote } from "./sync-client";

const SCHEMA = readFileSync(new URL("../../migrations/0001_records.sql", import.meta.url), "utf8");

function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA);
  const statement = (sql: string, values: unknown[] = []): D1Statement & { run(): void } => ({
    bind: (...v) => statement(sql, v),
    // D1 numérote les paramètres (?1, ?2) ; node:sqlite les reçoit par nom.
    all: async <T>() => ({ results: sqlite.prepare(sql).all(named(values)) as T[] }),
    run: () => void sqlite.prepare(sql).run(named(values)),
  });
  const named = (values: unknown[]) => Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v])) as never;
  const db: Env["DB"] = {
    prepare: (sql) => statement(sql),
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        for (const s of statements) (s as ReturnType<typeof statement>).run();
        sqlite.exec("COMMIT");
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { sqlite, db };
}

const EMAIL = "moi@exemple.fr";
const PASSWORD = "un long mot de passe é∫";
let d1: ReturnType<typeof fakeD1>;
let env: Env;
let cookie = "";

const call = (path: string, init?: RequestInit, host = "anki-plus.vinvest.win") => worker.fetch(new Request(`https://${host}${path}`, init), env);
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

beforeEach(async () => {
  d1 = fakeD1();
  env = { DB: d1.db, ASSETS: { fetch: async () => new Response("page") }, APP_EMAIL: EMAIL, APP_PASSWORD: PASSWORD, CANONICAL_HOST: "anki-plus.vinvest.win" };
  cookie = (await post("/api/login", { email: EMAIL, password: PASSWORD })).headers.get("Set-Cookie")!.split(";")[0];
  // Le « navigateur » : envoie les appels du client au Worker, avec le cookie de session.
  vi.stubGlobal("fetch", (path: string, init: RequestInit = {}) => call(path, { ...init, headers: { ...init.headers, Cookie: cookie } }));
});
afterEach(() => vi.unstubAllGlobals());

const row = (id: string, clientUpdatedAt: number, data: unknown = { id }): PushRecord => ({ kind: "notes", id, data, deleted: data === null, clientUpdatedAt });

describe("Worker : connexion", () => {
  it("accepte l'email quelles que soient la casse et les espaces autour", async () => {
    expect((await post("/api/login", { email: "  Moi@Exemple.FR ", password: PASSWORD })).status).toBe(200);
  });

  it("refuse un mauvais email, un mauvais mot de passe et les lectures sans session ou avec un jeton falsifié", async () => {
    expect((await post("/api/login", { email: EMAIL, password: "faux" })).status).toBe(401);
    expect((await post("/api/login", { email: "autre@exemple.fr", password: PASSWORD })).status).toBe(401);
    expect((await call("/api/records")).status).toBe(401);
    expect((await call("/api/records", { headers: { Cookie: `anki_session=${Date.now() + 1e9}.abc` } })).status).toBe(401);
    expect((await call("/api/records", { headers: { Cookie: cookie } })).status).toBe(200);
  });

  it("changer le mot de passe déconnecte les appareils", async () => {
    env.APP_PASSWORD = "nouveau";
    expect((await call("/api/records", { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it.each(["APP_EMAIL", "APP_PASSWORD"] as const)("sans secret %s, personne n'entre", async (secret) => {
    env[secret] = undefined;
    const res = await post("/api/login", { email: "", password: "" });
    expect(res.status).toBe(503);
    await expect(httpRemote.pull(0, 10)).rejects.toThrow(secret);
  });

  it("refuse un envoi qui n'est pas en application/json", async () => {
    const res = await call("/api/records", { method: "POST", headers: { Cookie: cookie, "Content-Type": "text/plain" }, body: "{}" });
    expect(res.status).toBe(415);
  });

  it("renvoie les adresses workers.dev vers l'adresse officielle, et sert le site sinon", async () => {
    const old = await call("/review?dossier=1", undefined, "anki-plus.tryforgee.workers.dev");
    expect(old.status).toBe(302);
    expect(old.headers.get("Location")).toBe("https://anki-plus.vinvest.win/review?dossier=1");
    expect(await (await call("/review")).text()).toBe("page");
  });
});

describe("Worker : enregistrements", () => {
  const stored = () => d1.sqlite.prepare("SELECT id, data, deleted, client_updated_at AS at, seq FROM records ORDER BY seq").all();

  it("numérote chaque écriture, et la version la plus récente gagne", async () => {
    await httpRemote.push([row("a", 10), row("b", 10)]);
    await httpRemote.push([row("a", 5, { id: "vieux" }), row("b", 20, null)]);
    await httpRemote.push([row("c", 1)]);
    expect(stored().map((r) => [r.id, r.deleted, r.at])).toEqual([["a", 0, 10], ["b", 1, 20], ["c", 0, 1]]);
    const seqs = stored().map((r) => Number(r.seq));
    expect(new Set(seqs).size).toBe(3);
    expect(await httpRemote.pull(seqs[0], 10)).toMatchObject([
      { kind: "notes", id: "b", data: null, deleted: true, clientUpdatedAt: 20 },
      { kind: "notes", id: "c", data: { id: "c" }, deleted: false, clientUpdatedAt: 1 },
    ]);
  });

  it("garde le contenu JSON intact (accents, formules, objets imbriqués)", async () => {
    const data = { id: "n", front: "Dérivée de $x^2$ \"?\"\n∫", tags: ["é"], fsrs: { stability: 3.25, due: "2026-12-23T03:00:00.000Z" }, probe: true };
    await httpRemote.push([row("n", 1, data)]);
    expect((await httpRemote.pull(0, 10))[0].data).toEqual(data);
  });

  it("découpe les envois et les lectures lourds (images), sans rien perdre", async () => {
    const big = "x".repeat(900_000);
    await httpRemote.push(Array.from({ length: 12 }, (_, i) => row(`i${i}`, 1, { id: `i${i}`, big })));
    const first = await (await call("/api/records?limit=100", { headers: { Cookie: cookie } })).json();
    expect(first.more).toBe(true);
    expect(first.records.length).toBeLessThan(12);
    expect((await httpRemote.pull(0, 100)).map((r) => r.id)).toEqual(Array.from({ length: 12 }, (_, i) => `i${i}`));
    expect(await httpRemote.pull(0, 3)).toHaveLength(3);
  });

  it("refuse un élément de plus de 2 Mo et un type inconnu, sans rien écrire", async () => {
    await expect(httpRemote.push([row("ok", 1), row("gros", 1, { big: "x".repeat(2_000_000) })])).rejects.toThrow(/trop gros/);
    await expect(httpRemote.push([{ ...row("a", 1), kind: "autre" as never }])).rejects.toThrow(/invalide/);
    expect(stored()).toEqual([]);
  });
});

describe("deux appareils à travers le serveur", () => {
  function device(name: string) {
    const db = new AppDB(name, { migrateLegacy: false });
    let cursor = 0;
    return { db, engine: createSyncEngine(db, httpRemote, { get: () => cursor, set: (n) => (cursor = n) }, { pageSize: 2, maxPushRows: 2 }) };
  }

  it("ce qui est créé, modifié et supprimé sur l'un arrive sur l'autre", async () => {
    const pc = device("pc");
    const phone = device("phone");
    await pc.db.decks.add({ id: "d1", name: "Maths", createdAt: new Date("2026-12-01") });
    for (const id of ["n1", "n2", "n3"]) {
      await pc.db.notes.add({ id, deckId: "d1", type: "basic", front: id, back: "r", tags: [], mathematica: false, createdAt: new Date("2026-12-01") });
    }
    await pc.engine.syncNow();
    await phone.engine.syncNow();
    expect(await phone.db.notes.count()).toBe(3);
    expect((await phone.db.decks.get("d1"))?.createdAt).toEqual(new Date("2026-12-01"));

    await new Promise((r) => setTimeout(r, 5));
    await phone.db.notes.update("n1", { front: "corrigé" });
    await phone.db.notes.delete("n2");
    await new Promise((r) => setTimeout(r, 20)); // la trace de suppression s'écrit à la fin de la transaction
    await phone.engine.syncNow();
    await pc.engine.syncNow();
    expect((await pc.db.notes.orderBy("id").toArray()).map((n) => [n.id, n.front])).toEqual([["n1", "corrigé"], ["n3", "n3"]]);
    expect(await pc.engine.pendingCount()).toBe(0);
  });
});

describe("explain", () => {
  it("traduit les réponses d'erreur du serveur", () => {
    expect(explain(404)).toMatch(/Pas de serveur/);
    expect(explain(503, "login-not-set")).toMatch(/APP_EMAIL/);
    expect(explain(401, "Mot de passe incorrect.")).toBe("Mot de passe incorrect.");
    expect(explain(500)).toBe("Erreur du serveur (500).");
  });
});
