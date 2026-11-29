"use client";

// Branchement du moteur de synchro sur Supabase : authentification, état affiché dans l'app, synchro automatique.

import { useSyncExternalStore } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { db, mergeDuplicateDecks, onLocalChange } from "./db";
import { createSyncEngine, pendingCount, type PushRecord, type Remote, type RemoteRecord } from "./sync";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Les clés Supabase sont-elles renseignées (fichier .env.local ou variables Vercel) ? */
export const syncConfigured = Boolean(URL && KEY);

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient | null {
  if (!syncConfigured) return null;
  return (client ??= createClient(URL!, KEY!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "anki-plus-auth" },
  }));
}

// ---------- état affiché ----------

export type SyncPhase = "unconfigured" | "signed-out" | "idle" | "syncing" | "offline" | "error";

export interface SyncStatus {
  phase: SyncPhase;
  email?: string;
  /** Dernière synchro réussie (ms). */
  lastSyncAt?: number;
  error?: string;
  /** Modifications locales pas encore envoyées. */
  pending: number;
}

const SERVER_STATUS: SyncStatus = { phase: "unconfigured", pending: 0 };
let status: SyncStatus = { phase: syncConfigured ? "signed-out" : "unconfigured", pending: 0 };
const subscribers = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  subscribers.forEach((s) => s());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (cb) => (subscribers.add(cb), () => void subscribers.delete(cb)),
    () => status,
    () => SERVER_STATUS,
  );
}

// ---------- erreurs ----------

const isNetworkMessage = (m: string) => /failed to fetch|network|load failed|fetch failed|timed? ?out/i.test(m);

/** Message lisible pour une erreur Supabase ou réseau. */
export function explain(e: unknown): string {
  const err = e as { message?: string; code?: string; details?: string };
  const msg = err?.message ?? String(e);
  if (err?.code === "42P01" || /relation .*records.* does not exist|Could not find the table/i.test(msg)) {
    return "La table « records » n’existe pas : exécute le fichier supabase/schema.sql dans l’éditeur SQL de Supabase.";
  }
  if (/invalid login credentials/i.test(msg)) return "Email ou mot de passe incorrect.";
  if (/email not confirmed/i.test(msg)) return "Email pas encore confirmé : clique sur le lien reçu par mail, puis reconnecte-toi.";
  if (/user already registered/i.test(msg)) return "Ce compte existe déjà : utilise « Se connecter ».";
  if (/password should be at least/i.test(msg)) return "Mot de passe trop court (6 caractères minimum).";
  if (/signups? not allowed|signup is disabled/i.test(msg)) return "La création de compte est désactivée sur ce projet Supabase.";
  if (/jwt|not authenticated|permission denied|row-level security/i.test(msg)) return "Session expirée ou accès refusé : reconnecte-toi.";
  return msg;
}

// ---------- serveur ----------

export function supabaseRemote(c: SupabaseClient, userId: string): Remote {
  const fail = (error: { message: string; code?: string }) => Object.assign(new Error(explain(error)), { network: isNetworkMessage(error.message) });
  return {
    async pull(afterSeq: number, limit: number): Promise<RemoteRecord[]> {
      const { data, error } = await c
        .from("records")
        .select("kind,id,data,deleted,client_updated_at,seq")
        .gt("seq", afterSeq)
        .order("seq", { ascending: true })
        .limit(limit);
      if (error) throw fail(error);
      return (data ?? []).map((r) => ({ kind: r.kind, id: r.id, data: r.data, deleted: r.deleted, clientUpdatedAt: Number(r.client_updated_at), seq: Number(r.seq) }));
    },
    async push(rows: PushRecord[]) {
      const { error } = await c.from("records").upsert(
        rows.map((r) => ({ user_id: userId, kind: r.kind, id: r.id, data: r.data, deleted: r.deleted, client_updated_at: r.clientUpdatedAt })),
        { onConflict: "user_id,kind,id" },
      );
      if (error) throw fail(error);
    },
  };
}

// ---------- compte ----------

const LAST_OK_KEY = "anki-plus:sync:last-ok";

const store = {
  get: (k: string) => {
    try { return localStorage.getItem(k); } catch { return null; }
  },
  set: (k: string, v: string) => {
    try { localStorage.setItem(k, v); } catch {}
  },
};

