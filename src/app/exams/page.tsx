"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Icon } from "@/components/Icon";
import { db, SEP } from "@/lib/db";
import { examCountdown, parseExamDate, toExamDate } from "@/lib/exams";
import {
  DEFAULT_OUT_OF,
  deleteExam,
  entryFromForm,
  entryStatus,
  EXAM_KIND_LABEL,
  formatNumber,
  formFromEntry,
  groupByFolder,
  KIND_ORDER,
  loadExams,
  loadPreparations,
  on20,
  PREP_DAYS,
  saveExam,
  validateForm,
  weightedAverage,
  type ExamEntry,
  type ExamForm,
  type ExamKind,
  type Preparation,
} from "@/lib/grades";
import { formatDuration } from "@/lib/stats";

const emptyForm = (deckId: string): ExamForm => ({ deckId, label: "", kind: "composition", date: toExamDate(Date.now()), coef: "1", outOf: String(DEFAULT_OUT_OF), score: "" });

/** En dessous, aucune tendance entre préparation et notes n'est lisible : on le dit. */
const MIN_GRADED_FOR_PATTERN = 10;

function PrepLine({ prep, upcoming }: { prep?: Preparation; upcoming: boolean }) {
  if (!prep) return null;
  const when = upcoming ? `Ces ${PREP_DAYS} derniers jours` : `${PREP_DAYS} jours avant`;
  if (prep.reviews === 0) return <p className="text-footnote text-warn">{when} : aucune révision dans ce dossier.</p>;
  const rate = prep.success.n >= 10 ? ` · ${Math.round((prep.success.ok / prep.success.n) * 100)} % de réussite` : "";
  return (
    <p className="text-footnote text-muted tabular-nums">
      {when} : {prep.reviews} révision{prep.reviews > 1 ? "s" : ""} sur {prep.days} jour{prep.days > 1 ? "s" : ""} · {formatDuration(prep.ms)}
      {rate}
    </p>
  );
}

