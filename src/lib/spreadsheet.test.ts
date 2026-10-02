import { describe, expect, it } from "vitest";
import writeXlsx from "write-excel-file/node";
import { buildCloze, detectHeader, parseDelimited, readSpreadsheet, rowsToItems, TEMPLATES } from "./spreadsheet";

describe("buildCloze", () => {
  it("remplace le trou ___ par le mot", () => {
    expect(buildCloze("La capitale de la France est ___.", "Paris")).toEqual({ text: "La capitale de la France est {{c1::Paris}}." });
    expect(buildCloze("La capitale est […]", "Rome")).toEqual({ text: "La capitale est {{c1::Rome}}" });
  });
  it("remplit plusieurs trous dans l'ordre avec « ; »", () => {
    expect(buildCloze("___ est le père de ___.", "Zeus ; Athéna")).toEqual({ text: "{{c1::Zeus}} est le père de {{c2::Athéna}}." });
  });
  it("un seul mot pour plusieurs trous : même trou c1", () => {
    expect(buildCloze("___ et ___", "mot")).toEqual({ text: "{{c1::mot}} et {{c1::mot}}" });
  });
  it("signale un nombre de mots incohérent", () => {
    expect(buildCloze("___ ___ ___", "a ; b")).toEqual({ error: "3 trous mais 2 mots dans la colonne 2" });
  });
  it("sans marqueur : masque le mot dans la phrase, en gardant la casse", () => {
    expect(buildCloze("La mitochondrie produit de l'énergie", "mitochondrie")).toEqual({ text: "La {{c1::mitochondrie}} produit de l'énergie" });
    expect(buildCloze("Paris est en France", "france ; paris")).toEqual({ text: "{{c2::Paris}} est en {{c1::France}}" });
    expect(buildCloze("Rien ici", "absent")).toMatchObject({ error: expect.stringContaining("absent de la phrase") });
  });
  it("« ... » ne sert de marqueur qu'à défaut de marqueur net", () => {
    expect(buildCloze("Il y a ... dans le ciel", "des nuages")).toEqual({ text: "Il y a {{c1::des nuages}} dans le ciel" });
    expect(buildCloze("Etc... mais ___ vaut", "x")).toEqual({ text: "Etc... mais {{c1::x}} vaut" });
  });
  it("garde une phrase déjà au format {{c1::…}} et exige un mot sinon", () => {
    expect(buildCloze("Le {{c1::cœur}} pompe", "")).toEqual({ text: "Le {{c1::cœur}} pompe" });
    expect(buildCloze("Phrase ___", "")).toEqual({ error: "mot à compléter manquant (colonne 2)" });
  });
  it("laisse intactes les formules", () => {
    expect(buildCloze("Dérivée de $x^n$ : ___", "$n x^(n-1)$")).toEqual({ text: "Dérivée de $x^n$ : {{c1::$n x^(n-1)$}}" });
  });
});

describe("detectHeader", () => {
  it("reconnaît les en-têtes usuels", () => {
    expect(detectHeader(["Recto", "Verso"])).toBe(true);
    expect(detectHeader(["Question", "Réponse", "Tags"])).toBe(true);
    expect(detectHeader(["Colonne 1", "Colonne 2"])).toBe(true);
    // Les en-têtes des modèles téléchargeables
    for (const t of Object.values(TEMPLATES)) expect(detectHeader(t.header)).toBe(true);
    expect(detectHeader(["Phrase (avec ___)", "Mot à compléter", "Tags (facultatif)"])).toBe(true);
    expect(detectHeader(["La capitale est ___ (voir carte)", "Paris"])).toBe(false);
    expect(detectHeader(["Dérivée de x ?", "1"])).toBe(false);
    expect(detectHeader(undefined)).toBe(false);
  });
});

describe("rowsToItems", () => {
  const rows = [["Recto", "Verso", "Tags"], ["a", "b", "x y"], ["", "", ""], ["c", "d", ""], ["", "orpheline", ""]];
  it("ignore l'en-tête et les lignes vides, garde les numéros de ligne et les tags", () => {
    const items = rowsToItems(rows, "basic", true);
    expect(items.map((i) => [i.line, i.front, i.back, i.tags])).toEqual([[2, "a", "b", ["x", "y"]], [4, "c", "d", []], [5, "", "orpheline", []]]);
    expect(items[2].error).toBe("colonne 1 vide");
  });
  it("sans en-tête, la première ligne est une carte", () => {
    expect(rowsToItems(rows, "basic", false)[0].front).toBe("Recto");
  });
  it("type trous : construit les trous et propage les erreurs", () => {
    const items = rowsToItems([["Capitale : ___", "Paris"], ["Pas de trou", "zzz"]], "cloze", false);
    expect(items[0]).toMatchObject({ front: "Capitale : {{c1::Paris}}", back: "" });
    expect(items[1].error).toBeDefined();
  });
});

describe("parseDelimited", () => {
  it("CSV Excel français (point-virgule), guillemets et retours à la ligne", () => {
    expect(parseDelimited('Recto;Verso\n"a;b";"ligne 1\nligne 2"\n')).toEqual([["Recto", "Verso"], ["a;b", "ligne 1\nligne 2"]]);
  });
  it("virgule et tabulation, BOM ignoré", () => {
    expect(parseDelimited("﻿a,b\nc,d")).toEqual([["a", "b"], ["c", "d"]]);
    expect(parseDelimited("a\tb\r\nc\td")).toEqual([["a", "b"], ["c", "d"]]);
  });
});

describe("readSpreadsheet (.xlsx réel)", () => {
  it("relit un fichier Excel : texte, nombres, cases vides, plusieurs feuilles", async () => {
    const data = [["Recto", "Verso"], ["Racine de 9 ?", 3], ["Capitale de la France ?", "Paris"], ["Ligne sans verso", null]];
    const buffer = await writeXlsx(data).toBuffer();
    const file = new File([buffer as BlobPart], "cours.xlsx");
    const sheets = await readSpreadsheet(file);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows).toEqual([["Recto", "Verso"], ["Racine de 9 ?", "3"], ["Capitale de la France ?", "Paris"], ["Ligne sans verso", ""]]);
    expect(detectHeader(sheets[0].rows[0])).toBe(true);
    const items = rowsToItems(sheets[0].rows, "basic", true);
    expect(items.map((i) => [i.front, i.back])).toEqual([["Racine de 9 ?", "3"], ["Capitale de la France ?", "Paris"], ["Ligne sans verso", ""]]);
  });
  it("lit un CSV et refuse l'ancien .xls avec un message clair", async () => {
    const csv = await readSpreadsheet(new File(["a;b\nc;d"], "x.csv"));
    expect(csv[0].rows).toEqual([["a", "b"], ["c", "d"]]);
    await expect(readSpreadsheet(new File(["x"], "vieux.xls"))).rejects.toThrow(/xlsx/);
  });
});
