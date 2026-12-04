"use client";

import { useCallback, useEffect, useState } from "react";
import { CURRENT_BUILD, fetchPublishedVersion, forceRefresh, versionState, type VersionState } from "@/lib/version";

const short = (id: string | null | undefined) => (id ? id.slice(0, 7) : "—");

const MESSAGES: Record<VersionState, string> = {
  dev: "Mode développement : pas de contrôle de version.",
  unknown: "Impossible de joindre le site pour comparer (hors-ligne ?).",
  "up-to-date": "✓ Tu as la dernière version publiée.",
  outdated: "Une version plus récente est en ligne.",
};

/** Réglages : quelle version tourne sur cet appareil, laquelle est en ligne, et un bouton pour forcer la mise à jour. */
export function VersionInfo() {
  const [remote, setRemote] = useState<string | null>(null);
  const [state, setState] = useState<VersionState | "checking">("checking");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setState("checking");
    const r = await fetchPublishedVersion();
    setRemote(r?.id ?? null);
    setState(versionState(CURRENT_BUILD, r));
  }, []);

  useEffect(() => {
    // Lecture réseau au montage : l'état est renseigné quand la réponse arrive.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();
  }, [check]);

  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-4">
      <p className="text-sm">
        Sur cet appareil : <code>{short(CURRENT_BUILD)}</code> · En ligne : <code>{state === "checking" ? "…" : short(remote)}</code>
      </p>
      <p className={`text-sm ${state === "outdated" ? "font-medium text-orange-600" : "text-muted"}`}>{state === "checking" ? "Vérification…" : MESSAGES[state]}</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={check} disabled={state === "checking" || busy} className="btn bg-sky-600 px-4 py-2 text-sm disabled:opacity-60">
          Vérifier maintenant
        </button>
        <button
          onClick={() => {
            setBusy(true);
            void forceRefresh();
          }}
          disabled={busy || state === "unknown"}
          className="btn bg-card px-4 py-2 text-sm ring-1 ring-border disabled:opacity-60"
        >
          {busy ? "Mise à jour…" : "Forcer la mise à jour"}
        </button>
      </div>
      <p className="text-xs text-muted">
        {"Recharge l'app depuis le site. Tes cartes et réglages restent sur l'appareil. Si « En ligne » ne bouge jamais après une modification, c'est le déploiement du site qui n'a pas eu lieu, pas ton téléphone."}
      </p>
    </div>
  );
}
