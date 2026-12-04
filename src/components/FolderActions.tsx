"use client";

import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useState } from "react";
import { deleteFolder, ensureDeckPath, mergeFolders, moveFolder, moveTargets, renameFolder, SEP, setDeckRetention, setExamDate, inFolder } from "@/lib/db";
import { clampRetention, RETENTION_MAX, RETENTION_MIN } from "@/lib/retention";
import { examCountdown, parseExamDate, toExamDate } from "@/lib/exams";
import type { FolderNode } from "@/lib/folders";

type Panel = "exam" | "retention" | "move" | "merge" | null;

const pretty = (p: string) => p.replaceAll(SEP, " › ");

/** Menu d'un dossier : réviser, importer, renommer, date d'examen, déplacer, fusionner, supprimer. */
export function FolderActions({ node, paths, retention, onExpand, onClose }: { node: FolderNode; paths: string[]; /** Rétention qui s'applique à ce dossier (la sienne, héritée, ou le réglage général). */ retention: number; onExpand: () => void; onClose: () => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState("");
  const [date, setDate] = useState(node.deck?.examDate ?? "");
  const [dest, setDest] = useState<string | null>(null);
  const [mergeInto, setMergeInto] = useState<string | null>(null);
  const [ret, setRet] = useState(Math.round(retention * 100));

  const moveOptions = moveTargets(paths, node.path);
  const mergeOptions = paths.filter((p) => !inFolder(p, node.path) && !inFolder(node.path, p));
  const parent = node.path.includes(SEP) ? node.path.slice(0, node.path.lastIndexOf(SEP)) : "";
  const count = node.stats.total + node.stats.suspended;
  const currentExam = parseExamDate(node.deck?.examDate);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Échec.");
    }
  }

  async function addChild() {
    const child = prompt(`Nouveau sous-dossier dans « ${pretty(node.path)} »`)?.trim();
    if (!child) return;
    await run(async () => {
      await ensureDeckPath(`${node.path}${SEP}${child.replaceAll(SEP, ":")}`);
      onExpand();
    });
  }

  async function rename() {
    const next = prompt("Nouveau nom", node.name)?.trim();
    if (next) await run(() => renameFolder(node.path, next));
  }

  async function remove() {
    if (confirm(`Supprimer « ${pretty(node.path)} », ses sous-dossiers et ${count} carte(s) ?`)) await run(() => deleteFolder(node.path));
  }

  const link = "inline-flex min-h-11 items-center gap-1.5 rounded-full bg-raised px-3.5 text-accent";
  const target = dest ?? (moveOptions[0] ?? "");
  const mergeTarget = mergeInto ?? (mergeOptions[0] ?? "");

  return (
    <div className="border-t border-border bg-background/40 px-3 py-3 text-sm">
      <div className="flex flex-wrap gap-2">
        {node.deck && <Link href={`/review?deck=${node.deck.id}`} className={link}>Révisions dues (chrono)</Link>}
        {node.deck && <Link href={`/import?deck=${node.deck.id}`} className={link}>Importer des cartes</Link>}
        <button onClick={addChild} className={link}>+ Sous-dossier</button>
        <button onClick={rename} className={link}>Renommer</button>
        {node.deck && <button onClick={() => setPanel(panel === "exam" ? null : "exam")} className={link}><Icon name="calendar" size={16} />Date d’examen</button>}
        {node.deck && <button onClick={() => setPanel(panel === "retention" ? null : "retention")} className={link}><Icon name="target" size={16} />Rétention</button>}
        {node.deck && <button onClick={() => setPanel(panel === "move" ? null : "move")} className={link}>Déplacer</button>}
        {node.deck && <button onClick={() => setPanel(panel === "merge" ? null : "merge")} className={link}>Fusionner dans…</button>}
        <button onClick={remove} className="ml-auto inline-flex min-h-11 items-center rounded-full px-3.5 text-bad">Supprimer</button>
      </div>

      {panel === "exam" && node.deck && (
        <div className="mt-3 space-y-2 rounded-xl bg-raised p-3">
          <p className="text-muted">
            Les sous-dossiers héritent de cette date. À l’approche du jour J, la session du jour rappelle les cartes qui risquent d’être oubliées d’ici là et introduit plus vite les nouvelles.
          </p>
          <div className="flex items-center gap-2">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field" />
            <button
              disabled={!parseExamDate(date)}
              onClick={() => run(() => setExamDate(node.deck!.id, date))}
              className="btn min-h-11 bg-accent px-4 py-2 text-sm disabled:opacity-40"
            >
              Enregistrer
            </button>
          </div>
          {currentExam !== null && (
            <p className="flex items-center justify-between">
              <span className="text-muted">Actuellement : {node.deck.examDate} ({examCountdown(currentExam)})</span>
              <button onClick={() => run(() => setExamDate(node.deck!.id, null))} className="text-bad">Effacer</button>
            </p>
          )}
          <button onClick={() => setDate(toExamDate(Date.now() + 7 * 86_400_000))} className="text-muted underline">Dans une semaine</button>
        </div>
      )}

      {panel === "retention" && node.deck && (
        <div className="mt-3 space-y-2 rounded-xl bg-raised p-3">
          <p className="text-muted">
            Chance de te souvenir d’une carte de ce dossier le jour où elle revient. 95 % pour une matière à enjeu (plus de révisions), 85 % pour le reste (moins). Les sous-dossiers en héritent.
          </p>
          <div className="flex items-center gap-3">
            <input type="range" min={RETENTION_MIN * 100} max={RETENTION_MAX * 100} value={ret} onChange={(e) => setRet(Number(e.target.value))} className="h-11 flex-1" />
            <span className="w-12 text-right font-semibold">{ret} %</span>
          </div>
          <div className="flex items-center justify-between">
            <button onClick={() => run(() => setDeckRetention(node.deck!.id, clampRetention(ret / 100)))} className="btn min-h-11 bg-accent px-4 py-2 text-sm">Enregistrer</button>
            {node.deck.retention !== undefined && (
              <button onClick={() => run(() => setDeckRetention(node.deck!.id, null))} className="text-bad">Hériter du réglage général</button>
            )}
          </div>
          <p className="text-xs text-muted">
            Actuellement : {Math.round(retention * 100)} %{node.deck.retention !== undefined ? " (propre à ce dossier)" : ""}. Ne change que les prochaines dates de révision.
          </p>
        </div>
      )}

      {panel === "move" && node.deck && (
        <div className="mt-3 space-y-2 rounded-xl bg-raised p-3">
          <p className="text-muted">Déplace « {node.name} » et ses sous-dossiers (avec leurs cartes) dans :</p>
          <select value={target} onChange={(e) => setDest(e.target.value)} className="field">
            {parent && <option value="">(racine)</option>}
            {moveOptions.map((p) => <option key={p} value={p}>{pretty(p)}</option>)}
          </select>
          <button onClick={() => run(() => moveFolder(node.path, target))} className="btn min-h-11 bg-accent px-4 py-2 text-sm">Déplacer</button>
        </div>
      )}

      {panel === "merge" && node.deck && (
        <div className="mt-3 space-y-2 rounded-xl bg-raised p-3">
          <p className="text-muted">
            Fusionne « {node.name} » dans un autre dossier : ses {count} carte(s) et ses sous-dossiers rejoignent la destination (les dossiers de même nom sont réunis), puis « {node.name} » disparaît.
          </p>
          {mergeOptions.length === 0 ? (
            <p>Aucun autre dossier disponible.</p>
          ) : (
            <>
              <select value={mergeTarget} onChange={(e) => setMergeInto(e.target.value)} className="field">
                {mergeOptions.map((p) => <option key={p} value={p}>{pretty(p)}</option>)}
              </select>
              <button
                onClick={() => confirm(`Fusionner « ${pretty(node.path)} » dans « ${pretty(mergeTarget)} » ? Cette action est définitive.`) && run(() => mergeFolders(node.path, mergeTarget))}
                className="btn min-h-11 bg-accent px-4 py-2 text-sm"
              >
                Fusionner
              </button>
            </>
          )}
        </div>
      )}

      {error && <p className="mt-2 text-bad">{error}</p>}
    </div>
  );
}
