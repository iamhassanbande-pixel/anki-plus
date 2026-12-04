"use client";

import { Icon } from "@/components/Icon";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type NoteType } from "@/lib/db";
import { detectHeader, downloadTemplate, readSpreadsheet, rowsToItems, TEMPLATES, type Sheet } from "@/lib/spreadsheet";
import { ImportReview, type ReviewItem } from "@/components/ImportReview";

const TYPES: { type: NoteType; title: string; hint: string }[] = [
  { type: "basic", title: "Question → Réponse", hint: "Un sens : on te montre le recto, tu retrouves le verso." },
  { type: "reversed", title: "Recto-verso (2 sens)", hint: "Deux cartes par ligne : recto → verso, et verso → recto." },
  { type: "cloze", title: "Texte à trous", hint: "Colonne 1 : la phrase avec ___ à la place du mot. Colonne 2 : le mot à compléter (plusieurs mots : sépare-les par « ; »)." },
  { type: "typed", title: "Saisie", hint: "Tu tapes la réponse (colonne 2), elle est comparée à l’attendue." },
];

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

function ImportInner() {
  const deckParam = useSearchParams().get("deck");
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [pathInput, setPathInput] = useState<string | null>(null);
  const [type, setType] = useState<NoteType>(() => (readStored("lastImportType") as NoteType) || "basic");
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [header, setHeader] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);

  const path = (pathInput ?? decks?.find((d) => d.id === deckParam)?.name ?? readStored("lastImportDeck") ?? "").trim();
  const sheet = sheets[sheetIdx];

  const items: ReviewItem[] = useMemo(
    () =>
      sheet
        ? rowsToItems(sheet.rows, type, header).map((r) => ({
            key: String(r.line),
            label: `ligne ${r.line}`,
            front: r.front,
            back: r.back,
            path,
            tags: r.tags,
            error: r.error,
          }))
        : [],
    [sheet, type, header, path],
  );

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    setReading(true);
    try {
      const read = (await readSpreadsheet(file)).filter((s) => s.rows.some((r) => r.some(Boolean)));
      if (!read.length) throw new Error("Ce fichier ne contient aucune donnée.");
      setSheets(read);
      setSheetIdx(0);
      setHeader(detectHeader(read[0].rows[0]));
      setFileName(file.name);
    } catch (err) {
      setSheets([]);
      setFileName("");
      setError(err instanceof Error ? err.message : "Impossible de lire ce fichier.");
    } finally {
      setReading(false);
    }
  }

  const tpl = TEMPLATES[type];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-title font-bold">Importer des cartes</h1>
        <Link href="/bulk" className="inline-flex min-h-11 items-center text-sm text-accent">Coller du texte →</Link>
      </div>

      {message && <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">{message}</p>}

      <section className="space-y-2 surface p-4">
        <h2 className="font-semibold">1. Dossier de destination</h2>
        <input
          list="decks"
          value={pathInput ?? path}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="École::Maths::Chapitre 1"
          className="field"
        />
        <datalist id="decks">{decks?.map((d) => <option key={d.id} value={d.name} />)}</datalist>
        <p className="text-xs text-muted">Le dossier est créé s’il n’existe pas. Séparateur : <code>::</code></p>
      </section>

      <section className="space-y-3 surface p-4">
        <h2 className="font-semibold">2. Type de cartes (un seul par fichier)</h2>
        <div className="grid gap-2">
          {TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => { setType(t.type); try { localStorage.setItem("lastImportType", t.type); } catch {} }}
              className={`rounded-xl border p-3 text-left ${type === t.type ? "border-accent bg-accent/10" : "border-border"}`}
            >
              <p className="font-medium">{t.title}</p>
              <p className="text-sm text-muted">{t.hint}</p>
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-border/50">
              <tr>{tpl.header.map((h) => <th key={h} className="px-3 py-1.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {tpl.rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="px-3 py-1.5">{c}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">Les formules s’écrivent entre <code>$ $</code>. La colonne 3 (tags) est facultative.</p>
        <button type="button" onClick={() => downloadTemplate(type)} className="min-h-11 text-sm text-accent underline">Télécharger ce modèle Excel</button>
      </section>

      <section className="space-y-3 surface p-4">
        <h2 className="font-semibold">3. Fichier</h2>
        <label className="btn block w-full cursor-pointer bg-accent text-center">
          {reading ? "Lecture…" : fileName ? "Choisir un autre fichier" : "Choisir un fichier Excel (.xlsx) ou CSV"}
          <input type="file" accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} className="hidden" />
        </label>
        {error && <p className="text-sm text-bad">{error}</p>}
        {sheet && (
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-sm"><Icon name="cards" size={16} /><b className="break-all">{fileName}</b> · {sheet.rows.length} ligne{sheet.rows.length > 1 ? "s" : ""}</p>
            {sheets.length > 1 && (
              <label className="block text-sm">
                Feuille
                <select value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); setHeader(detectHeader(sheets[i].rows[0])); }} className="field mt-1">
                  {sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({s.rows.length} lignes)</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} className="size-4" />
              La première ligne est un en-tête (ignorée)
            </label>
          </div>
        )}
      </section>

      <ImportReview
        items={items}
        type={type}
        extraTags={[]}
        onImported={(m) => {
          try { localStorage.setItem("lastImportDeck", path); } catch {}
          setMessage(m);
          setSheets([]);
          setFileName("");
        }}
      />
    </div>
  );
}

export default function ImportPage() {
  return (
    <Suspense>
      <ImportInner />
    </Suspense>
  );
}
