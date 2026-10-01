"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { exportBackup, importBackup, importRows, parseAnkiText, type AnkiRow } from "@/lib/transfer";

export default function Data() {
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState<AnkiRow[] | null>(null);
  const [deckId, setDeckId] = useState<number | null>(null);
  const [mathematica, setMathematica] = useState(false);

  async function download() {
    const blob = new Blob([await exportBackup()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `anki-plus-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    setMsg("Sauvegarde téléchargée.");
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

  return (
    <div className="space-y-6">
      <h1 className="pt-2 text-2xl font-bold">Données</h1>
      {msg && <p className="rounded-xl bg-sky-600/10 p-3 text-sm text-sky-700 dark:text-sky-300">{msg}</p>}

      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold">Sauvegarde complète</h2>
        <p className="text-sm text-muted">Paquets, cartes, images et historique, dans un seul fichier JSON. Les données restent dans ce navigateur : sauvegarde-les régulièrement.</p>
        <button onClick={download} className="btn w-full bg-sky-600">Exporter</button>
        <label className="btn block w-full cursor-pointer bg-zinc-600 text-center">
          Restaurer une sauvegarde
          <input type="file" accept="application/json,.json" onChange={restore} className="hidden" />
        </label>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold">Importer depuis Anki</h2>
        <p className="text-sm text-muted">
          Dans Anki : Fichier → Exporter → « Notes en texte brut (*.txt) », en cochant « inclure le HTML ». Les formules <code>\( \)</code> sont converties. Les images ne sont pas importées.
        </p>
        <label className="btn block w-full cursor-pointer bg-sky-600 text-center">
          Choisir un fichier .txt / .csv
          <input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" onChange={pickAnki} className="hidden" />
        </label>
        {rows && rows.length > 0 && decks && (
          <div className="space-y-3">
            <p className="text-sm">{rows.length} carte{rows.length > 1 ? "s" : ""} détectée{rows.length > 1 ? "s" : ""}. Exemple : <i>{rows[0].front.slice(0, 80)}</i></p>
            {decks.length === 0 ? (
              <p className="text-sm text-red-600">Crée d’abord un paquet depuis l’accueil.</p>
            ) : (
              <>
                <select value={deckId ?? decks[0].id} onChange={(e) => setDeckId(Number(e.target.value))} className="field">
                  {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={mathematica} onChange={(e) => setMathematica(e.target.checked)} className="size-4" />
                  Les formules sont en syntaxe Mathematica (sinon LaTeX)
                </label>
                <button onClick={runImport} className="btn w-full bg-green-600">Importer {rows.length} carte{rows.length > 1 ? "s" : ""}</button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
