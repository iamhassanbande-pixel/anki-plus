// Import de cartes depuis un tableau (Excel .xlsx ou CSV) : un type de carte par fichier.
//
//   colonne 1 = recto / question / phrase      colonne 2 = verso / réponse / mot à compléter
//   colonne 3 (facultative) = tags             une ligne d'en-tête est reconnue automatiquement

import { clozeNumbers, parseTags, type NoteType } from "./db";
import { splitRecords } from "./transfer";

export interface Sheet {
  name: string;
  rows: string[][];
}

export interface SheetItem {
  /** Numéro de ligne dans le tableau (en-tête compris), pour s'y retrouver. */
  line: number;
  front: string;
  back: string;
  tags: string[];
  /** Ligne inutilisable (bloquante) : la raison. */
  error?: string;
}

// ---------- lecture ----------

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\r\n?/g, "\n").trim();
}

/** Texte délimité (CSV d'Excel FR « ; », CSV « , », TSV) → lignes. */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const first = src.split("\n", 1)[0];
  const count = (c: string) => first.split(c).length - 1;
  const sep = count("\t") > 0 ? "\t" : count(";") >= count(",") && count(";") > 0 ? ";" : ",";
  return splitRecords(src.replace(/\r\n?/g, "\n"), sep).map((r) => r.map(cellText));
}

/** Lit un fichier .xlsx, .csv, .tsv ou .txt. Un .xlsx peut contenir plusieurs feuilles. */
export async function readSpreadsheet(file: File): Promise<Sheet[]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return [{ name: file.name, rows: parseDelimited(await file.text()) }];
  if (/\.xls$/i.test(file.name)) throw new Error("Ancien format .xls non pris en charge : enregistre le fichier en .xlsx (ou en CSV) depuis Excel.");
  const { default: readXlsx } = await import("read-excel-file/universal");
  const sheets = await readXlsx(await file.arrayBuffer());
  return sheets.map((s) => ({ name: s.sheet, rows: s.data.map((row) => row.map(cellText)) }));
}

// ---------- conversion en cartes ----------

const HEADER_WORDS = new Set([
  "recto", "verso", "question", "questions", "réponse", "reponse", "réponses", "front", "back", "answer", "tags", "tag", "phrase", "texte",
  "trou", "mot", "mots", "mot manquant", "mot à compléter", "énoncé", "enonce", "définition", "definition", "terme", "réponse à taper",
]);

/** La première ligne ressemble-t-elle à un en-tête (Recto, Verso, Question, Réponse…) ? Une précision entre parenthèses est ignorée. */
export function detectHeader(row: string[] | undefined): boolean {
  if (!row) return false;
  const cells = row.slice(0, 3).map((c) => c.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, "")).filter(Boolean);
  return cells.length > 0 && cells.every((c) => HEADER_WORDS.has(c) || /^colonne\s*\d$/.test(c));
}

/** Marqueurs de trou « nets » : ___  […]  (...)  {{}}. Les « ... » seuls ne sont retenus qu'à défaut. */
const BLANK_STRONG = /\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|_{2,}|\{\{\s*\}\}/g;
const BLANK_WEAK = /\.{3,}|…/g;

/**
 * Construit le texte à trous : la phrase (avec un trou ___ / […] ) + le mot à compléter → {{c1::mot}}.
 * Plusieurs mots séparés par « ; » remplissent les trous dans l'ordre (c1, c2…).
 * Sans marqueur, le mot est cherché dans la phrase et masqué. Une phrase déjà au format {{c1::…}} est gardée.
 */
