"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, parseTags, type NoteType } from "@/lib/db";
import { parseBulk } from "@/lib/bulk";
import { ImportReview, type ReviewItem } from "@/components/ImportReview";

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

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

export default function Bulk() {
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [text, setText] = useState("");
  const [defaultDeck, setDefaultDeck] = useState(() => readStored("lastBulkDeck") ?? "");
  const [type, setType] = useState<Exclude<NoteType, "cloze">>("basic");
  const [tags, setTags] = useState("");
  const [message, setMessage] = useState("");

  const { items, invalid } = useMemo(() => {
    const { rows, invalid } = parseBulk(text);
    const items: ReviewItem[] = rows.map((r) => ({
      key: String(r.line),
      label: `ligne ${r.line}`,
      front: r.front,
      back: r.back,
      path: r.deck ?? defaultDeck.trim(),
    }));
    return { items, invalid };
  }, [text, defaultDeck]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Saisie en masse</h1>
        <Link href="/import" className="text-sm text-sky-600">Depuis Excel →</Link>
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
      </div>

      <ImportReview
        items={items}
        type={type}
        extraTags={parseTags(tags)}
        notice={invalid.length > 0 ? <p className="text-sm text-orange-600">{invalid.length} ligne{invalid.length > 1 ? "s" : ""} sans question ignorée{invalid.length > 1 ? "s" : ""} (n° {invalid.slice(0, 5).join(", ")}).</p> : undefined}
        onImported={(m) => {
          try { localStorage.setItem("lastBulkDeck", defaultDeck); } catch {}
          setText("");
          setMessage(m);
        }}
      />
    </div>
  );
}
