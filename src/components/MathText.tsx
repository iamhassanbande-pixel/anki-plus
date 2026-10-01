"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { Fragment, type ReactNode } from "react";
import { mathematicaToLatex } from "@/lib/mathematica";

type Part = { kind: "text" | "cloze"; value: string };

/** Découpe le texte en morceaux normaux et trous {{c1::…}} (accolades imbriquées gérées). */
function splitClozes(text: string): Part[] {
  const parts: Part[] = [];
  const re = /\{\{c\d+::/g;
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
    parts.push({ kind: "cloze", value: text.slice(start, end) });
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

function renderMath(text: string, mathematica: boolean): ReactNode {
  return splitMath(text).map((s, i) =>
    s.kind === "text" ? <Fragment key={i}>{s.value}</Fragment> : <Formula key={i} src={s.value} display={s.kind === "display"} mathematica={mathematica} />,
  );
}

/** Le texte contient-il des trous à compléter ? */
export const hasCloze = (text: string) => /\{\{c\d+::/.test(text);

export function MathText({
  text,
  mathematica,
  reveal = true,
  className = "",
}: {
  text: string;
  mathematica: boolean;
  /** Pour les trous : afficher les réponses (true) ou […] (false). */
  reveal?: boolean;
  className?: string;
}) {
  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {splitClozes(text).map((p, i) =>
        p.kind === "text" ? (
          <Fragment key={i}>{renderMath(p.value, mathematica)}</Fragment>
        ) : reveal ? (
          <span key={i} className="rounded bg-sky-500/20 px-1 font-medium text-sky-700 dark:text-sky-300">{renderMath(p.value, mathematica)}</span>
        ) : (
          <span key={i} className="rounded bg-sky-500/20 px-1 font-medium text-sky-700 dark:text-sky-300">[…]</span>
        ),
      )}
    </div>
  );
}
