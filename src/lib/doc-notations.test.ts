// Garde-fou : toutes les notations recommandées dans docs/PROMPT_FICHES_REVISION.md doivent rester converties sans erreur.
import { expect, it } from "vitest";
import { formulaProblems } from "./formulas";
import { mathematicaToLatex } from "./mathematica";

const LIST = [
  "x^2", "x^(n-1)", "a/b", "(a + b)/(c + d)", "2 x", "a b", "2*x", "Sqrt[x]", "x^(1/n)", "Exp[x]", "E^x", "Log[x]", "Log[b, x]", "Log10[x]",
  "Sin[x]", "Cos[x]", "Tan[x]", "ArcSin[x]", "ArcCos[x]", "ArcTan[x]", "Sinh[x]", "Cosh[x]", "Tanh[x]", "Sin[x]^2",
  "Abs[x]", "Floor[x]", "Ceiling[x]", "Integrate[f[x], x]", "Integrate[f[x], {x, a, b}]", "f'[x]", "f''[x]", "D[f[x], x]",
  "Sum[k, {k, 1, n}]", "Product[k, {k, 1, n}]", "Limit[f[x], x -> a]", "Limit[1/n, n -> Infinity]", "Binomial[n, k]", "n!",
  "{{1, 2}, {3, 4}}", "Det[{{a, b}, {c, d}}]", "a == b", "a != b", "a < b", "a > b", "a <= b", "a >= b", "p -> q",
  "Pi", "E", "I", "Infinity", "\\[Alpha]", "\\[Beta]", "\\[Gamma]", "\\[Delta]", "\\[Epsilon]", "\\[Theta]", "\\[Lambda]", "\\[Mu]", "\\[Pi]", "\\[Rho]", "\\[Sigma]", "\\[Phi]", "\\[Omega]",
  "\\[CapitalDelta]", "\\[CapitalSigma]", "\\[CapitalOmega]", "\\[CapitalGamma]", "\\[CapitalPhi]", "Subscript[x, n]", "Subscript[E, c]", "f[x]", "g[x, y]", "x² + y³ × 2 ≤ π", "x → ∞",
];
const LATEX = [
  "x \\in \\mathbb{R}", "\\vec{u}", "\\overline{z}", "A \\cup B", "\\left[a, b\\right]", "\\pm", "\\mathrm{H_2O}", "\\mathrm{CO_2}", "\\mathrm{Na^{+}}",
  "\\mathrm{2H_2 + O_2 \\rightarrow 2H_2O}", "\\frac{a}{b}", "\\int_a^b f(x)\\,dx", "\\sum_{k=1}^{n} k", "\\lim_{x \\to 0}",
];

it("chaque notation du tableau Mathematica est convertie sans erreur ni avertissement", () => {
  const bad: string[] = [];
  for (const f of LIST) {
    try { mathematicaToLatex(f); } catch (e) { bad.push(`${f} -> ${(e as Error).message}`); }
    if (formulaProblems(`$${f}$`, true).length) bad.push(`${f} -> avertissement`);
  }
  expect(bad).toEqual([]);
});

it("les notations LaTeX recommandées s'affichent sans avertissement", () => {
  const bad = LATEX.filter((f) => formulaProblems(`$${f}$`, true).length > 0);
  expect(bad).toEqual([]);
});

it("quelques conversions clés", () => {
  expect(mathematicaToLatex("\\[Pi] + \\[Mu]")).toBe("\\pi + \\mu");
  expect(mathematicaToLatex("\\[CapitalSigma] + \\[CapitalOmega]")).toBe("\\Sigma + \\Omega");
  expect(mathematicaToLatex("Subscript[x, n]")).toBe("x_{n}");
  expect(mathematicaToLatex("x² + y³ × 2 ≤ π")).toBe("x^{2} + y^{3} \\cdot 2 \\le \\pi");
});
