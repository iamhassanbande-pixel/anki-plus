// Découpage du texte d'une carte : trous {{cN::…}} et formules $…$ / $$…$$. Pur, sans React.

export type ClozePart = { kind: "text"; value: string } | { kind: "cloze"; value: string; num: number };

/** Découpe le texte en morceaux normaux et trous {{cN::…}} (accolades imbriquées gérées). */
export function splitClozes(text: string): ClozePart[] {
  const parts: ClozePart[] = [];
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

export type MathSeg = { kind: "text" | "inline" | "display"; value: string };

export function splitMath(text: string): MathSeg[] {
  const segs: MathSeg[] = [];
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
