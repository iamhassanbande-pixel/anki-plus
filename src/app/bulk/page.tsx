"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { createNote, db, ensureDeckPath, parseTags, SEP, type NoteType } from "@/lib/db";
import { parseBulk, rowIssue } from "@/lib/bulk";
import { formulaProblems } from "@/lib/formulas";
import { MathText } from "@/components/MathText";

const EXAMPLE = `## École::Maths::Chapitre 1
Dérivée de $x^n$ ? :: $n x^(n-1)$
La somme des angles d'un triangle vaut {{c1::180°}}
Théorème de Pythagore :: $a^2 + b^2 == c^2$

## Perso::Python
Que renvoie len([1, 2, 3]) ? :: 3`;

const TYPES: { type: Exclude<NoteType, "cloze">; label: string }[] = [
  { type: "basic", label: "Basique" },
  { type: "reversed", label: "Recto-verso" },
  { type: "typed", label: "Saisie" },
];

const PREVIEW_LIMIT = 40;

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

export default function Bulk() {
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const existing = useLiveQuery(async () => new Set((await db.notes.toArray()).map((n) => n.front.trim())), []);
  const [text, setText] = useState("");
  const [defaultDeck, setDefaultDeck] = useState(() => readStored("lastBulkDeck") ?? "");
  const [type, setType] = useState<Exclude<NoteType, "cloze">>("basic");
  const [tags, setTags] = useState("");
  const [mathematica, setMathematica] = useState(() => readStored("mathematica") !== "0");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const analysis = useMemo(() => {
    const { rows, invalid } = parseBulk(text);
    const seen = new Set<string>();
    const items = rows.map((r) => {
      const key = r.front.trim();
      const duplicate = existing?.has(key) || seen.has(key);
      seen.add(key);
      return {
        row: r,
        path: r.deck ?? defaultDeck.trim(),
        duplicate: !!duplicate,
        issue: rowIssue(r, type),
        formulas: [...formulaProblems(r.front, mathematica), ...formulaProblems(r.back, mathematica)],
      };
    });
    return { items, invalid };
  }, [text, existing, defaultDeck, type, mathematica]);

  const { items, invalid } = analysis;
  const missingDeck = items.some((i) => !i.path);
  const blocked = items.filter((i) => (i.issue && i.issue !== "pas de réponse") || !i.path);
  const duplicates = items.filter((i) => i.duplicate).length;
  const toImport = items.filter((i) => !(i.issue && i.issue !== "pas de réponse") && i.path && !(skipDuplicates && i.duplicate));
  const withFormulaIssues = items.filter((i) => i.formulas.length).length;
  const folders = new Set(items.map((i) => i.path).filter(Boolean));

  async function run() {
    setMessage("");
    setProgress(0);
    const ids = new Map<string, number>();
    const tagList = parseTags(tags);
    let n = 0;
    for (const it of toImport) {
      if (!ids.has(it.path)) ids.set(it.path, await ensureDeckPath(it.path));
      await createNote({ deckId: ids.get(it.path)!, type, front: it.row.front, back: it.row.back, tags: tagList, mathematica });
      setProgress(++n);
    }
    try { localStorage.setItem("lastBulkDeck", defaultDeck); localStorage.setItem("mathematica", mathematica ? "1" : "0"); } catch {}
    setProgress(null);
    setText("");
    setMessage(`✓ ${n} carte${n > 1 ? "s" : ""} importée${n > 1 ? "s" : ""} dans ${folders.size} dossier${folders.size > 1 ? "s" : ""}.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Saisie en masse</h1>
        <Link href="/add" className="text-sm text-muted">Une carte →</Link>
      </div>
      <p className="text-sm text-muted">
        Une carte par ligne : <code>question :: réponse</code> (ou une tabulation, pour coller depuis un tableur). Une ligne avec <code>{"{{c1::…}}"}</code> n’a pas besoin de réponse.
        <code> ## Dossier::Sous-dossier</code> change le dossier des lignes qui suivent ; <code>&lt;br&gt;</code> fait un retour à la ligne.
      </p>

      {message && <p className="rounded-xl bg-green-600/10 p-3 text-sm text-green-700 dark:text-green-400">{message}</p>}

      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} spellCheck={false} placeholder={EXAMPLE} className="field font-mono text-sm" />
      {!text && <button onClick={() => setText(EXAMPLE)} className="text-sm text-sky-600 underline">Insérer un exemple</button>}

      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Dossier par défaut (lignes sans en-tête)</span>
          <input list="decks" value={defaultDeck} onChange={(e) => setDefaultDeck(e.target.value)} placeholder="École::Maths::Chapitre 1" className="field" />
          <datalist id="decks">{decks?.map((d) => <option key={d.id} value={d.name} />)}</datalist>
        </label>
        <div className="flex gap-2">
          {TYPES.map((t) => (
            <button key={t.type} type="button" onClick={() => setType(t.type)} className={`flex-1 rounded-lg border px-2 py-2 text-sm ${type === t.type ? "border-sky-600 bg-sky-600 text-white" : "border-border bg-background"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags pour toutes les cartes : analyse examen" className="field" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mathematica} onChange={(e) => setMathematica(e.target.checked)} className="size-4" />
          Formules en syntaxe Mathematica (sinon LaTeX)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} className="size-4" />
          Ignorer les doublons ({duplicates})
        </label>
      </div>

      {items.length > 0 && (
        <section className="space-y-2">
          <p className="text-sm">
            <b>{items.length}</b> carte{items.length > 1 ? "s" : ""} détectée{items.length > 1 ? "s" : ""} · {folders.size} dossier{folders.size > 1 ? "s" : ""}
            {withFormulaIssues > 0 && <span className="text-orange-600"> · ⚠ {withFormulaIssues} avec formule à vérifier</span>}
            {invalid.length > 0 && <span className="text-orange-600"> · {invalid.length} ligne{invalid.length > 1 ? "s" : ""} sans question ignorée{invalid.length > 1 ? "s" : ""} ({invalid.slice(0, 5).join(", ")})</span>}
          </p>
          {missingDeck && <p className="text-sm text-red-600">Indique un dossier par défaut, ou ajoute un en-tête <code>## Dossier</code> avant les premières lignes.</p>}
          {blocked.length > 0 && !missingDeck && <p className="text-sm text-red-600">{blocked.length} ligne{blocked.length > 1 ? "s" : ""} impossible{blocked.length > 1 ? "s" : ""} à importer ({blocked[0].issue}, ligne {blocked[0].row.line}).</p>}

          {items.slice(0, PREVIEW_LIMIT).map((it) => (
            <div key={it.row.line} className={`rounded-xl border p-3 text-sm ${it.formulas.length || it.issue ? "border-orange-500" : "border-border"} bg-card ${skipDuplicates && it.duplicate ? "opacity-50" : ""}`}>
              <p className="mb-1 text-xs text-muted">
                ligne {it.row.line} · {it.path ? it.path.replaceAll(SEP, " › ") : "—"}
                {it.duplicate && " · doublon"}
                {it.issue && ` · ${it.issue}`}
              </p>
              <MathText text={it.row.front} mathematica={mathematica} />
              {it.row.back && <MathText text={it.row.back} mathematica={mathematica} className="mt-1 border-t border-border pt-1 text-muted" />}
              {it.formulas.map((f, k) => <p key={k} className="mt-1 text-xs text-orange-600">⚠ <code>{f.src}</code> : {f.message}</p>)}
            </div>
          ))}
          {items.length > PREVIEW_LIMIT && <p className="text-center text-sm text-muted">… et {items.length - PREVIEW_LIMIT} autres cartes (non affichées, mais importées).</p>}

          <button onClick={run} disabled={progress !== null || toImport.length === 0 || missingDeck} className="btn w-full bg-sky-600 disabled:opacity-40">
            {progress !== null ? `Import… ${progress}/${toImport.length}` : `Importer ${toImport.length} carte${toImport.length > 1 ? "s" : ""}`}
          </button>
        </section>
      )}
    </div>
  );
}
