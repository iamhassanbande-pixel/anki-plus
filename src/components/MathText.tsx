"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { Fragment, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { mathematicaToLatex } from "@/lib/mathematica";
import { splitClozes, splitMath } from "@/lib/mathtext";
import { db } from "@/lib/db";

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
