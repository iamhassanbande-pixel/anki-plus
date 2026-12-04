"use client";

import { Icon, type IconName } from "@/components/Icon";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  db,
  deckFamily,
  deleteNote,
  deleteNotes,
  duplicateNote,
  moveNote,
  moveNotes,
  noteFlags,
  NOTE_TYPE_LABEL,
  parseTags,
  searchNotes,
  setNoteSuspended,
  setNotesSuspended,
  SEP,
  updateNoteTags,
  LEECH_LAPSES,
  type CardRec,
  type NoteFlagFilter,
} from "@/lib/db";
import { MathText } from "@/components/MathText";

const PAGE = 30;

type Panel = "move" | "tags" | null;

export default function Browse() {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [flag, setFlag] = useState<NoteFlagFilter>("all");
  const [deckFilter, setDeckFilter] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [moving, setMoving] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<Panel>(null);
  const [tagText, setTagText] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [msg, setMsg] = useState("");

  // La recherche attend la fin de la frappe : sur des milliers de notes, inutile de relancer à chaque lettre.
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQ(q); setLimit(PAGE); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const results = useLiveQuery(async () => {
    const all = await db.decks.toArray();
    return searchNotes({ text: debouncedQ, flag, deckIds: deckFilter ? deckFamily(all, deckFilter) : undefined });
  }, [debouncedQ, flag, deckFilter]);
  const flags = useLiveQuery(noteFlags, []);
  const totalNotes = useLiveQuery(() => db.notes.count(), []);

  const page = useMemo(() => results?.slice(0, limit) ?? [], [results, limit]);
  const pageKey = page.map((n) => n.id).join(",");
  // Les cartes ne sont lues que pour les notes affichées.
  const pageCards = useLiveQuery(async () => (page.length ? db.cards.where("noteId").anyOf(page.map((n) => n.id)).toArray() : []), [pageKey]);

  const deckName = useMemo(() => new Map((decks ?? []).map((d) => [d.id, d.name])), [decks]);
  const cardsOf = useMemo(() => {
    const m = new Map<string, CardRec[]>();
    for (const c of pageCards ?? []) m.set(c.noteId, [...(m.get(c.noteId) ?? []), c]);
    return m;
  }, [pageCards]);

  if (!results || !decks) return <p className="pt-10 text-center text-muted">Chargement…</p>;

  const ids = [...selected];
  const flagsOf = (noteId: string) => {
    const cs = cardsOf.get(noteId) ?? [];
    return {
      leech: cs.some((c) => !c.suspended && c.fsrs.lapses >= LEECH_LAPSES),
      suspended: cs.length > 0 && cs.every((c) => c.suspended),
      count: cs.length,
    };
  };

  const chips: { id: NoteFlagFilter; label: string; icon?: IconName }[] = [
    { id: "all", label: "Toutes" },
    { id: "leech", label: `Rebelles ${flags?.leech.size ?? 0}`, icon: "alert" },
    { id: "suspended", label: `Suspendues ${flags?.suspended.size ?? 0}`, icon: "pause" },
  ];

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const leaveSelection = () => { setSelecting(false); setSelected(new Set()); setPanel(null); };

  async function act(label: (n: number) => string, fn: (ids: string[]) => Promise<unknown>) {
    const n = ids.length;
    await fn(ids);
    setMsg(`✓ ${label(n)}`);
    setSelected(new Set());
    setPanel(null);
  }
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

  return (
    <div className={`space-y-3 ${selecting ? "pb-40" : ""}`}>
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-title font-bold">Cartes</h1>
        <button onClick={() => (selecting ? leaveSelection() : setSelecting(true))} className={`min-h-11 rounded-xl px-3.5 text-sm font-medium ${selecting ? "bg-accent text-on-solid" : "border border-border bg-card"}`}>
          {selecting ? "Terminé" : "Sélectionner"}
        </button>
      </div>

      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher texte, #tag, dossier…" className="field" />
      <select value={deckFilter} onChange={(e) => { setDeckFilter(e.target.value); setLimit(PAGE); }} className="field">
        <option value="">Tous les dossiers</option>
        {decks.map((d) => <option key={d.id} value={d.id}>{d.name.replaceAll(SEP, " › ")}</option>)}
      </select>
      <div className="flex gap-2">
        {chips.map((c) => (
          <button key={c.id} onClick={() => { setFlag(c.id); setLimit(PAGE); }} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm ${flag === c.id ? "border-accent bg-accent text-on-solid" : "border-border bg-card"}`}>
            {c.icon && <Icon name={c.icon} size={14} />}{c.label}
          </button>
        ))}
      </div>

      {msg && <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">{msg}</p>}
      <p className="text-sm text-muted">
        {plural(results.length, "note")}
        {results.length !== totalNotes && totalNotes !== undefined ? ` sur ${totalNotes}` : ""}
        {results.length > limit ? ` · ${limit} affichées` : ""}
      </p>

      {page.map((n) => {
        const f = flagsOf(n.id);
        const checked = selected.has(n.id);
        return (
          <div
            key={n.id}
            onClick={selecting ? () => toggle(n.id) : undefined}
            className={`rounded-xl border bg-card p-3.5 shadow-card ${checked ? "border-accent ring-1 ring-accent" : "border-border"} ${f.suspended ? "opacity-60" : ""} ${selecting ? "cursor-pointer" : ""}`}
          >
            <div className="flex gap-3">
              {selecting && (
                <input type="checkbox" checked={checked} onChange={() => toggle(n.id)} onClick={(e) => e.stopPropagation()} aria-label="Sélectionner" className="mt-1 size-5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <MathText text={n.front} mathematica={n.mathematica} className="text-base" />
                {n.back && <MathText text={n.back} mathematica={n.mathematica} className="mt-2 border-t border-border pt-2 text-sm text-muted" />}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span className="rounded bg-raised px-1.5 py-0.5">{NOTE_TYPE_LABEL[n.type]}{f.count > 1 ? ` ×${f.count}` : ""}</span>
                  {f.leech && <span className="inline-flex items-center gap-1 rounded bg-bad/15 px-1.5 py-0.5 text-bad"><Icon name="alert" size={12} />rebelle</span>}
                  {f.suspended && <span className="inline-flex items-center gap-1 rounded bg-raised px-1.5 py-0.5"><Icon name="pause" size={12} />suspendue</span>}
                  <span>{deckName.get(n.deckId)?.replaceAll(SEP, " › ")}</span>
                  {n.tags.map((t) => <button key={t} onClick={(e) => { e.stopPropagation(); setQ(`#${t}`); }} className="-my-1 py-1 text-accent">#{t}</button>)}
                </div>
              </div>
            </div>
            {!selecting && (
              <>
                <div className="mt-2 flex flex-wrap gap-1 border-t border-border pt-2 text-sm">
                  <Link href={`/edit?id=${n.id}`} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-accent">Modifier</Link>
                  <button onClick={() => setNoteSuspended(n.id, !f.suspended)} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-accent">{f.suspended ? "Réactiver" : "Suspendre"}</button>
                  <button onClick={() => duplicateNote(n.id)} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-accent">Dupliquer</button>
                  <button onClick={() => setMoving(moving === n.id ? null : n.id)} className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-accent">Déplacer</button>
                  <button onClick={() => confirm("Supprimer cette carte ?") && deleteNote(n.id)} className="inline-flex min-h-11 items-center rounded-lg px-2.5 ml-auto text-bad">Supprimer</button>
                </div>
                {moving === n.id && (
                  <select
                    value={n.deckId}
                    onChange={async (e) => { await moveNote(n.id, e.target.value); setMoving(null); }}
                    className="field mt-2"
                  >
                    {decks.map((d) => <option key={d.id} value={d.id}>{d.name.replaceAll(SEP, " › ")}</option>)}
                  </select>
                )}
              </>
            )}
          </div>
        );
      })}

      {results.length > limit && (
        <button onClick={() => setLimit((l) => l + PAGE)} className="btn w-full border border-border bg-card text-foreground">
          Afficher {Math.min(PAGE, results.length - limit)} de plus ({results.length - limit} restantes)
        </button>
      )}
      {results.length === 0 && <p className="py-6 text-center text-muted">Aucune carte ne correspond.</p>}

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 border-t border-border bg-card/95 px-4 py-3 shadow-float backdrop-blur">
          <div className="mx-auto max-w-xl space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">{plural(ids.length, "sélectionnée")}</span>
              <span className="flex gap-4">
                <button onClick={() => setSelected(new Set(results.map((n) => n.id)))} className="text-accent">Tout ({results.length})</button>
                <button onClick={() => setSelected(new Set())} disabled={ids.length === 0} className="text-muted disabled:opacity-40">Aucune</button>
              </span>
            </div>

            {panel === "move" && (
              <div className="flex gap-2">
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="field">
                  <option value="">Choisir un dossier…</option>
                  {decks.map((d) => <option key={d.id} value={d.id}>{d.name.replaceAll(SEP, " › ")}</option>)}
                </select>
                <button disabled={!moveTo || ids.length === 0} onClick={() => act((n) => `${plural(n, "carte")} déplacée${n > 1 ? "s" : ""}`, (i) => moveNotes(i, moveTo))} className="btn bg-accent px-4 disabled:opacity-40">OK</button>
              </div>
            )}
            {panel === "tags" && (
              <div className="space-y-2">
                <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="Tags : analyse examen" className="field" />
                <div className="flex gap-2">
                  <button disabled={!parseTags(tagText).length || ids.length === 0} onClick={() => act((n) => `tags ajoutés à ${plural(n, "carte")}`, (i) => updateNoteTags(i, parseTags(tagText), "add"))} className="btn flex-1 bg-accent py-2 text-sm disabled:opacity-40">Ajouter</button>
                  <button disabled={!parseTags(tagText).length || ids.length === 0} onClick={() => act((n) => `tags retirés de ${plural(n, "carte")}`, (i) => updateNoteTags(i, parseTags(tagText), "remove"))} className="btn flex-1 btn-quiet py-2 text-sm disabled:opacity-40">Retirer</button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <button disabled={ids.length === 0} onClick={() => setPanel(panel === "move" ? null : "move")} className="text-accent disabled:opacity-40">Déplacer</button>
              <button disabled={ids.length === 0} onClick={() => setPanel(panel === "tags" ? null : "tags")} className="text-accent disabled:opacity-40">Tags</button>
              <button disabled={ids.length === 0} onClick={() => act((n) => `${plural(n, "carte")} suspendue${n > 1 ? "s" : ""}`, (i) => setNotesSuspended(i, true))} className="text-accent disabled:opacity-40">Suspendre</button>
              <button disabled={ids.length === 0} onClick={() => act((n) => `${plural(n, "carte")} réactivée${n > 1 ? "s" : ""}`, (i) => setNotesSuspended(i, false))} className="text-accent disabled:opacity-40">Réactiver</button>
              <button
                disabled={ids.length === 0}
                onClick={() => confirm(`Supprimer ${plural(ids.length, "carte")} ? Cette action est définitive.`) && act((n) => `${plural(n, "carte")} supprimée${n > 1 ? "s" : ""}`, deleteNotes)}
                className="ml-auto text-bad disabled:opacity-40"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