function engineFor(c: SupabaseClient, uid: string) {
  const key = `anki-plus:sync:cursor:${uid}`;
  return createSyncEngine(db, supabaseRemote(c, uid), { get: () => Number(store.get(key)) || 0, set: (n) => store.set(key, String(n)) });
}

export async function signIn(email: string, password: string) {
  const c = supabase();
  if (!c) throw new Error("Supabase n’est pas configuré.");
  const { error } = await c.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(explain(error));
  void syncNow();
}

/** Crée le compte. `needsConfirmation` : Supabase exige de cliquer le lien reçu par mail avant de pouvoir se connecter. */
export async function signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }> {
  const c = supabase();
  if (!c) throw new Error("Supabase n’est pas configuré.");
  const { data, error } = await c.auth.signUp({ email: email.trim(), password });
  if (error) throw new Error(explain(error));
  if (data.session) void syncNow();
  return { needsConfirmation: !data.session };
}

export async function signOut() {
  await supabase()?.auth.signOut();
  setStatus({ phase: "signed-out", email: undefined, error: undefined });
}

/** Vérifie que le projet Supabase est prêt (table créée, session valide) ; lève une erreur lisible sinon. */
export async function checkConnection(): Promise<void> {
  const c = supabase();
  if (!c) throw new Error("Supabase n’est pas configuré.");
  const { data } = await c.auth.getSession();
  if (!data.session) throw new Error("Pas connecté.");
  const { error } = await c.from("records").select("seq").limit(1);
  if (error) throw new Error(explain(error));
}

// ---------- synchro ----------

let running: Promise<void> | null = null;
let again = false;

/** Synchronise maintenant. Appels simultanés regroupés ; sans effet si non configuré ou déconnecté. */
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
  const c = supabase();
  if (!c) return;
  const { data } = await c.auth.getSession();
  const session = data.session;
  if (!session) {
    setStatus({ phase: "signed-out", email: undefined, pending: await pendingCount(db) });
    return;
  }
  const uid = session.user.id;
  const engine = engineFor(c, uid);
  // Autre compte que la dernière fois sur cet appareil : les données locales doivent rejoindre ce compte.
  if (store.get("anki-plus:sync:uid") !== uid) {
    await engine.markAllDirty();
    store.set("anki-plus:sync:uid", uid);
  }
  setStatus({ phase: "syncing", email: session.user.email });
  try {
    await engine.syncNow();
    // Deux appareils ont pu créer le même dossier avant de se synchroniser : on les réunit (pas pendant une révision,
    // pour ne pas déplacer des cartes en cours de session), puis on renvoie ce changement.
    if (!location.pathname.startsWith("/review") && (await mergeDuplicateDecks()) > 0) again = true;
    const now = Date.now();
    store.set(LAST_OK_KEY, String(now)); // survit au rechargement : sert à signaler une synchro interrompue depuis longtemps
    setStatus({ phase: "idle", lastSyncAt: now, error: undefined, pending: await engine.pendingCount() });
  } catch (e) {
    const offline = (typeof navigator !== "undefined" && !navigator.onLine) || (e as { network?: boolean }).network || isNetworkMessage(String((e as Error)?.message ?? e));
    setStatus({
      phase: offline ? "offline" : "error",
      error: offline ? undefined : explain(e),
      lastSyncAt: status.lastSyncAt ?? (Number(store.get(LAST_OK_KEY)) || undefined),
      pending: await engine.pendingCount(),
    });
  }
}

let started = false;

/** Lance la synchro automatique : au démarrage, au retour sur l'app, en ligne, après chaque modification, et toutes les minutes. */
export function startAutoSync(): () => void {
  const c = supabase();
  if (!c || started) return () => {};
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

  // INITIAL_SESSION arrive tout de suite ; le callback ne doit pas appeler Supabase directement.
  const { data: sub } = c.auth.onAuthStateChange((_event, session) => {
    if (session) setTimeout(() => void syncNow(), 0);
    else setStatus({ phase: "signed-out", email: undefined });
  });

  return () => {
    started = false;
    offChange();
    clearTimeout(debounce);
    clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
    sub.subscription.unsubscribe();
  };
}
