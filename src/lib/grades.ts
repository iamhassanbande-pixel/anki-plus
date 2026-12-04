// Échéances et notes : compositions en classe, examens de fin d'année, etc.
//
// Une échéance est rattachée à un dossier (un dossier de premier niveau regroupe ses sous-dossiers à l'affichage).
// Elle est stockée comme un réglage synchronisé « exam:<id> » : elle suit donc la synchronisation et la sauvegarde
// existantes, sans nouvelle table ni migration Supabase.
//
// Ce module ne touche pas au planning des cartes (la date d'examen d'un dossier, dans le menu du dossier, reste seule à
// l'influencer). Il sert à mesurer : « est-ce que ça marche » se juge sur les notes obtenues.

import { db, SEP, type Deck } from "./db";
import { newId } from "./id";
import { daysToExam, parseExamDate } from "./exams";

export type ExamKind = "composition" | "final" | "other";

export const EXAM_KIND_LABEL: Record<ExamKind, string> = {
  composition: "Composition en classe",
  final: "Examen de fin d’année",
  other: "Autre",
};

export const KIND_ORDER: ExamKind[] = ["composition", "final", "other"];

export interface ExamEntry {
  id: string;
  /** Dossier concerné (n'importe quel niveau). */
  deckId: string;
  /** Intitulé libre (« Chapitre 4 », « Trimestre 1 »). Peut être vide : le type s'affiche alors. */
  label: string;
  kind: ExamKind;
  /** « AAAA-MM-JJ » */
  date: string;
  /** Poids dans la moyenne (> 0). */
  coef: number;
  /** Barème (20 par défaut). */
  outOf: number;
  /** Note obtenue ; absente tant que l'épreuve n'est pas corrigée. */
  score?: number;
}

export const EXAM_KEY_PREFIX = "exam:";
export const MAX_COEF = 100;
export const DEFAULT_OUT_OF = 20;

// ---------- saisie ----------

/** « 14,5 » ou « 14.5 » → 14,5 ; null si ce n'est pas un nombre (vide compris). */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Nombre affiché à la française, sans zéros inutiles : 14,5 ; 12. */
export const formatNumber = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

export interface ExamForm {
  deckId: string;
  label: string;
  kind: ExamKind;
  date: string;
  coef: string;
  outOf: string;
  score: string;
}

/** Message d'erreur lisible, ou null si le formulaire est valide. */
export function validateForm(f: ExamForm): string | null {
  if (!f.deckId) return "Choisis un dossier.";
  if (parseExamDate(f.date) === null) return "La date n’est pas valide.";
  const coef = parseNumber(f.coef);
  if (coef === null || coef <= 0 || coef > MAX_COEF) return `Le coefficient doit être un nombre entre 0 et ${MAX_COEF}.`;
  const outOf = parseNumber(f.outOf);
  if (outOf === null || outOf <= 0 || outOf > 1000) return "Le barème doit être un nombre positif.";
  if (f.score.trim() !== "") {
    const score = parseNumber(f.score);
    if (score === null) return "La note n’est pas un nombre.";
    if (score > outOf) return "La note dépasse le barème.";
  }
  return null;
}

/** Formulaire valide → échéance. */
export function entryFromForm(f: ExamForm, id = newId()): ExamEntry {
  const score = f.score.trim() === "" ? undefined : (parseNumber(f.score) as number);
  return {
    id,
    deckId: f.deckId,
    label: f.label.trim().slice(0, 80),
    kind: f.kind,
    date: f.date,
    coef: parseNumber(f.coef) as number,
    outOf: parseNumber(f.outOf) as number,
    ...(score === undefined ? {} : { score }),
  };
}

export const formFromEntry = (e: ExamEntry): ExamForm => ({
  deckId: e.deckId,
  label: e.label,
  kind: e.kind,
  date: e.date,
  coef: formatNumber(e.coef),
  outOf: formatNumber(e.outOf),
  score: e.score === undefined ? "" : formatNumber(e.score),
});