export function buildCloze(sentence: string, answer: string): { text: string } | { error: string } {
  const s = sentence.trim();
  if (clozeNumbers(s).length) return { text: s };
  const answers = answer.split(/\s*;\s*/).map((a) => a.trim()).filter(Boolean);
  if (!answers.length) return { error: "mot à compléter manquant (colonne 2)" };

  const re = new RegExp(s.search(new RegExp(BLANK_STRONG.source)) >= 0 ? BLANK_STRONG.source : BLANK_WEAK.source, "g");
  const blanks = s.match(re)?.length ?? 0;

  if (blanks > 0) {
    if (answers.length !== blanks && answers.length !== 1) return { error: `${blanks} trous mais ${answers.length} mots dans la colonne 2` };
    let i = 0;
    return { text: s.replace(re, () => `{{c${answers.length === 1 ? 1 : ++i}::${answers[answers.length === 1 ? 0 : i - 1]}}}`) };
  }

  // Pas de marqueur : on masque le mot dans la phrase.
  const lower = s.toLowerCase();
  const spans = answers.map((a, k) => ({ k, start: lower.indexOf(a.toLowerCase()), len: a.length }));
  const missing = spans.findIndex((x) => x.start < 0);
  if (missing >= 0) return { error: `pas de trou (___ ou […]) et « ${answers[missing]} » est absent de la phrase` };
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  for (let i = 1; i < ordered.length; i++) if (ordered[i].start < ordered[i - 1].start + ordered[i - 1].len) return { error: "les mots à masquer se chevauchent" };
  let out = "";
  let pos = 0;
  for (const x of ordered) {
    out += s.slice(pos, x.start) + `{{c${x.k + 1}::${s.slice(x.start, x.start + x.len)}}}`;
    pos = x.start + x.len;
  }
  return { text: out + s.slice(pos) };
}

/** Lignes du tableau → cartes. `hasHeader` : la première ligne est un en-tête à ignorer. */
export function rowsToItems(rows: string[][], type: NoteType, hasHeader: boolean): SheetItem[] {
  const items: SheetItem[] = [];
  rows.forEach((row, i) => {
    if (hasHeader && i === 0) return;
    const [c1 = "", c2 = "", c3 = ""] = row.map((c) => c.trim());
    if (!c1 && !c2 && !c3) return;
    const tags = parseTags(c3);
    if (!c1) return void items.push({ line: i + 1, front: "", back: c2, tags, error: "colonne 1 vide" });
    if (type === "cloze") {
      const built = buildCloze(c1, c2);
      if ("error" in built) items.push({ line: i + 1, front: c1, back: c2, tags, error: built.error });
      else items.push({ line: i + 1, front: built.text, back: "", tags });
    } else {
      items.push({ line: i + 1, front: c1, back: c2, tags });
    }
  });
  return items;
}

// ---------- modèle téléchargeable ----------

export const TEMPLATES: Record<NoteType, { header: string[]; rows: string[][]; filename: string }> = {
  basic: {
    filename: "modele-question-reponse.xlsx",
    header: ["Recto", "Verso", "Tags (facultatif)"],
    rows: [["Dérivée de $x^n$ ?", "$n x^(n-1)$", "analyse"], ["Théorème de Pythagore ?", "$a^2 + b^2 == c^2$", "geometrie"]],
  },
  reversed: {
    filename: "modele-recto-verso.xlsx",
    header: ["Recto", "Verso", "Tags (facultatif)"],
    rows: [["Énergie cinétique", "$1/2 m v^2$", "meca"], ["Unité de la force", "Newton (N)", "meca"]],
  },
  cloze: {
    filename: "modele-texte-a-trous.xlsx",
    header: ["Phrase (avec ___)", "Mot à compléter", "Tags (facultatif)"],
    rows: [["La capitale de la France est ___.", "Paris", "geo"], ["___ est le père de ___.", "Zeus ; Athéna", "mythologie"]],
  },
  typed: {
    filename: "modele-saisie.xlsx",
    header: ["Question", "Réponse à taper", "Tags (facultatif)"],
    rows: [["Capitale de l'Italie ?", "Rome", "geo"], ["Symbole chimique de l'or ?", "Au", "chimie"]],
  },
};

export async function downloadTemplate(type: NoteType) {
  const t = TEMPLATES[type];
  const { default: writeXlsx } = await import("write-excel-file/browser");
  const bold = (value: string) => ({ value, fontWeight: "bold" as const });
  await writeXlsx([t.header.map(bold), ...t.rows]).toFile(t.filename);
}
