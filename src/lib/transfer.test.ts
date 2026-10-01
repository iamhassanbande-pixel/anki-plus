import { describe, expect, it } from "vitest";
import { ankiToText, parseAnkiText } from "./transfer";
import { clozeNumbers } from "./db";

describe("parseAnkiText", () => {
  it("export texte Anki avec en-têtes, HTML et formules", () => {
    const txt = [
      "#separator:tab",
      "#html:true",
      "#tags column:3",
      "Dérivée de \\(x^n\\) ?\t\\(n x^{n-1}\\)<br>ok\tanalyse examen",
      "Pythagore\ta&nbsp;&amp;&nbsp;b\t",
    ].join("\n");
    expect(parseAnkiText(txt)).toEqual([
      { front: "Dérivée de $x^n$ ?", back: "$n x^{n-1}$\nok", tags: ["analyse", "examen"], deck: undefined },
      { front: "Pythagore", back: "a & b", tags: [], deck: undefined },
    ]);
  });
  it("champs entre guillemets avec retours à la ligne, colonnes deck/notetype", () => {
    const txt = ['#separator:semicolon', '#notetype column:1', '#deck column:2', 'Basic;Maths::Algèbre;"ligne 1\nligne ""2""";rép'].join("\n");
    const [r] = parseAnkiText(txt);
    expect(r.front).toBe('ligne 1\nligne "2"');
    expect(r.back).toBe("rép");
    expect(r.deck).toBe("Maths::Algèbre");
  });
  it("CSV simple sans en-tête", () => {
    expect(parseAnkiText("a,b\nc,d").map((r) => [r.front, r.back])).toEqual([["a", "b"], ["c", "d"]]);
  });
  it("formules en bloc", () => {
    expect(ankiToText("\\[x^2\\]", false)).toBe("$$x^2$$");
  });
});

describe("clozeNumbers", () => {
  it("détecte plusieurs trous", () => {
    expect(clozeNumbers("{{c2::a}} et {{c1::b}} et {{c2::c}}")).toEqual([1, 2]);
    expect(clozeNumbers("rien")).toEqual([]);
  });
});
