"use client";

import Link from "next/link";
import { useSyncStatus, type SyncStatus } from "@/lib/sync-client";

const LABEL = {
  unconfigured: { icon: "☁️", text: "Synchronisation non configurée", dot: "" },
  "signed-out": { icon: "☁️", text: "Non connecté : touche pour activer la synchronisation", dot: "bg-orange-500" },
  idle: { icon: "☁️", text: "Synchronisé", dot: "bg-green-500" },
  syncing: { icon: "🔄", text: "Synchronisation…", dot: "" },
  offline: { icon: "☁️", text: "Hors ligne : les modifications seront envoyées plus tard", dot: "bg-zinc-400" },
  error: { icon: "☁️", text: "Erreur de synchronisation", dot: "bg-red-500" },
} as const;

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
  const l = days ? { ...LABEL[s.phase], dot: "bg-orange-500", text: `${LABEL[s.phase].text}. Dernière synchro réussie il y a ${days} jours.` } : LABEL[s.phase];
  return (
    <Link href="/sync" aria-label={l.text} title={l.text} className="relative p-2 text-xl">
      <span className={s.phase === "syncing" ? "inline-block animate-spin" : ""}>{l.icon}</span>
      {l.dot && <span className={`absolute right-1.5 top-1.5 size-2.5 rounded-full border border-background ${l.dot}`} />}
      {s.pending > 0 && s.phase !== "unconfigured" && s.phase !== "signed-out" && (
        <span className="absolute -bottom-0.5 right-0 rounded-full bg-sky-600 px-1 text-[10px] font-semibold leading-4 text-white">{s.pending > 99 ? "99+" : s.pending}</span>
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
    <Link href="/sync" className="block rounded-xl border border-orange-500 bg-orange-500/10 p-4 text-sm">
      <p className="font-medium text-orange-700 dark:text-orange-300">Pas de synchronisation depuis {days} jours.</p>
      <p className="mt-1 text-muted">
        {s.pending > 0 ? `${s.pending} modification${s.pending > 1 ? "s" : ""} en attente sur cet appareil. ` : ""}
        Si ce n’est pas une coupure réseau, vérifie ton projet Supabase : en plan gratuit, il est mis en pause après 7 jours sans activité.
      </p>
    </Link>
  );
}
