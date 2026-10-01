"use client";

import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addCard, db, parseTags } from "@/lib/db";
import { MathText } from "@/components/MathText";

// Insère du texte dans la zone active ; « | » marque la position finale du curseur.
const SYMBOLS: { label: string; insert: string }[] = [
  { label: "$ $", insert: "$|$" },
  { label: "x²", insert: "^2" },
  { label: "xₙ", insert: "_n" },
  { label: "√", insert: "Sqrt[|]" },
  { label: "a/b", insert: "(|)/()" },
  { label: "∫", insert: "Integrate[|, x]" },
  { label: "Σ", insert: "Sum[|, {k, 1, n}]" },
  { label: "lim", insert: "Limit[|, x -> 0]" },
  { label: "∂", insert: "D[|, x]" },
  { label: "π", insert: "Pi" },
  { label: "∞", insert: "Infinity" },
  { label: "α", insert: "\\[Alpha]" },
  { label: "θ", insert: "\\[Theta]" },
  { label: "Trou", insert: "{{c1::|}}" },
];

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

export default function AddCard() {
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [deckId, setDeckId] = useState<number | null>(() => Number(readStored("lastDeck")) || null);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [tags, setTags] = useState("");
  const [mathematica, setMathematica] = useState(() => readStored("mathematica") !== "0");
  const [active, setActive] = useState<"front" | "back">("front");
  const [saved, setSaved] = useState(0);
  const frontRef = useRef<HTMLTextAreaElement>(null);
  const backRef = useRef<HTMLTextAreaElement>(null);

  const current = decks && decks.some((d) => d.id === deckId) ? deckId : decks?.[0]?.id ?? null;

  function insert(snippet: string) {
    const el = active === "front" ? frontRef.current : backRef.current;
    const set = active === "front" ? setFront : setBack;
    if (!el) return;
    const [s, e] = [el.selectionStart, el.selectionEnd];
    const selected = el.value.slice(s, e);
    const caret = snippet.indexOf("|");
    const text = snippet.replace("|", selected);
    set(el.value.slice(0, s) + text + el.value.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      const pos = s + (caret < 0 ? text.length : caret + selected.length);
      el.setSelectionRange(pos, pos);
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (current == null || !front.trim()) return;
    await addCard({ deckId: current, front: front.trim(), back: back.trim(), tags: parseTags(tags), mathematica });
    try { localStorage.setItem("lastDeck", String(current)); } catch {}
    setFront("");
    setBack("");
    setSaved((n) => n + 1);
    frontRef.current?.focus();
  }

  if (!decks) return null;
  if (decks.length === 0) return <p className="pt-10 text-center text-muted">Crée d’abord un paquet depuis l’accueil.</p>;

  const isCloze = /\{\{c\d+::/.test(front);

  return (
    <form onSubmit={save} className="space-y-4">
      <h1 className="pt-2 text-2xl font-bold">Nouvelle carte</h1>

      <select value={current ?? ""} onChange={(e) => setDeckId(Number(e.target.value))} className="field">
        {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={mathematica}
          onChange={(e) => {
            setMathematica(e.target.checked);
            try { localStorage.setItem("mathematica", e.target.checked ? "1" : "0"); } catch {}
          }}
          className="size-4"
        />
        Formules en syntaxe Mathematica (sinon LaTeX)
      </label>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {SYMBOLS.map((s) => (
          <button key={s.label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(s.insert)} className="shrink-0 rounded-lg border border-border bg-card px-3 py-2 text-base">
            {s.label}
          </button>
        ))}
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">{isCloze ? "Texte à trous" : "Question"}</p>
        <textarea ref={frontRef} value={front} onFocus={() => setActive("front")} onChange={(e) => setFront(e.target.value)} rows={4} className="field font-mono text-sm" placeholder="Dérivée de $x^n$ ?   ou   {{c1::$n x^(n-1)$}}" />
        {front && <div className="mt-2 rounded-xl border border-dashed border-border p-3"><MathText text={front} mathematica={mathematica} reveal /></div>}
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">{isCloze ? "Infos complémentaires (facultatif)" : "Réponse"}</p>
        <textarea ref={backRef} value={back} onFocus={() => setActive("back")} onChange={(e) => setBack(e.target.value)} rows={3} className="field font-mono text-sm" placeholder="$n x^(n-1)$" />
        {back && <div className="mt-2 rounded-xl border border-dashed border-border p-3"><MathText text={back} mathematica={mathematica} /></div>}
      </div>

      <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags : analyse examen" className="field" />

      <button className="btn w-full bg-sky-600 disabled:opacity-40" disabled={!front.trim()}>Ajouter la carte</button>
      {saved > 0 && <p className="text-center text-sm text-green-600">✓ {saved} carte{saved > 1 ? "s" : ""} ajoutée{saved > 1 ? "s" : ""}</p>}
    </form>
  );
}
