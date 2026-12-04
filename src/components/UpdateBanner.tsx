"use client";

import { Icon } from "@/components/Icon";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CURRENT_BUILD, fetchPublishedVersion, isNewVersion } from "@/lib/version";

const CHECK_EVERY_MS = 5 * 60_000;

/** Bandeau « Nouvelle version disponible » : s'affiche quand le site publié diffère de la version ouverte. */
export function UpdateBanner() {
  const path = usePathname();
  const [available, setAvailable] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !CURRENT_BUILD) return;
    let stopped = false;
    const check = async () => {
      const remote = await fetchPublishedVersion();
      if (!stopped && isNewVersion(CURRENT_BUILD, remote)) setAvailable(remote.id);
    };
    const first = setTimeout(check, 8000);
    const onVisible = () => document.visibilityState === "visible" && void check();
    const interval = setInterval(onVisible, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
    };
  }, []);

  // Jamais pendant une révision : on ne coupe pas une session.
  if (!available || dismissed === available || path.startsWith("/review")) return null;

  async function update() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch {}
    // Les pages sont servies « réseau d'abord » : le rechargement récupère la nouvelle version. Les données restent sur l'appareil.
    location.reload();
  }

  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
      <div role="status" className="flex w-full max-w-xl items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-sm text-on-solid shadow-float">
        <span className="flex-1 font-medium">Nouvelle version disponible</span>
        <button onClick={update} disabled={busy} className="min-h-11 rounded-lg bg-on-solid px-3 font-semibold text-accent disabled:opacity-60">
          {busy ? "…" : "Mettre à jour"}
        </button>
        <button onClick={() => setDismissed(available)} aria-label="Plus tard" className="grid size-11 place-items-center text-on-solid/80"><Icon name="x" size={18} /></button>
      </div>
    </div>
  );
}
