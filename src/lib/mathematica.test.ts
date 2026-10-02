import { describe, expect, it } from "vitest";
import { mathematicaToLatex as m } from "./mathematica";

describe("mathematicaToLatex", () => {
  it("fractions et puissances", () => {
    expect(m("x^2 + 1")).toBe("x^{2} + 1");
    expect(m("a/b")).toBe("\\frac{a}{b}");
    expect(m("(x+1)^2")).toBe("\\left(x + 1\\right)^{2}");
    expect(m("x^(n-1)")).toBe("x^{n - 1}");
  });
  it("racines, constantes, grec", () => {
    expect(m("Sqrt[b^2 - 4 a c]")).toBe("\\sqrt{b^{2} - 4 a c}");
    expect(m("2 Pi I")).toBe("2 \\pi i");
    expect(m("\\[Alpha] + \\[Beta]")).toBe("\\alpha + \\beta");
  });
  it("formule du second degré", () => {
    expect(m("(-b + Sqrt[b^2 - 4 a c])/(2 a)")).toBe("\\frac{-b + \\sqrt{b^{2} - 4 a c}}{2 a}");
  });
  it("analyse", () => {
    expect(m("Integrate[x^2, {x, 0, 1}]")).toBe("\\int_{0}^{1} x^{2} \\, dx");
    expect(m("Integrate[Sin[x], x]")).toBe("\\int \\sin\\left(x\\right) \\, dx");
    expect(m("D[x^n, x] == n x^(n-1)")).toBe("\\frac{\\partial}{\\partial x} x^{n} = n x^{n - 1}");
    expect(m("Sum[1/k^2, {k, 1, Infinity}] == Pi^2/6")).toBe("\\sum_{k=1}^{\\infty} \\frac{1}{k^{2}} = \\frac{\\pi^{2}}{6}");
    expect(m("Limit[Sin[x]/x, x -> 0]")).toBe("\\lim_{x \\to 0} \\frac{\\sin\\left(x\\right)}{x}");
  });
  it("trig au carré, exp, matrices, fonctions inconnues", () => {
    expect(m("Sin[x]^2 + Cos[x]^2 == 1")).toBe("\\sin^{2}\\left(x\\right) + \\cos^{2}\\left(x\\right) = 1");
    expect(m("Exp[-x^2]")).toBe("e^{-x^{2}}");
    expect(m("{{1, 2}, {3, 4}}")).toBe("\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}");
    expect(m("f[x, y]")).toBe("f\\left(x, y\\right)");
    expect(m("Foo[x]")).toBe("\\operatorname{Foo}\\left(x\\right)");
  });
  it("forme fonctionnelle", () => {
    expect(m("Power[x, 2]")).toBe("x^{2}");
    expect(m("Rational[1, 2]")).toBe("\\frac{1}{2}");
  });
  it("symboles du clavier iPhone", () => {
    expect(m("x² + y³")).toBe("x^{2} + y^{3}");
    expect(m("2π r")).toBe("2 \\pi r");
    expect(m("2·3")).toBe("2 \\cdot 3");
    expect(m("a × b")).toBe("a b");
    expect(m("x ≤ ∞")).toBe("x \\le \\infty");
    expect(m("Subscript[x, n] + θ")).toBe("x_{n} + \\theta");
  });
  it("une somme multipliée dans une fraction garde ses parenthèses", () => {
    expect(m("n (n + 1)/2")).toBe("\\frac{n \\left(n + 1\\right)}{2}");
    expect(m("a/(b + c)/d")).toBe("\\frac{a}{\\left(b + c\\right) d}");
    expect(m("(a + b) (c + d)/(e f)")).toBe("\\frac{\\left(a + b\\right) \\left(c + d\\right)}{e f}");
  });
  it("1/2 m v^2 se lit comme à la main", () => {
    expect(m("1/2 m v^2")).toBe("\\frac{1}{2} m v^{2}");
    expect(m("3/4 Pi r^3")).toBe("\\frac{3}{4} \\pi r^{3}");
  });
  it("\\[Theta] est θ, \\[CapitalTheta] est Θ", () => {
    expect(m("Sin[\\[Theta]]")).toBe("\\sin\\left(\\theta\\right)");
    expect(m("\\[Lambda] + \\[Delta]")).toBe("\\lambda + \\delta");
    expect(m("\\[CapitalDelta] T")).toBe("\\Delta T");
    expect(m("\\[CapitalOmega]")).toBe("\\Omega");
  });
  it("dérivées f'[x], f''[x], f'(x) ; fonctions d'une lettre en italique", () => {
    expect(m("f'[x]")).toBe("f'\\left(x\\right)");
    expect(m("f''[x] + g'(t)")).toBe("f''\\left(x\\right) + g'\\left(t\\right)");
    expect(m("f[x] == 2 x")).toBe("f\\left(x\\right) = 2 x");
    expect(m("Ln[x]")).toBe("\\ln\\left(x\\right)");
  });
  it("Subscript[E, c] : E reste une lettre (énergie), E seul est le nombre e", () => {
    expect(m("Subscript[E, c] == 1/2 m v^2")).toBe("E_{c} = \\frac{1}{2} m v^{2}");
    expect(m("E^x")).toBe("e^{x}");
  });
  it("un nombre après un autre facteur prend un point de multiplication", () => {
    expect(m("y^3 * 2")).toBe("y^{3} \\cdot 2");
    expect(m("2 x")).toBe("2 x");
    expect(m("2 3")).toBe("2 \\cdot 3");
  });
  it("erreurs", () => {
    expect(() => m("Sqrt[")).toThrow();
    expect(() => m("x +")).toThrow();
  });
});
