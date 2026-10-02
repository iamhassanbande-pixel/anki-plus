"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { backupReminder, downloadBackup, loadBackupInfo, snoozeBackupReminder } from "@/lib/transfer";

/** Rappel de sauvegarde tant que les données n'existent que sur cet appareil. */
export function BackupBanner() {
  const [busy, setBusy] = useState(false);
  const reminder = useLiveQuery(async () => backupReminder(await loadBackupInfo(), await db.notes.count()), []);
  if (!reminder) return null;

  return (
    <section className="rounded-xl border border-orange-500 bg-orange-500/10 p-4 text-sm">
      <p className="font-medium text-orange-700 dark:text-orange-300">
        {reminder.days === null ? "Tu n’as encore jamais sauvegardé tes cartes." : `Dernière sauvegarde il y a ${reminder.days} jours.`}
      </p>
      <p className="mt-1 text-muted">Tes cartes ne sont stockées que sur cet appareil : une sauvegarde les met à l’abri.</p>
      <div className="mt-3 flex gap-3">
        <button
          disabled={busy}
          onClick={async () => { setBusy(true); try { await downloadBackup(); } finally { setBusy(false); } }}
          className="btn bg-sky-600 px-4 py-2 text-sm"
        >
          Sauvegarder
        </button>
        <button onClick={() => snoozeBackupReminder(1)} className="text-muted">Plus tard</button>
      </div>
    </section>
  );
}