const dateLabel = (date: string) => {
  const at = parseExamDate(date);
  return at === null ? date : new Date(at).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

export default function ExamsPage() {
  // Une seule lecture pour tout (dossiers, échéances, préparation) : rien n'apparaît après coup.
  const data = useLiveQuery(async () => {
    const [decks, entries] = await Promise.all([db.decks.orderBy("name").toArray(), loadExams()]);
    return { decks, entries, preps: await loadPreparations(entries, decks) };
  }, []);
  // `null` : formulaire fermé ; `id` vide : nouvelle échéance.
  const [editing, setEditing] = useState<{ id: string; form: ExamForm } | null>(null);
  const [error, setError] = useState("");

  if (data === undefined) return <p className="pt-10 text-center text-muted">Chargement…</p>;
  const { decks, entries, preps } = data;

  const nameOf = new Map(decks.map((d) => [d.id, d.name]));
  const groups = groupByFolder(entries, decks);
  const overall = weightedAverage(entries);
  const gradedCount = entries.filter((e) => e.score !== undefined).length;
  const set = (patch: Partial<ExamForm>) => editing && setEditing({ ...editing, form: { ...editing.form, ...patch } });

  function open(entry?: ExamEntry) {
    setError("");
    setEditing(entry ? { id: entry.id, form: formFromEntry(entry) } : { id: "", form: emptyForm(decks![0]?.id ?? "") });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const problem = validateForm(editing.form);
    if (problem) return setError(problem);
    await saveExam(entryFromForm(editing.form, editing.id || undefined));
    setEditing(null);
  }

  async function remove() {
    if (!editing?.id || !confirm("Supprimer cette échéance ?")) return;
    await deleteExam(editing.id);
    setEditing(null);
  }

  return (
    <div className="space-y-6">
      <h1 className="pt-2 text-title font-bold">Examens</h1>

      <section className="surface space-y-1 p-5">
        <p className="text-footnote font-medium text-muted">Moyenne pondérée par les coefficients</p>
        <p className={`text-display font-bold tabular-nums ${overall === null ? "text-muted" : ""}`}>
          {overall === null ? "–" : formatNumber(overall)}
          <span className="ml-1 text-headline font-semibold text-muted">/ 20</span>
        </p>
        <p className="text-footnote text-muted">
          {gradedCount === 0 ? "Aucune note saisie pour l’instant." : `${gradedCount} épreuve${gradedCount > 1 ? "s" : ""} notée${gradedCount > 1 ? "s" : ""} sur ${entries.length}.`}
        </p>
      </section>

      {decks.length === 0 ? (
        <p className="surface p-4 text-muted">Crée d’abord un dossier (page Accueil) : une échéance se rattache à un dossier.</p>
      ) : (
        !editing && (
          <button onClick={() => open()} className="btn w-full bg-accent">
            <Icon name="plus" />
            Ajouter une échéance
          </button>
        )
      )}

      {editing && (
        <form onSubmit={submit} className="surface space-y-3 p-4" aria-label={editing.id ? "Modifier l’échéance" : "Nouvelle échéance"}>
          <h2 className="text-headline font-semibold">{editing.id ? "Modifier l’échéance" : "Nouvelle échéance"}</h2>

          <label className="block space-y-1 text-sm">
            <span className="text-muted">Dossier</span>
            <select value={editing.form.deckId} onChange={(e) => set({ deckId: e.target.value })} className="field">
              {decks.map((d) => (
                <option key={d.id} value={d.id}>{d.name.replaceAll(SEP, " › ")}</option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-sm">
            <span className="text-muted">Type</span>
            <select value={editing.form.kind} onChange={(e) => set({ kind: e.target.value as ExamKind })} className="field">
              {KIND_ORDER.map((k) => (
                <option key={k} value={k}>{EXAM_KIND_LABEL[k]}</option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-sm">
            <span className="text-muted">Intitulé (facultatif)</span>
            <input value={editing.form.label} maxLength={80} onChange={(e) => set({ label: e.target.value })} placeholder="Chapitre 4, trimestre 1…" className="field" />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="text-muted">Date</span>
            <input type="date" value={editing.form.date} onChange={(e) => set({ date: e.target.value })} className="field" />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Coefficient</span>
              <input inputMode="decimal" value={editing.form.coef} onChange={(e) => set({ coef: e.target.value })} className="field tabular-nums" />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Barème</span>
              <input inputMode="decimal" value={editing.form.outOf} onChange={(e) => set({ outOf: e.target.value })} className="field tabular-nums" />
            </label>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="text-muted">Note obtenue (laisse vide tant que ce n’est pas corrigé)</span>
            <input inputMode="decimal" value={editing.form.score} onChange={(e) => set({ score: e.target.value })} placeholder="14,5" className="field tabular-nums" />
          </label>

          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-bad">
              <Icon name="alert" size={18} className="mt-0.5" />
              {error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" className="btn flex-1 bg-accent">Enregistrer</button>
            <button type="button" onClick={() => setEditing(null)} className="btn btn-quiet">Annuler</button>
          </div>
          {editing.id && (
            <button type="button" onClick={remove} className="inline-flex min-h-11 items-center gap-1.5 text-bad">
              <Icon name="trash" size={18} />
              Supprimer cette échéance
            </button>
          )}
        </form>
      )}

      {entries.length === 0 && decks.length > 0 && !editing && (
        <p className="surface p-4 text-footnote text-muted">
          Note ici tes compositions en classe et tes examens de fin d’année, avec leur coefficient. Les notes serviront à juger si la méthode fonctionne vraiment : ce sont elles, et pas les statistiques de cartes, qui disent si tu progresses.
        </p>
      )}

      {gradedCount > 0 && gradedCount < MIN_GRADED_FOR_PATTERN && (
        <p className="px-1 text-footnote text-muted">
          Avec {gradedCount} note{gradedCount > 1 ? "s" : ""}, rapprocher la préparation des résultats ne prouve rien : une note dépend de la difficulté de l’épreuve, de ta forme, de ce qui était au programme. Ces lignes sont des repères, pas des preuves.
        </p>
      )}

      {groups.map((g) => (
        <section key={g.folder ?? "supprimé"} className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h2 className="min-w-0 text-headline font-semibold [overflow-wrap:anywhere]">{g.folder ?? "Dossier supprimé"}</h2>
            <p className="shrink-0 text-footnote text-muted tabular-nums">
              {g.average === null ? "pas de note" : <><b className="text-foreground">{formatNumber(g.average)}</b> / 20</>}
            </p>
          </div>
          <ul className="surface divide-y divide-border">
            {g.entries.map((e) => {
              const status = entryStatus(e);
              const at = parseExamDate(e.date);
              const sub = nameOf.get(e.deckId)?.split(SEP).slice(1).join(" › ");
              return (
                <li key={e.id}>
                  <button onClick={() => open(e)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium [overflow-wrap:anywhere]">{e.label || EXAM_KIND_LABEL[e.kind]}</p>
                      {sub && <p className="line-clamp-1 text-footnote text-muted">{sub}</p>}
                      <p className="text-footnote text-muted [overflow-wrap:anywhere]">
                        {e.label && `${EXAM_KIND_LABEL[e.kind]} · `}
                        {dateLabel(e.date)} · coef {formatNumber(e.coef)}
                      </p>
                      <PrepLine prep={preps.get(e.id)} upcoming={status === "upcoming"} />
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      {status === "graded" ? (
                        <>
                          <p className="font-semibold">{formatNumber(e.score!)}<span className="text-footnote font-normal text-muted"> / {formatNumber(e.outOf)}</span></p>
                          {e.outOf !== 20 && <p className="text-footnote text-muted">{formatNumber(on20(e)!)} / 20</p>}
                        </>
                      ) : status === "upcoming" ? (
                        <span className="rounded-full bg-accent/10 px-2.5 py-1 text-footnote font-medium text-accent">{at === null ? "" : examCountdown(at)}</span>
                      ) : (
                        <span className="rounded-full bg-warn/10 px-2.5 py-1 text-footnote font-medium text-warn">Note à saisir</span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
