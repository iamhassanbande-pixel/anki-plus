// Saisie en masse : une carte par ligne.
//
//   ## École::Maths::Chapitre 1            ← les cartes suivantes vont dans ce dossier
//   Dérivée de $x^n$ ? :: $n x^(n-1)$      ← question :: réponse   (ou une tabulation)
//   Somme des angles : {{c1::180°}}          ← trou : pas de réponse nécessaire
//   Une question :: ligne 1<br>ligne 2       ← <br> = retour à la ligne
//   // commentaire ignoré

import { clozeNumbers, type NoteType } from "./db";

export interface BulkRow {
  /** Numéro de ligne (à partir de 1) dans le texte collé. */
  line: number;
  front: string;
  back: string;
  /** Dossier fixé par un en-tête « ## … » ; sinon le dossier par défaut. */
  deck?: string;
}

export interface BulkParse {
  rows: BulkRow[];
  /** Lignes sans question (rien avant « :: »). */
  invalid: number[];
}

const unbr = (s: string) => s.replace(/<br\s*\/?>/gi, "\n").trim();

export function parseBulk(text: string): BulkParse {
  const rows: BulkRow[] = [];
  const invalid: number[] = [];
  let deck: string | undefined;

  text.replace(/\r/g, "").split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("//")) return;
    const header = line.match(/^##\s+(.+)$/);
    if (header) {
      deck = header[1].replace(/\s*[>›/]\s*/g, "::").trim();
      return;
    }
    // Séparateur : tabulation, ou « :: » entouré d'espaces (celui d'un trou {{c1::…}} n'en a pas).
    const tab = line.indexOf("\t");
    const m = tab >= 0 ? null : line.match(/(?:^|\s)::(?:\s|$)/);
    const sep = tab >= 0 ? tab : (m?.index ?? -1);
    const sepLen = tab >= 0 ? 1 : (m?.[0].length ?? 0);
    const front = unbr(sep >= 0 ? line.slice(0, sep) : line);
    const back = sep >= 0 ? unbr(line.slice(sep + sepLen)) : "";
    if (!front) invalid.push(i + 1);
    else rows.push({ line: i + 1, front, back, deck });
  });
  return { rows, invalid };
}

/** Problème bloquant ou à signaler pour une ligne, selon le type de carte choisi. */
export function rowIssue(row: Pick<BulkRow, "front" | "back">, type: NoteType): string | null {
  if (clozeNumbers(row.front).length) return null;
  if (!row.back) return type === "basic" ? "pas de réponse" : "réponse requise pour ce type";
  return null;
}
