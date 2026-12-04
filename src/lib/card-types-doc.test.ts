// Garde-fou : les exemples et les règles de docs/TYPES_DE_CARTES.md doivent rester vrais.
// Si l'un de ces tests casse, l'application a changé : mettre à jour le document (et les prompts qui s'en servent).
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { clozeNumbers, neededOrds, parseTags } from "./db";
import { parseBulk, rowIssue } from "./bulk";
import { buildCloze, detectHeader, rowsToItems, TEMPLATES } from "./spreadsheet";
import { splitClozes } from "./mathtext";

const text = (r: ReturnType<typeof buildCloze>) => ("text" in r ? r.text : `ERREUR: ${r.error}`);

describe("nombre de cartes par type", () => {
  it("basique et saisie : 1 carte ; recto-verso : 2 ; trous : 1 par numéro distinct", () => {
    expect(neededOrds({ type: "basic", front: "q" })).toEqual([0]);
    expect(neededOrds({ type: "typed", front: "q" })).toEqual([0]);
    expect(neededOrds({ type: "reversed", front: "q" })).toEqual([0, 1]);
    expect(neededOrds({ type: "cloze", front: "{{c1::a}} et {{c2::b}} et {{c1::c}}" })).toEqual([1, 2]);
  });
});

describe("Excel : lignes → cartes", () => {
  it("question → réponse avec tags en minuscules", () => {
    const [it] = rowsToItems([["Quelle est la dérivée de $x^n$ ($n$ entier) ?", "$n x^(n-1)$", "ch3 derivees"]], "basic", false);
    expect(it).toMatchObject({ front: "Quelle est la dérivée de $x^n$ ($n$ entier) ?", back: "$n x^(n-1)$", tags: ["ch3", "derivees"] });
    expect(it.error).toBeUndefined();
  });
  it("l'en-tête de chacun des 4 modèles est reconnu, pas une ligne de données", () => {
    for (const t of Object.values(TEMPLATES)) {
      expect(detectHeader(t.header)).toBe(true);
      expect(detectHeader(t.rows[0])).toBe(false);
    }
  });
  it("texte à trous : colonne B absente de l'item, la phrase est convertie", () => {
    const [it] = rowsToItems([["La dérivée de $x^n$ est ___.", "$n x^(n-1)$", "ch3"]], "cloze", false);
    expect(it.front).toBe("La dérivée de $x^n$ est {{c1::$n x^(n-1)$}}.");
    expect(it.back).toBe("");
  });
  it("colonne 1 vide : ligne bloquée", () => {
    expect(rowsToItems([["", "réponse", ""]], "basic", false)[0].error).toBe("colonne 1 vide");
  });
});

describe("texte à trous : règles de construction", () => {
  it("n trous et n mots : c1…cn dans l'ordre", () => {
    const t = text(buildCloze("La ___ est la vitesse de variation de la position ; l'___ est celle de la vitesse.", "vitesse ; accélération"));
    expect(t).toBe("La {{c1::vitesse}} est la vitesse de variation de la position ; l'{{c2::accélération}} est celle de la vitesse.");
    expect(clozeNumbers(t)).toEqual([1, 2]);
  });
  it("n trous et un seul mot : même mot partout, tous c1 (une seule carte)", () => {
    const t = text(buildCloze("___ plus ___", "deux"));
    expect(t).toBe("{{c1::deux}} plus {{c1::deux}}");
    expect(clozeNumbers(t)).toEqual([1]);
  });
  it("nombre de mots différent du nombre de trous : ligne bloquée", () => {
    expect(text(buildCloze("___ et ___ et ___", "a ; b"))).toMatch(/^ERREUR: 3 trous mais 2 mots/);
  });
  it("sans marqueur : le mot est cherché (sans tenir compte de la casse) et masqué", () => {
    expect(text(buildCloze("La capitale de la France est Paris.", "paris"))).toBe("La capitale de la France est {{c1::Paris}}.");
  });
  it("sans marqueur et mot absent : ligne bloquée", () => {
    expect(text(buildCloze("La capitale de la France est Paris.", "Rome"))).toMatch(/^ERREUR: pas de trou/);
  });
  it("phrase déjà écrite en {{c1::…}} : gardée telle quelle, colonne B ignorée", () => {
    expect(text(buildCloze("Deux {{c1::trous}} {{c1::ensemble}} et {{c2::un autre}}.", "ignoré"))).toBe("Deux {{c1::trous}} {{c1::ensemble}} et {{c2::un autre}}.");
  });
  it("marqueurs reconnus : ___ […] [...] (...) {{}}", () => {
    for (const marker of ["___", "[…]", "[...]", "(...)", "{{}}"]) {
      expect(text(buildCloze(`Le mot ${marker} manque.`, "clé"))).toBe("Le mot {{c1::clé}} manque.");
    }
  });
  it("à défaut de marqueur net, « ... » ou « … » seuls servent de trou", () => {
    expect(text(buildCloze("Le mot ... manque.", "clé"))).toBe("Le mot {{c1::clé}} manque.");
  });
  it("pas d'indice dans un trou : « réponse::indice » reste dans le trou, tel quel", () => {
    const parts = splitClozes("x {{c1::réponse::indice}} y");
    expect(parts.find((p) => p.kind === "cloze")?.value).toBe("réponse::indice");
  });
  it("les accolades d'une formule dans un trou sont acceptées", () => {
    const parts = splitClozes("Valeur : {{c1::$\\frac{a}{b}$}}.");
    expect(parts.find((p) => p.kind === "cloze")?.value).toBe("$\\frac{a}{b}$");
  });
});

