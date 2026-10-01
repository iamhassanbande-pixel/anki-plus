import { db, parseTags, createNote } from "./db";

// ---------- sauvegarde JSON ----------

const BACKUP_VERSION = 2;

export async function exportBackup(): Promise<string> {
  const [decks, notes, cards, reviews, images] = await Promise.all([
    db.decks.toArray(),
    db.notes.toArray(),
    db.cards.toArray(),
    db.reviews.toArray(),
    db.images.toArray(),
  ]);
  return JSON.stringify({ app: "anki-plus", version: BACKUP_VERSION, exportedAt: new Date().toISOString(), decks, notes, cards, reviews, images });
}

const toDate = (v: unknown) => new Date(v as string);

/** Remplace TOUTES les données par celles de la sauvegarde. */
export async function importBackup(json: string): Promise<{ notes: number; cards: number }> {
  const b = JSON.parse(json);
  if (b?.app !== "anki-plus" || b.version !== BACKUP_VERSION) throw new Error("Ce fichier n’est pas une sauvegarde Anki+ valide.");
  const decks = b.decks.map((d: Record<string, unknown>) => ({ ...d, createdAt: toDate(d.createdAt) }));
  const notes = b.notes.map((n: Record<string, unknown>) => ({ ...n, createdAt: toDate(n.createdAt) }));
  const cards = b.cards.map((c: { fsrs: Record<string, unknown> } & Record<string, unknown>) => ({
    ...c,
    createdAt: toDate(c.createdAt),
    due: toDate(c.due),
    fsrs: { ...c.fsrs, due: toDate(c.fsrs.due), last_review: c.fsrs.last_review ? toDate(c.fsrs.last_review) : undefined },
  }));
  const reviews = b.reviews.map((r: Record<string, unknown>) => ({ ...r, reviewedAt: toDate(r.reviewedAt) }));
  await db.transaction("rw", [db.decks, db.notes, db.cards, db.reviews, db.images], async () => {
    await Promise.all([db.decks.clear(), db.notes.clear(), db.cards.clear(), db.reviews.clear(), db.images.clear()]);
    await db.decks.bulkAdd(decks);
    await db.notes.bulkAdd(notes);
    await db.cards.bulkAdd(cards);
    await db.reviews.bulkAdd(reviews);
    await db.images.bulkAdd(b.images);
  });
  return { notes: notes.length, cards: cards.length };
}

// ---------- import texte Anki ----------

export interface AnkiRow {
  front: string;
  back: string;
  tags: string[];
  deck?: string;
}

const SEPARATORS: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", space: " " };

/** Découpe un texte délimité en enregistrements, champs entre guillemets et retours à la ligne inclus. */
function splitRecords(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };

/** HTML d'Anki → texte brut, formules \( \) → $ $. */
export function ankiToText(s: string, html: boolean): string {
  let t = s;
  if (html) {
    t = t
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(div|p|li)>/gi, "\n")
      .replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, "[image manquante : $1]")
      .replace(/<[^>]+>/g, "")
      .replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m);
  }
  return t
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => `$$${m.trim()}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => `$${m.trim()}$`)
    .trim();
}

export function parseAnkiText(text: string): AnkiRow[] {
  const src = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const headers: Record<string, string> = {};
  const body: string[] = [];
  let inHeader = true;
  for (const line of src.split("\n")) {
    const m = inHeader && line.match(/^#([^:]+):(.*)$/);
    if (m) headers[m[1].trim().toLowerCase()] = m[2].trim();
    else if (inHeader && line.startsWith("#")) continue;
    else { inHeader = false; body.push(line); }
  }
  const data = body.join("\n");
  const firstLine = body.find((l) => l.trim()) ?? "";
  const sep = SEPARATORS[headers.separator] ?? (headers.separator?.length === 1 ? headers.separator : firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",");
  const html = headers.html === "true";

  const col = (k: string) => (headers[k] ? Number(headers[k]) - 1 : -1);
  const tagsCol = col("tags column");
  const deckCol = col("deck column");
  const special = new Set([tagsCol, deckCol, col("guid column"), col("notetype column")].filter((i) => i >= 0));

  const rows: AnkiRow[] = [];
  for (const r of splitRecords(data, sep)) {
    const fields = r.map((_, i) => i).filter((i) => !special.has(i));
    const front = ankiToText(r[fields[0]] ?? "", html);
    if (!front) continue;
    rows.push({
      front,
      back: ankiToText(r[fields[1]] ?? "", html),
      tags: tagsCol >= 0 ? parseTags(r[tagsCol] ?? "") : [],
      deck: deckCol >= 0 ? (r[deckCol] ?? "").trim() || undefined : undefined,
    });
  }
  return rows;
}

async function deckIdByName(name: string): Promise<number> {
  const existing = await db.decks.where("name").equals(name).first();
  return existing ? existing.id : ((await db.decks.add({ name, createdAt: new Date() } as never)) as number);
}

/** Crée les notes. Le paquet de la ligne (colonne deck) l'emporte sur `defaultDeckId`. */
export async function importRows(rows: AnkiRow[], defaultDeckId: number, mathematica: boolean): Promise<number> {
  for (const r of rows) {
    const deckId = r.deck ? await deckIdByName(r.deck.replace(/\s*\/\s*/g, "::")) : defaultDeckId;
    await createNote({ deckId, type: "basic", front: r.front, back: r.back, tags: r.tags, mathematica });
  }
  return rows.length;
}
