import katex from "katex";
import { mathematicaToLatex } from "./mathematica";
import { splitMath } from "./mathtext";

export interface FormulaProblem {
  /** La formule fautive, telle que saisie. */
  src: string;
  message: string;
}

function katexError(latex: string): string | null {
  try {
    katex.renderToString(latex, { throwOnError: true, output: "html" });
    return null;
  } catch (e) {
    return (e instanceof Error ? e.message : String(e)).replace(/^KaTeX parse error:\s*/, "");
  }
}

/**
 * Formules du texte qui ne s'afficheront pas correctement.
 * En mode Mathematica, une formule non convertible est retentée en LaTeX (notations mélangées) :
 * on ne signale que celles qui échouent dans les deux syntaxes.
 */
export function formulaProblems(text: string, mathematica: boolean): FormulaProblem[] {
  const out: FormulaProblem[] = [];
  for (const seg of splitMath(text)) {
    if (seg.kind === "text" || !seg.value.trim()) continue;
    const src = seg.value.trim();
    if (!mathematica) {
      const err = katexError(src);
      if (err) out.push({ src, message: err });
      continue;
    }
    let latex: string | null = null;
    let mathError = "";
    try {
      latex = mathematicaToLatex(src);
    } catch (e) {
      mathError = e instanceof Error ? e.message : String(e);
    }
    if (latex !== null) {
      const err = katexError(latex);
      if (err) out.push({ src, message: `LaTeX généré invalide : ${err}` });
    } else if (katexError(src) || !/\\|_|\^\{/.test(src)) {
      // Repli LaTeX légitime seulement si la formule en a l'allure (commande, indice, exposant à accolades) ;
      // sinon « Sqrt[x » s'afficherait en texte brut sans prévenir. (Les accolades seules ne comptent pas :
      // ce sont aussi les listes Mathematica.)
      out.push({ src, message: `Mathematica non reconnu (${mathError})` });
    }
  }
  return out;
}
