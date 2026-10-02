"use client";

import Link from "next/link";
import { useSyncStatus } from "@/lib/sync-client";

const LABEL = {
  unconfigured: { icon: "☁️", text: "Synchronisation non configurée", dot: "" },
  "signed-out": { icon: "☁️", text: "Non connecté : touche pour activer la synchronisation", dot: "bg-orange-500" },
  idle: { icon: "☁️", text: "Synchronisé", dot: "bg-green-500" },
  syncing: { icon: "🔄", text: "Synchronisation…", dot: "" },
  offline: { icon: "☁️", text: "Hors ligne : les modifications seront envoyées plus tard", dot: "bg-zinc-400" },
  error: { icon: "☁️", text: "Erreur de synchronisation", dot: "bg-red-500" },
} as const;

/** Pastille d'état de la synchro (accueil). */
export function SyncBadge() {
  const s = useSyncStatus();
  const l = LABEL[s.phase];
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
