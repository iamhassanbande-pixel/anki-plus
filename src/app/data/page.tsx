"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { downloadBackup, importBackup, importRows, loadBackupInfo, parseAnkiText, type AnkiRow } from "@/lib/transfer";

export default function Data() {
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState<AnkiRow[] | null>(null);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [mathematica, setMathematica] = useState(false);

  const backup = useLiveQuery(loadBackupInfo, []);
  const [storage, setStorage] = useState<{ persisted: boolean; usedMb: number } | null | undefined>(undefined); // undefined : lecture en cours ; null : indisponible

  useEffect(() => {
    const s = navigator.storage;
    Promise.all([s?.persisted?.() ?? false, s?.estimate?.() ?? {}]).then(([persisted, est]) =>
      setStorage(s ? { persisted, usedMb: Math.round(((est as StorageEstimate).usage ?? 0) / 1e5) / 10 } : null),
    );
  }, []);

  async function download() {
    try {
      if (await downloadBackup()) setMsg("Sauvegarde enregistrée.");
    } catch {
      setMsg("La sauvegarde a échoué.");
    }
  }

  async function restore(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!confirm("Remplacer TOUTES les données actuelles par cette sauvegarde ?")) return;
    try {
      const r = await importBackup(await file.text());
      setMsg(`Sauvegarde restaurée : ${r.notes} notes, ${r.cards} cartes.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Échec de l’import.");
    }
  }

  async function pickAnki(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const parsed = parseAnkiText(await file.text());
    setRows(parsed);
    setMsg(parsed.length ? "" : "Aucune carte trouvée dans ce fichier.");
  }

  async function runImport() {
    const target = deckId ?? decks?.[0]?.id;
    if (!rows || target == null) return;
    const n = await importRows(rows, target, mathematica);
    setMsg(`${n} carte${n > 1 ? "s" : ""} importée${n > 1 ? "s" : ""}.`);
    setRows(null);
  }

  // Tout ce qui est lu en local arrive d'un coup : sinon les blocs apparaissent un par un et repoussent ceux du dessous.
  if (decks === undefined || backup === undefined || storage === undefined) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  return (
    <div className="space-y-6">
      <h1 className="pt-2 text-title font-bold">Données</h1>
      {msg && <p className="rounded-xl bg-accent/10 p-3 text-sm text-accent">{msg}</p>}

      <section className="space-y-3 surface p-4">
        <h2 className="font-semibold">Sauvegarde complète</h2>
        <p className="text-sm text-muted">
          Dossiers, cartes, images, historique et réglages, dans un seul fichier. Sur iPhone, choisis « Enregistrer dans Fichiers » (iCloud Drive) pour le garder à l’abri.
        </p>
        <p className="text-sm">
          Dernière sauvegarde :{" "}
          <b>{backup.lastAt ? new Date(backup.lastAt).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" }) : "jamais"}</b>
        </p>
        <button onClick={download} className="btn w-full bg-accent">Sauvegarder</button>
        <label className="btn block w-full cursor-pointer btn-quiet text-center">
          Restaurer une sauvegarde
          <input type="file" accept="application/json,.json" onChange={restore} className="hidden" />
        </label>
      </section>

      <section className="space-y-2 surface p-4">
        <h2 className="font-semibold">Stockage sur cet appareil</h2>
        {storage ? (
          <>
            <p className="text-sm">
              Protection contre l’effacement automatique : <b className={storage.persisted ? "text-ok" : "text-warn"}>{storage.persisted ? "active" : "non garantie"}</b> · {storage.usedMb} Mo utilisés
            </p>
            {!storage.persisted && (
              <p className="text-sm text-muted">
                Sur iPhone, ajoute l’app à l’écran d’accueil (Partager → Sur l’écran d’accueil) : c’est ce qui protège le mieux tes données. Et sauvegarde régulièrement.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted">Information indisponible sur ce navigateur.</p>
        )}
      </section>

      <section className="space-y-3 surface p-4">
        <h2 className="font-semibold">Importer depuis Anki</h2>
        <p className="text-sm text-muted">
          Dans Anki : Fichier → Exporter → « Notes en texte brut (*.txt) », en cochant « inclure le HTML ». Les formules <code>\( \)</code> sont converties. Les images ne sont pas importées.
        </p>
        <label className="btn block w-full cursor-pointer bg-accent text-center">
          Choisir un fichier .txt / .csv
          <input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" onChange={pickAnki} className="hidden" />
        </label>
        {rows && rows.length > 0 && decks && (
          <div className="space-y-3">
            <p className="text-sm">{rows.length} carte{rows.length > 1 ? "s" : ""} détectée{rows.length > 1 ? "s" : ""}. Exemple : <i>{rows[0].front.slice(0, 80)}</i></p>
            {decks.length === 0 ? (
              <p className="text-sm text-bad">Crée d’abord un paquet depuis l’accueil.</p>
            ) : (
              <>
                <select value={deckId ?? decks[0].id} onChange={(e) => setDeckId(e.target.value)} className="field">
                  {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={mathematica} onChange={(e) => setMathematica(e.target.checked)} className="size-4" />
                  Les formules sont en syntaxe Mathematica (sinon LaTeX)
                </label>
                <button onClick={runImport} className="btn w-full bg-ok">Importer {rows.length} carte{rows.length > 1 ? "s" : ""}</button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
