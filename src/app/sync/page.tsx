"use client";

import Link from "next/link";
import { useState } from "react";
import { checkConnection, signIn, signOut, signUp, syncConfigured, syncNow, useSyncStatus } from "@/lib/sync-client";

const PHASE_TEXT = {
  unconfigured: "Non configuré",
  "signed-out": "Non connecté",
  idle: "Synchronisé ✓",
  syncing: "Synchronisation en cours…",
  offline: "Hors ligne",
  error: "Erreur",
} as const;

function ago(ms?: number) {
  if (!ms) return "jamais";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 10) return "à l’instant";
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return new Date(ms).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

function Setup() {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold">Configurer Supabase (une seule fois)</h2>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Crée un projet gratuit sur <b>supabase.com</b>.</li>
        <li>Ouvre <b>SQL Editor</b>, colle le contenu du fichier <code>supabase/schema.sql</code> et clique sur <b>Run</b>.</li>
        <li>Dans <b>Project Settings → API</b>, copie l’<b>URL du projet</b> et la clé <b>anon public</b>.</li>
        <li>
          Dans le dossier du projet, crée le fichier <code>.env.local</code> :
          <pre className="mt-1 overflow-x-auto rounded-lg bg-border/50 p-2 text-xs">{`NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...`}</pre>
        </li>
        <li>Relance l’app (<code>npm run dev</code>). Sur Vercel, ajoute les mêmes deux variables dans <b>Settings → Environment Variables</b>.</li>
      </ol>
      <p className="text-muted">Détails dans <code>SUPABASE.md</code>. La clé « anon » est publique par conception : tes données sont protégées par le compte et les règles de sécurité de la table.</p>
    </section>
  );
}

export default function SyncPage() {
  const s = useSyncStatus();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ ok: true, text });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const signedIn = s.phase === "idle" || s.phase === "syncing" || s.phase === "offline" || s.phase === "error";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Synchronisation</h1>
        <Link href="/" className="text-muted">Fermer</Link>
      </div>
      <p className="text-sm text-muted">
        Tes cartes restent sur chaque appareil (l’app marche sans réseau) ; la synchro envoie et reçoit les changements pour retrouver la même chose sur le PC et l’iPhone.
      </p>

      {msg && <p className={`rounded-xl p-3 text-sm ${msg.ok ? "bg-green-600/10 text-green-700 dark:text-green-400" : "bg-red-600/10 text-red-700 dark:text-red-400"}`}>{msg.text}</p>}

      {!syncConfigured && <Setup />}

      {syncConfigured && !signedIn && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => signIn(email, password));
          }}
          className="space-y-3 rounded-xl border border-border bg-card p-4"
        >
          <h2 className="font-semibold">Compte</h2>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="field" />
          <input type="password" required minLength={6} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe (6 caractères minimum)" className="field" />
          <div className="flex gap-3">
            <button disabled={busy} className="btn flex-1 bg-sky-600 disabled:opacity-50">Se connecter</button>
            <button
              type="button"
              disabled={busy || !email || password.length < 6}
              onClick={() =>
                run(async () => {
                  const { needsConfirmation } = await signUp(email, password);
                  return needsConfirmation ? "Compte créé. Clique sur le lien reçu par mail pour le confirmer, puis reviens te connecter." : "Compte créé et connecté.";
                })
              }
              className="btn flex-1 bg-zinc-600 disabled:opacity-50"
            >
              Créer le compte
            </button>
          </div>
          <p className="text-xs text-muted">
            Première fois : « Créer le compte » avec un mot de passe que tu choisis, puis sur l’autre appareil « Se connecter » avec les mêmes identifiants. Une fois ton compte créé, tu peux désactiver
            les inscriptions dans Supabase (Authentication → Sign In / Providers).
          </p>
        </form>
      )}

      {syncConfigured && signedIn && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{s.email}</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-sm ${s.phase === "error" ? "bg-red-600/15 text-red-600" : s.phase === "offline" ? "bg-border text-muted" : "bg-green-600/15 text-green-700 dark:text-green-400"}`}>
              {PHASE_TEXT[s.phase]}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">Dernière synchro</dt>
            <dd className="text-right">{ago(s.lastSyncAt)}</dd>
            <dt className="text-muted">En attente d’envoi</dt>
            <dd className="text-right">{s.pending}</dd>
          </dl>
          {s.error && <p className="text-sm text-red-600">{s.error}</p>}
          {s.phase === "offline" && <p className="text-sm text-muted">Pas de réseau : tout est gardé sur l’appareil et sera envoyé au retour de la connexion.</p>}
          <div className="flex gap-3">
            <button disabled={busy || s.phase === "syncing"} onClick={() => run(async () => { await syncNow(); })} className="btn flex-1 bg-sky-600 disabled:opacity-50">
              Synchroniser maintenant
            </button>
            <button disabled={busy} onClick={() => run(signOut)} className="btn flex-1 bg-zinc-600 disabled:opacity-50">Se déconnecter</button>
          </div>
          <button disabled={busy} onClick={() => run(async () => { await checkConnection(); return "Connexion et table OK ✓"; })} className="text-sm text-sky-600 underline">
            Vérifier la configuration
          </button>
        </section>
      )}
    </div>
  );
}
