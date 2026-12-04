"use client";

import { Icon } from "@/components/Icon";
import { useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { formulaProblems } from "@/lib/formulas";
import { clozeNumbers, createNote, db, findDuplicate, parseTags, updateNote, type Note, type NoteType } from "@/lib/db";
import { storeImage } from "@/lib/images";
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

const TYPES: { type: Exclude<NoteType, "cloze">; label: string }[] = [
  { type: "basic", label: "Basique" },
  { type: "reversed", label: "Recto-verso" },
  { type: "typed", label: "Saisie" },
];

function readStored(key: string): string | null {
  try { return typeof window === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch {}
}

/** Formulaire de création (sans `note`) ou de modification (avec `note`). `initial` pré-remplit une création (ex. couper une carte en deux). */
export function NoteForm({ note, initial, onSaved }: { note?: Note; initial?: Pick<Note, "deckId" | "type" | "front" | "back" | "tags" | "mathematica">; onSaved?: () => void }) {
  const base = note ?? initial;
  const decks = useLiveQuery(() => db.decks.orderBy("name").toArray(), []);
  const [deckId, setDeckId] = useState<string | null>(() => base?.deckId ?? (readStored("lastDeck") || null));
  const [front, setFront] = useState(base?.front ?? "");
  const [back, setBack] = useState(base?.back ?? "");
  const [tags, setTags] = useState(base?.tags.join(" ") ?? "");
  const [type, setType] = useState<Exclude<NoteType, "cloze">>(base && base.type !== "cloze" ? base.type : (readStored("lastType") as "basic") || "basic");
  const [mathematica, setMathematica] = useState(() => base?.mathematica ?? readStored("mathematica") !== "0");
  const [active, setActive] = useState<"front" | "back">("front");
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState("");
  const frontRef = useRef<HTMLTextAreaElement>(null);
  const backRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const current = decks && decks.some((d) => d.id === deckId) ? deckId : decks?.[0]?.id ?? null;
  const isCloze = clozeNumbers(front).length > 0;
  const problems = useMemo(() => [...formulaProblems(front, mathematica), ...formulaProblems(back, mathematica)], [front, back, mathematica]);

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

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      insert(await storeImage(file));
    } catch {
      setError("Impossible de lire cette image.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (current == null || !front.trim()) return;
    const dup = await findDuplicate(front, note?.id);
    if (dup && !confirm("Une carte avec ce recto existe déjà. L’ajouter quand même ?")) return;
    const input = { deckId: current, type, front: front.trim(), back: back.trim(), tags: parseTags(tags), mathematica };
    store("lastDeck", String(current));
    store("lastType", type);
    if (note) {
      await updateNote(note.id, input);
      onSaved?.();
      return;
    }
    await createNote(input);
    setFront("");
    setBack("");
    setSaved((n) => n + 1);
    frontRef.current?.focus();
  }

  if (!decks) return null;
  if (decks.length === 0) return <p className="pt-10 text-center text-muted">Crée d’abord un paquet depuis l’accueil.</p>;

  const effective = isCloze ? "cloze" : type;
  const frontLabel = effective === "cloze" ? "Texte à trous" : effective === "reversed" ? "Recto" : "Question";
  const backLabel = effective === "cloze" ? "Infos complémentaires (facultatif)" : effective === "reversed" ? "Verso" : effective === "typed" ? "Réponse attendue (texte simple)" : "Réponse";

  return (
    <form onSubmit={save} className="space-y-4">
      <select value={current ?? ""} onChange={(e) => setDeckId(e.target.value)} className="field">
        {decks.map((d) => <option key={d.id} value={d.id}>{d.name.replaceAll("::", " › ")}</option>)}
      </select>

      <div className="flex gap-2">
        {TYPES.map((t) => (
          <button
            key={t.type}
            type="button"
            onClick={() => setType(t.type)}
            className={`min-h-11 flex-1 rounded-lg border px-2 text-sm ${effective === t.type ? "border-accent bg-accent text-on-solid" : "border-border bg-card"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {isCloze && <p className="text-sm text-accent">Trous détectés : {clozeNumbers(front).length} carte(s) seront générées (c{clozeNumbers(front).join(", c")}).</p>}

      <label className="flex min-h-11 items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          checked={mathematica}
          onChange={(e) => { setMathematica(e.target.checked); store("mathematica", e.target.checked ? "1" : "0"); }}
          className="size-5"
        />
        Formules en syntaxe Mathematica (sinon LaTeX)
      </label>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => fileRef.current?.click()} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card px-3.5 text-base" aria-label="Ajouter une photo">
          <Icon name="camera" size={20} />
        </button>
        {SYMBOLS.map((s) => (
          <button key={s.label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(s.insert)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card px-3.5 text-base">
            {s.label}
          </button>
        ))}
      </div>
      <input ref={fileRef} type="file" accept="image/*" onChange={onPhoto} className="hidden" />

      <div>
        <p className="mb-1 text-sm font-medium">{frontLabel}</p>
        <textarea ref={frontRef} value={front} onFocus={() => setActive("front")} onChange={(e) => setFront(e.target.value)} rows={4} className="field font-mono text-sm" placeholder="Dérivée de $x^n$ ?   ou   {{c1::$n x^(n-1)$}}" />
        {front && <div className="mt-2 rounded-xl border border-dashed border-border p-3"><MathText text={front} mathematica={mathematica} reveal /></div>}
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">{backLabel}</p>
        <textarea ref={backRef} value={back} onFocus={() => setActive("back")} onChange={(e) => setBack(e.target.value)} rows={3} className="field font-mono text-sm" placeholder="$n x^(n-1)$" />
        {back && <div className="mt-2 rounded-xl border border-dashed border-border p-3"><MathText text={back} mathematica={mathematica} /></div>}
      </div>

      <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags : analyse examen" className="field" />

      {problems.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-warn bg-warn/10 p-3 text-sm text-warn">
          {problems.map((p, i) => <li key={i}><Icon name="alert" size={14} className="mr-1 inline align-text-bottom" /><code>{p.src}</code> : {p.message}</li>)}
        </ul>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}
      <button className="btn w-full bg-accent disabled:opacity-40" disabled={!front.trim()}>{note ? "Enregistrer" : "Ajouter la carte"}</button>
      {saved > 0 && <p className="text-center text-sm text-ok">✓ {saved} note{saved > 1 ? "s" : ""} ajoutée{saved > 1 ? "s" : ""}</p>}
    </form>
  );
}
