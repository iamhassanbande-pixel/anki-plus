"use client";

import Link from "next/link";
import { useState } from "react";
import { checkConnection, signIn, signOut, syncNow, useSyncStatus } from "@/lib/sync-client";

const PHASE_TEXT = {
  starting: "…",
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
        <h1 className="text-title font-bold">Synchronisation</h1>
        <Link href="/" className="-mr-2 inline-flex min-h-11 items-center px-2 text-muted">Fermer</Link>
      </div>
      <p className="text-sm text-muted">
        Tes cartes restent sur chaque appareil (l’app marche sans réseau) ; la synchro envoie et reçoit les changements pour retrouver la même chose sur le PC et l’iPhone.
      </p>

      {msg && <p className={`rounded-xl p-3 text-sm ${msg.ok ? "bg-ok/10 text-ok" : "bg-bad/10 text-bad"}`}>{msg.text}</p>}

      {s.phase === "signed-out" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await signIn(email, password);
              setPassword("");
            });
          }}
          className="space-y-3 surface p-4"
        >
          <h2 className="font-semibold">Connexion</h2>
          {s.error && <p className="text-sm text-bad">{s.error}</p>}
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" className="field" />
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe" aria-label="Mot de passe" className="field" />
          <button disabled={busy} className="btn w-full bg-accent disabled:opacity-50">Se connecter</button>
          <p className="text-xs text-muted">Les mêmes identifiants sur tous tes appareils. L’appareil reste ensuite connecté.</p>
        </form>
      )}

      {signedIn && (
        <section className="space-y-3 surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Cet appareil</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-sm ${s.phase === "error" ? "bg-bad/15 text-bad" : s.phase === "offline" ? "bg-border text-muted" : "bg-ok/15 text-ok"}`}>
              {PHASE_TEXT[s.phase]}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">Dernière synchro</dt>
            <dd className="text-right">{ago(s.lastSyncAt)}</dd>
            <dt className="text-muted">En attente d’envoi</dt>
            <dd className="text-right">{s.pending}</dd>
          </dl>
          {s.error && <p className="text-sm text-bad">{s.error}</p>}
          {s.phase === "offline" && <p className="text-sm text-muted">Pas de réseau : tout est gardé sur l’appareil et sera envoyé au retour de la connexion.</p>}
          <div className="flex gap-3">
            <button disabled={busy || s.phase === "syncing"} onClick={() => run(async () => { await syncNow(); })} className="btn flex-1 bg-accent disabled:opacity-50">
              Synchroniser maintenant
            </button>
            <button disabled={busy} onClick={() => run(signOut)} className="btn flex-1 btn-quiet disabled:opacity-50">Se déconnecter</button>
          </div>
          <button disabled={busy} onClick={() => run(async () => { await checkConnection(); return "Connexion au serveur OK ✓"; })} className="text-sm text-accent underline">
            Vérifier la connexion
          </button>
        </section>
      )}
    </div>
  );
}
