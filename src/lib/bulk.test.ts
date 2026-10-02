import { describe, expect, it } from "vitest";
import { parseBulk, rowIssue } from "./bulk";
import { formulaProblems } from "./formulas";

describe("parseBulk", () => {
  const text = [
    "// cours de maths",
    "## École › Maths › Chapitre 1",
    "Dérivée de $x^n$ ? :: $n x^(n-1)$",
    "",
    "Somme des angles : {{c1::180°}}",
    "Définition<br>d'une limite\tVoir le cours<br>page 3",
    "## Perso::Python",
    "len([1,2]) :: 2",
    " :: réponse sans question",
  ].join("\n");
  const { rows, invalid } = parseBulk(text);

  it("lit questions, réponses, trous, tabulations et <br>", () => {
    expect(rows.map((r) => [r.front, r.back])).toEqual([
      ["Dérivée de $x^n$ ?", "$n x^(n-1)$"],
      ["Somme des angles : {{c1::180°}}", ""],
      ["Définition\nd'une limite", "Voir le cours\npage 3"],
      ["len([1,2])", "2"],
    ]);
  });
  it("applique les en-têtes de dossier aux lignes suivantes", () => {
    expect(rows.map((r) => r.deck)).toEqual(["École::Maths::Chapitre 1", "École::Maths::Chapitre 1", "École::Maths::Chapitre 1", "Perso::Python"]);
  });
  it("garde les numéros de ligne et signale les lignes sans question", () => {
    expect(rows[3].line).toBe(8);
    expect(invalid).toEqual([9]);
  });
  it("le « :: » d'un trou n'est pas un séparateur", () => {
    expect(parseBulk("{{c1::a}} et {{c2::b}}").rows[0]).toMatchObject({ front: "{{c1::a}} et {{c2::b}}", back: "" });
  });
  it("exige une réponse hors trou", () => {
    expect(rowIssue({ line: 1, front: "q", back: "" }, "basic")).toBe("pas de réponse");
    expect(rowIssue({ line: 1, front: "q", back: "" }, "typed")).toBe("réponse requise pour ce type");
    expect(rowIssue({ line: 1, front: "{{c1::x}}", back: "" }, "typed")).toBeNull();
  });
});

describe("formulaProblems", () => {
  it("ne signale rien pour des formules valides, en Mathematica comme en LaTeX", () => {
    expect(formulaProblems("$Integrate[x^2, {x, 0, 1}]$ et $\\frac{a}{b}$", true)).toEqual([]);
    expect(formulaProblems("$\\frac{a}{b}$", false)).toEqual([]);
  });
  it("signale ce qui échoue dans les deux syntaxes", () => {
    const [p] = formulaProblems("Voir $Sqrt[x$ ici", true);
    expect(p.src).toBe("Sqrt[x");
    expect(p.message).toMatch(/Mathematica/);
    expect(formulaProblems("$\\frac{a$", false)).toHaveLength(1);
  });
  it("liste Mathematica mal fermée : signalée ; notation LaTeX mélangée : tolérée", () => {
    expect(formulaProblems("$Integrate[x^2, {x, 0, 1}$", true)).toHaveLength(1);
    expect(formulaProblems("$x_1 + y_{2}$", true)).toEqual([]);
    expect(formulaProblems("$\\frac{a}{b}$", true)).toEqual([]);
  });
  it("les formules en dehors des $ sont ignorées", () => {
    expect(formulaProblems("prix: 5 euros, Sqrt[ sans dollars", true)).toEqual([]);
  });
});
