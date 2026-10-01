"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { Fragment, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { mathematicaToLatex } from "@/lib/mathematica";
import { db } from "@/lib/db";

type Part = { kind: "text"; value: string } | { kind: "cloze"; value: string; num: number };

/** Découpe le texte en morceaux normaux et trous {{cN::…}} (accolades imbriquées gérées). */
export function splitClozes(text: string): Part[] {
  const parts: Part[] = [];
  const re = /\{\{c(\d+)::/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    let depth = 0;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") {
        if (depth > 0) depth--;
        else if (text[i + 1] === "}") { end = i; break; }
      }
    }
    if (end < 0) break;
    if (m.index > last) parts.push({ kind: "text", value: text.slice(last, m.index) });
    parts.push({ kind: "cloze", value: text.slice(start, end), num: Number(m[1]) });
    last = end + 2;
    re.lastIndex = last;
  }
  if (last < text.length) parts.push({ kind: "text", value: text.slice(last) });
  return parts;
}

type Seg = { kind: "text" | "inline" | "display"; value: string };

function splitMath(text: string): Seg[] {
  const segs: Seg[] = [];
  let i = 0;
  let buf = "";
  const flush = () => { if (buf) { segs.push({ kind: "text", value: buf }); buf = ""; } };
  while (i < text.length) {
    if (text.startsWith("$$", i)) {
      const j = text.indexOf("$$", i + 2);
      if (j > 0) { flush(); segs.push({ kind: "display", value: text.slice(i + 2, j) }); i = j + 2; continue; }
    } else if (text[i] === "$") {
      const j = text.indexOf("$", i + 1);
      if (j > 0) { flush(); segs.push({ kind: "inline", value: text.slice(i + 1, j) }); i = j + 1; continue; }
    }
    buf += text[i++];
  }
  flush();
  return segs;
}

function Formula({ src, display, mathematica }: { src: string; display: boolean; mathematica: boolean }) {
  let latex = src;
  if (mathematica) {
    try { latex = mathematicaToLatex(src); } catch { latex = src; }
  }
  const html = katex.renderToString(latex, { displayMode: display, throwOnError: false, output: "html" });
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function LocalImage({ id }: { id: number }) {
  const img = useLiveQuery(() => db.images.get(id), [id]);
  if (!img) return <span className="text-muted">[image]</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={img.data} alt="" className="my-2 block max-h-80 max-w-full rounded-lg" />;
}

function renderText(text: string): ReactNode {
  return text.split(/\[\[img:(\d+)\]\]/).map((s, i) => (i % 2 ? <LocalImage key={i} id={Number(s)} /> : <Fragment key={i}>{s}</Fragment>));
}

function renderMath(text: string, mathematica: boolean): ReactNode {
  return splitMath(text).map((s, i) =>
    s.kind === "text" ? <Fragment key={i}>{renderText(s.value)}</Fragment> : <Formula key={i} src={s.value} display={s.kind === "display"} mathematica={mathematica} />,
  );
}

const CLOZE_STYLE = "rounded bg-sky-500/20 px-1 font-medium text-sky-700 dark:text-sky-300";

export function MathText({
  text,
  mathematica,
  reveal = true,
  active,
  className = "",
}: {
  text: string;
  mathematica: boolean;
  /** Pour les trous : afficher les réponses (true) ou […] (false). */
  reveal?: boolean;
  /** Numéro du trou interrogé ; les autres trous sont affichés en clair. Tous interrogés si absent. */
  active?: number;
  className?: string;
}) {
  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {splitClozes(text).map((p, i) => {
        if (p.kind === "text") return <Fragment key={i}>{renderMath(p.value, mathematica)}</Fragment>;
        if (active !== undefined && p.num !== active) return <Fragment key={i}>{renderMath(p.value, mathematica)}</Fragment>;
        return (
          <span key={i} className={CLOZE_STYLE}>
            {reveal ? renderMath(p.value, mathematica) : "[…]"}
          </span>
        );
      })}
    </div>
  );
}