describe("saisie en masse", () => {
  const BLOCK = [
    "## École > Maths > Chapitre 3",
    "Quelle est la dérivée de $x^n$ ? :: $n x^(n-1)$",
    "Si $\\[CapitalDelta] > 0$, l'équation a {{c1::deux}} solutions réelles.",
    "Une question sur deux lignes :: ligne 1<br>ligne 2",
    "// ce commentaire est ignoré",
    "## École::Physique::Chapitre 1",
    "Unité SI de la force ? :: Newton (N)",
  ].join("\n");
  const { rows, invalid } = parseBulk(BLOCK);

  it("une fiche par ligne, commentaires et lignes vides ignorés", () => {
    expect(invalid).toEqual([]);
    expect(rows).toHaveLength(4);
  });
  it("« ## Dossier » change le dossier des lignes suivantes (> › / acceptés comme séparateurs)", () => {
    expect(rows.map((r) => r.deck)).toEqual(["École::Maths::Chapitre 3", "École::Maths::Chapitre 3", "École::Maths::Chapitre 3", "École::Physique::Chapitre 1"]);
  });
  it("le « :: » collé d'un trou n'est pas un séparateur ; une ligne à trous n'a pas de réponse", () => {
    expect(rows[1].front).toBe("Si $\\[CapitalDelta] > 0$, l'équation a {{c1::deux}} solutions réelles.");
    expect(rows[1].back).toBe("");
  });
  it("<br> devient un retour à la ligne", () => {
    expect(rows[2]).toMatchObject({ front: "Une question sur deux lignes", back: "ligne 1\nligne 2" });
  });
  it("une tabulation sépare aussi recto et verso", () => {
    expect(parseBulk("Terme\tDéfinition").rows[0]).toMatchObject({ front: "Terme", back: "Définition" });
  });
  it("ligne sans réponse : importable en basique, bloquée pour les autres types ; un trou n'a pas besoin de réponse", () => {
    expect(rowIssue({ front: "Question seule", back: "" }, "basic")).toBe("pas de réponse");
    expect(rowIssue({ front: "Question seule", back: "" }, "reversed")).toBe("réponse requise pour ce type");
    expect(rowIssue({ front: "Question seule", back: "" }, "typed")).toBe("réponse requise pour ce type");
    expect(rowIssue({ front: "Un {{c1::trou}}", back: "" }, "typed")).toBeNull();
  });
});

describe("tags", () => {
  it("minuscules, séparés par espaces, virgules ou #, sans doublon ; les accents sont conservés", () => {
    expect(parseTags("Ch3, Dérivées #Analyse ch3")).toEqual(["ch3", "dérivées", "analyse"]);
  });
});