/** Valeur lue dans les réglages : on ne fait confiance à rien (données synchronisées, sauvegardes anciennes). */
export function reviveEntry(id: string, v: unknown): ExamEntry | null {
  const o = v as Partial<ExamEntry> | null;
  if (!o || typeof o !== "object") return null;
  const kind = KIND_ORDER.includes(o.kind as ExamKind) ? (o.kind as ExamKind) : "other";
  if (typeof o.deckId !== "string" || parseExamDate(o.date) === null) return null;
  const coef = typeof o.coef === "number" && o.coef > 0 ? o.coef : 1;
  const outOf = typeof o.outOf === "number" && o.outOf > 0 ? o.outOf : DEFAULT_OUT_OF;
  const score = typeof o.score === "number" && o.score >= 0 && o.score <= outOf ? o.score : undefined;
  return { id, deckId: o.deckId, label: typeof o.label === "string" ? o.label : "", kind, date: o.date as string, coef, outOf, ...(score === undefined ? {} : { score }) };
}

// ---------- calculs ----------

/** Note ramenée sur 20 ; null tant qu'il n'y en a pas. */
export const on20 = (e: ExamEntry): number | null => (e.score === undefined ? null : (e.score / e.outOf) * 20);

/** Moyenne pondérée sur 20 des épreuves notées ; null s'il n'y en a aucune. */
export function weightedAverage(entries: ExamEntry[]): number | null {
  let sum = 0;
  let weight = 0;
  for (const e of entries) {
    const n = on20(e);
    if (n === null) continue;
    sum += n * e.coef;
    weight += e.coef;
  }
  return weight > 0 ? sum / weight : null;
}

export type EntryStatus = "graded" | "upcoming" | "awaiting";

/** Notée ; à venir (aujourd'hui compris) ; passée sans note saisie. */
export function entryStatus(e: ExamEntry, now = Date.now()): EntryStatus {
  if (e.score !== undefined) return "graded";
  const at = parseExamDate(e.date);
  return at !== null && daysToExam(at, now) >= 0 ? "upcoming" : "awaiting";
}

/** Nom du dossier de premier niveau (« Maths::Analyse » → « Maths »). */
export const topFolder = (deckName: string) => deckName.split(SEP)[0];

export interface FolderGroup {
  /** Dossier de premier niveau, ou null si le dossier d'origine a été supprimé. */
  folder: string | null;
  entries: ExamEntry[];
  average: number | null;
  graded: number;
  /** Prochaine échéance non notée, aujourd'hui compris. */
  next: ExamEntry | null;
}

/** Regroupe par dossier de premier niveau ; groupes triés par prochaine échéance puis par nom. */
export function groupByFolder(entries: ExamEntry[], decks: Deck[], now = Date.now()): FolderGroup[] {
  const nameOf = new Map(decks.map((d) => [d.id, d.name]));
  const groups = new Map<string | null, ExamEntry[]>();
  for (const e of entries) {
    const name = nameOf.get(e.deckId);
    const key = name === undefined ? null : topFolder(name);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const out: FolderGroup[] = [...groups].map(([folder, list]) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const upcoming = sorted.filter((e) => entryStatus(e, now) === "upcoming");
    return { folder, entries: sorted, average: weightedAverage(sorted), graded: sorted.filter((e) => e.score !== undefined).length, next: upcoming[0] ?? null };
  });
  return out.sort((a, b) => {
    if ((a.folder === null) !== (b.folder === null)) return a.folder === null ? 1 : -1; // dossier supprimé : toujours en dernier
    if (!!a.next !== !!b.next) return a.next ? -1 : 1;
    if (a.next && b.next && a.next.date !== b.next.date) return a.next.date.localeCompare(b.next.date);
    return (a.folder ?? "").localeCompare(b.folder ?? "", "fr", { numeric: true });
  });
}

// ---------- stockage ----------

export async function loadExams(): Promise<ExamEntry[]> {
  const rows = await db.settings.where("key").startsWith(EXAM_KEY_PREFIX).toArray();
  return rows.flatMap((r) => reviveEntry(r.key.slice(EXAM_KEY_PREFIX.length), r.value) ?? []);
}

export const saveExam = (e: ExamEntry) => db.settings.put({ key: EXAM_KEY_PREFIX + e.id, value: e });
export const deleteExam = (id: string) => db.settings.delete(EXAM_KEY_PREFIX + id);
