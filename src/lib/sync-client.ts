"use client";

// Branchement du moteur de synchro sur le serveur d'Anki+ (worker/index.ts) : connexion, état affiché dans
// l'app, synchro automatique.

import { useSyncExternalStore } from "react";
import { db, mergeDuplicateDecks, onLocalChange } from "./db";
import { createSyncEngine, pendingCount, type PushRecord, type Remote, type RemoteRecord } from "./sync";

// ---------- état affiché ----------

/** `starting` : pas encore su si l'appareil est connecté (rendu initial). */
export type SyncPhase = "starting" | "signed-out" | "idle" | "syncing" | "offline" | "error";

export interface SyncStatus {
  phase: SyncPhase;
  /** Dernière synchro réussie (ms). */
  lastSyncAt?: number;
  error?: string;
  /** Modifications locales pas encore envoyées. */
  pending: number;
}

const INITIAL: SyncStatus = { phase: "starting", pending: 0 };
let status: SyncStatus = INITIAL;
const subscribers = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  subscribers.forEach((s) => s());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (cb) => (subscribers.add(cb), () => void subscribers.delete(cb)),
    () => status,
    () => INITIAL,
  );
}

// ---------- serveur ----------

const SESSION_EXPIRED = "Session expirée : reconnecte-toi.";

/** Appel à l'API ; lève une erreur lisible (`network` : pas de réseau, `signedOut` : session refusée). */
async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
      ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw Object.assign(new Error("Pas de réseau."), { network: true });
  }
  if (res.ok) return (await res.json()) as T;
  const error = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
  throw Object.assign(new Error(explain(res.status, error)), { signedOut: res.status === 401 });
}

/** Message lisible pour une réponse d'erreur du serveur. */
export function explain(status: number, error?: string): string {
  if (error === "login-not-set") return "L’email et le mot de passe ne sont pas encore enregistrés dans Cloudflare (secrets APP_EMAIL et APP_PASSWORD).";
  if (status === 404 && !error) return "Pas de serveur de synchronisation à cette adresse.";
  return error ?? `Erreur du serveur (${status}).`;
}

export const httpRemote: Remote = {
  async pull(afterSeq: number, limit: number): Promise<RemoteRecord[]> {
    // Le serveur coupe une réponse trop lourde (images) : on demande la suite jusqu'à remplir la page.
    const out: RemoteRecord[] = [];
    for (let after = afterSeq; ; after = out[out.length - 1].seq) {
      const page = await request<{ records: RemoteRecord[]; more: boolean }>(`/api/records?after=${after}&limit=${limit - out.length}`);
      out.push(...page.records);
      if (!page.more || !page.records.length || out.length >= limit) return out;
    }
  },
  async push(rows: PushRecord[]) {
    await request("/api/records", { rows });
  },
};

// ---------- connexion ----------

const LAST_OK_KEY = "anki-plus:sync:last-ok";
const SIGNED_IN_KEY = "anki-plus:sync:signed-in";
const CURSOR_KEY = "anki-plus:sync:cursor:d1";
/** Serveur auquel cet appareil s'est synchronisé la dernière fois. */
const SERVER_KEY = "anki-plus:sync:uid";

const store = {
  get: (k: string) => {
    try { return localStorage.getItem(k); } catch { return null; }
  },
  set: (k: string, v: string) => {
    try { localStorage.setItem(k, v); } catch {}
  },
};

// Envois modestes : le temps de calcul d'un Worker est limité à chaque requête.
const engine = () =>
  createSyncEngine(db, httpRemote, { get: () => Number(store.get(CURSOR_KEY)) || 0, set: (n) => store.set(CURSOR_KEY, String(n)) }, { pageSize: 500, maxPushRows: 200, maxPushChars: 500_000 });

export async function signIn(email: string, password: string) {
  await request("/api/login", { email, password });
  store.set(SIGNED_IN_KEY, "1");
  setStatus({ phase: "idle", error: undefined });
  void syncNow();
}

export async function signOut() {
  store.set(SIGNED_IN_KEY, "0");
  setStatus({ phase: "signed-out", error: undefined });
  await request("/api/logout", {}).catch(() => {});
}

/** Vérifie que le serveur répond et que la session est valide ; lève une erreur lisible sinon. */
export async function checkConnection(): Promise<void> {
  await request("/api/records?limit=1");
}

// ---------- synchro ----------

let running: Promise<void> | null = null;
let again = false;

/** Synchronise maintenant. Appels simultanés regroupés ; sans effet si déconnecté. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await runOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function runOnce() {
  if (store.get(SIGNED_IN_KEY) !== "1") {
    setStatus({ phase: "signed-out", pending: await pendingCount(db) });
    return;
  }
  const sync = engine();
  // Première synchro avec ce serveur : les données de cet appareil doivent le rejoindre.
  if (store.get(SERVER_KEY) !== "d1") {
    await sync.markAllDirty();
    store.set(SERVER_KEY, "d1");
  }
  setStatus({ phase: "syncing" });
  try {
    await sync.syncNow();
    // Deux appareils ont pu créer le même dossier avant de se synchroniser : on les réunit (pas pendant une révision,
    // pour ne pas déplacer des cartes en cours de session), puis on renvoie ce changement.
    if (!location.pathname.startsWith("/review") && (await mergeDuplicateDecks()) > 0) again = true;
    const now = Date.now();
    store.set(LAST_OK_KEY, String(now)); // survit au rechargement : sert à signaler une synchro interrompue depuis longtemps
    setStatus({ phase: "idle", lastSyncAt: now, error: undefined, pending: await sync.pendingCount() });
  } catch (e) {
    const err = e as Error & { network?: boolean; signedOut?: boolean };
    const offline = (typeof navigator !== "undefined" && !navigator.onLine) || err.network;
    if (err.signedOut) store.set(SIGNED_IN_KEY, "0");
    setStatus({
      phase: err.signedOut ? "signed-out" : offline ? "offline" : "error",
      error: err.signedOut ? SESSION_EXPIRED : offline ? undefined : err.message,
      lastSyncAt: status.lastSyncAt ?? (Number(store.get(LAST_OK_KEY)) || undefined),
      pending: await sync.pendingCount(),
    });
  }
}

let started = false;

/** Lance la synchro automatique : au démarrage, au retour sur l'app, en ligne, après chaque modification, et toutes les minutes. */
export function startAutoSync(): () => void {
  if (started) return () => {};
  started = true;

  let debounce: ReturnType<typeof setTimeout> | undefined;
  const refreshPending = async () => setStatus({ pending: await pendingCount(db) });
  const offChange = onLocalChange(() => {
    void refreshPending();
    clearTimeout(debounce);
    debounce = setTimeout(() => void syncNow(), 4000);
  });
  const onVisible = () => document.visibilityState === "visible" && void syncNow();
  const onOnline = () => void syncNow();
  const interval = setInterval(() => document.visibilityState === "visible" && void syncNow(), 60_000);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  void syncNow();

  return () => {
    started = false;
    offChange();
    clearTimeout(debounce);
    clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
  };
}
