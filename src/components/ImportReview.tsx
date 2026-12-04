"use client";

import { Icon } from "@/components/Icon";
import { useMemo, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { createNote, db, ensureDeckPath, SEP, type NoteType } from "@/lib/db";
import { rowIssue } from "@/lib/bulk";
import { formulaProblems } from "@/lib/formulas";
import { MathText } from "@/components/MathText";

export interface ReviewItem {
  /** Identifiant unique de la ligne. */
  key: string;
  /** « ligne 12 » : où la retrouver dans la source. */
  label: string;
  front: string;
  back: string;
  /** Dossier de destination (chemin complet). */
  path: string;
  tags?: string[];
  /** Ligne inutilisable : la raison. */
  error?: string;
}

const PREVIEW_LIMIT = 40;

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

/** Aperçu, contrôles (doublons, formules, lignes impossibles) et import d'une liste de cartes. */
export function ImportReview({
  items,
  type,
  extraTags,
  notice,
  onImported,
}: {
  items: ReviewItem[];
  type: NoteType;
  /** Tags ajoutés à toutes les cartes. */
  extraTags: string[];
  /** Messages propres à la source (lignes ignorées…). */
  notice?: ReactNode;
  onImported: (message: string) => void;
}) {
  const existing = useLiveQuery(async () => new Set((await db.notes.toArray()).map((n) => n.front.trim())), []);
  const [mathematica, setMathematica] = useState(() => readStored("mathematica") !== "0");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);

  const rows = useMemo(() => {
    const seen = new Set<string>();
    return items.map((it) => {
      const key = it.front.trim();
      const duplicate = !!(existing?.has(key) || seen.has(key));
      seen.add(key);
      const issue = it.error ?? rowIssue(it, type);
      return {
        it,
        duplicate,
        issue,
        // « pas de réponse » reste importable (carte avec verso vide) ; le reste est bloquant.
        blocking: !!(it.error || (issue && issue !== "pas de réponse") || !it.path),
        formulas: [...formulaProblems(it.front, mathematica), ...formulaProblems(it.back, mathematica)],
      };
    });
  }, [items, existing, type, mathematica]);

  const toImport = rows.filter((r) => !r.blocking && !(skipDuplicates && r.duplicate));
  const blocked = rows.filter((r) => r.blocking);
  const duplicates = rows.filter((r) => r.duplicate).length;
  const withFormulaIssues = rows.filter((r) => r.formulas.length).length;
  const folders = new Set(rows.map((r) => r.it.path).filter(Boolean));
  const missingPath = rows.some((r) => !r.it.path);

  async function run() {
    setProgress(0);
    const ids = new Map<string, string>();
    let n = 0;
    for (const r of toImport) {
      if (!ids.has(r.it.path)) ids.set(r.it.path, await ensureDeckPath(r.it.path));
      await createNote({
        deckId: ids.get(r.it.path)!,
        type,
        front: r.it.front,
        back: r.it.back,
        tags: [...new Set([...(r.it.tags ?? []), ...extraTags])],
        mathematica,
      });
      setProgress(++n);
    }
    try { localStorage.setItem("mathematica", mathematica ? "1" : "0"); } catch {}
    setProgress(null);
    onImported(`✓ ${n} carte${n > 1 ? "s" : ""} importée${n > 1 ? "s" : ""} dans ${new Set(toImport.map((r) => r.it.path)).size} dossier${new Set(toImport.map((r) => r.it.path)).size > 1 ? "s" : ""}.`);
  }

  if (items.length === 0) return notice ? <div className="space-y-2">{notice}</div> : null;

  return (
    <section className="space-y-3">
      <div className="space-y-2 surface p-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mathematica} onChange={(e) => setMathematica(e.target.checked)} className="size-4" />
          Formules en syntaxe Mathematica (sinon LaTeX)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} className="size-4" />
          Ignorer les doublons ({duplicates})
        </label>
      </div>

      <p className="text-sm">
        <b>{items.length}</b> carte{items.length > 1 ? "s" : ""} détectée{items.length > 1 ? "s" : ""} · {folders.size} dossier{folders.size > 1 ? "s" : ""}
        {withFormulaIssues > 0 && <span className="text-warn"> · <Icon name="alert" size={14} className="inline align-text-bottom" /> {withFormulaIssues} avec formule à vérifier</span>}
      </p>
      {notice}
      {missingPath && <p className="text-sm text-bad">Indique un dossier de destination.</p>}
      {blocked.length > 0 && !missingPath && (
        <p className="text-sm text-bad">
          {blocked.length} ligne{blocked.length > 1 ? "s" : ""} impossible{blocked.length > 1 ? "s" : ""} à importer (la première : {blocked[0].it.label}, {blocked[0].issue}).
        </p>
      )}

      {rows.slice(0, PREVIEW_LIMIT).map((r) => (
        <div key={r.it.key} className={`rounded-xl border bg-card p-3 text-sm ${r.formulas.length || r.issue ? "border-warn" : "border-border"} ${skipDuplicates && r.duplicate ? "opacity-50" : ""}`}>
          <p className="mb-1 text-xs text-muted">
            {r.it.label} · {r.it.path ? r.it.path.replaceAll(SEP, " › ") : "—"}
            {r.duplicate && " · doublon"}
            {r.issue && ` · ${r.issue}`}
          </p>
          <MathText text={r.it.front} mathematica={mathematica} />
          {r.it.back && <MathText text={r.it.back} mathematica={mathematica} className="mt-1 border-t border-border pt-1 text-muted" />}
          {r.it.tags && r.it.tags.length > 0 && <p className="mt-1 text-xs text-accent">{r.it.tags.map((t) => `#${t}`).join(" ")}</p>}
          {r.formulas.map((f, k) => <p key={k} className="mt-1 text-xs text-warn"><Icon name="alert" size={12} className="mr-1 inline align-text-bottom" /><code>{f.src}</code> : {f.message}</p>)}
        </div>
      ))}
      {rows.length > PREVIEW_LIMIT && <p className="text-center text-sm text-muted">… et {rows.length - PREVIEW_LIMIT} autres cartes (non affichées, mais importées).</p>}

      <button onClick={run} disabled={progress !== null || toImport.length === 0 || missingPath} className="btn w-full bg-accent disabled:opacity-40">
        {progress !== null ? `Import… ${progress}/${toImport.length}` : `Importer ${toImport.length} carte${toImport.length > 1 ? "s" : ""}`}
      </button>
    </section>
  );
}
