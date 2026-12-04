"use client";

import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import { useSyncStatus, type SyncStatus } from "@/lib/sync-client";

const LABEL: Record<SyncStatus["phase"], { icon: IconName; text: string; dot: string }> = {
  unconfigured: { icon: "cloud", text: "Synchronisation non configurée", dot: "" },
  "signed-out": { icon: "cloud", text: "Non connecté : touche pour activer la synchronisation", dot: "bg-warn" },
  idle: { icon: "cloud", text: "Synchronisé", dot: "bg-ok" },
  syncing: { icon: "refresh", text: "Synchronisation…", dot: "" },
  offline: { icon: "cloud-off", text: "Hors ligne : les modifications seront envoyées plus tard", dot: "bg-muted/60" },
  error: { icon: "cloud", text: "Erreur de synchronisation", dot: "bg-bad" },
};

/** Jours écoulés depuis la dernière synchro réussie, si on est hors ligne ou en erreur depuis au moins 2 jours (sinon 0). */
function staleDays(s: SyncStatus): number {
  if ((s.phase !== "offline" && s.phase !== "error") || !s.lastSyncAt) return 0;
  const days = Math.floor((Date.now() - s.lastSyncAt) / 86_400_000);
  return days >= 2 ? days : 0;
}

/** Pastille d'état de la synchro (accueil). */
export function SyncBadge() {
  const s = useSyncStatus();
  const days = staleDays(s);
  const l = days ? { ...LABEL[s.phase], dot: "bg-warn", text: `${LABEL[s.phase].text}. Dernière synchro réussie il y a ${days} jours.` } : LABEL[s.phase];
  return (
    <Link href="/sync" aria-label={l.text} title={l.text} className="relative grid size-11 place-items-center rounded-xl text-muted">
      <Icon name={l.icon} className={s.phase === "syncing" ? "motion-safe:animate-spin" : ""} />
      {l.dot && <span className={`absolute right-2 top-2 size-2.5 rounded-full border-2 border-background ${l.dot}`} />}
      {s.pending > 0 && s.phase !== "unconfigured" && s.phase !== "signed-out" && (
        <span className="absolute bottom-0.5 right-0 rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-on-solid tabular-nums">{s.pending > 99 ? "99+" : s.pending}</span>
      )}
    </Link>
  );
}

/**
 * Bandeau visible (un `title` ne s'affiche pas au toucher) quand la synchro échoue depuis plusieurs jours :
 * ce n'est alors plus une simple coupure réseau (projet Supabase en pause, session expirée…).
 */
export function SyncStaleBanner() {
  const s = useSyncStatus();
  const days = staleDays(s);
  if (!days) return null;
  return (
    <Link href="/sync" className="block rounded-xl border border-warn/40 bg-card p-4 text-footnote">
      <p className="font-medium text-warn">Pas de synchronisation depuis {days} jours.</p>
      <p className="mt-1 text-muted">
        {s.pending > 0 ? `${s.pending} modification${s.pending > 1 ? "s" : ""} en attente sur cet appareil. ` : ""}
        Si ce n’est pas une coupure réseau, vérifie ton projet Supabase : en plan gratuit, il est mis en pause après 7 jours sans activité.
      </p>
    </Link>
  );
}
