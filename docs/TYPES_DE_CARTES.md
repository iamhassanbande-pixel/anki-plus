# Types de cartes d'Anki+ : référence pour écrire tes prompts

Ce document décrit **exactement** ce que l'application accepte : les 4 types de cartes, leur format d'import, leurs règles et leurs pièges. Il sert de **base pour composer tes propres prompts** de génération de fiches.

- Pour un prompt **déjà prêt à copier**, utilise [`PROMPT_FICHES_REVISION.md`](PROMPT_FICHES_REVISION.md) (il produit les 4 fichiers Excel et contient le tableau complet des notations Mathematica).
- Ce document-ci est la **référence** : à lire pour comprendre pourquoi une règle existe, ou pour fabriquer un prompt sur mesure avec les « briques » de la section 6.

Tout ce qui suit a été vérifié dans le code de l'application (`src/lib/spreadsheet.ts`, `bulk.ts`, `db.ts`, `mathtext.ts`, `formulas.ts`). Le fichier `src/lib/card-types-doc.test.ts` rejoue les exemples ci-dessous : si l'appli change, ce test casse et ce document doit être mis à jour.

---

## 1. Vue d'ensemble

| Type (nom dans l'appli) | Ce qu'on te montre | Cartes créées par ligne | Excel (colonnes) | Saisie en masse (`/bulk`) |
|---|---|---|---|---|
| **Question → Réponse** (basique) | le recto | 1 | A recto · B verso · C tags | `question :: réponse` (type « Basique ») |
| **Recto-verso** (2 sens) | le recto, puis le verso | **2** | A recto · B verso · C tags | `terme :: définition` (type « Recto-verso ») |
| **Texte à trous** | une phrase avec des `[…]` | **1 par numéro de trou** | A phrase avec `___` · B mot(s) · C tags | `phrase avec {{c1::mot}}` |
| **Saisie** | la question + un champ à remplir | 1 | A question · B réponse à taper · C tags | `question :: réponse` (type « Saisie ») |

Dans tous les cas, après avoir vu la réponse tu te notes toi-même sur 4 niveaux (à revoir, difficile, bon, facile) ; l'algorithme (FSRS) planifie la révision suivante.

## 2. Règles communes à tous les types

### Un recto = une carte unique

Pour éviter les doublons, l'import compare **le texte du recto** (colonne A, ou ce qui précède ` :: `), espaces de début et de fin ignorés, avec **toutes les cartes déjà présentes dans l'appli** (tous dossiers, tous types) **et** avec le reste du fichier. Un recto déjà connu est **ignoré** (case « ignorer les doublons », cochée par défaut).

- Deux fiches ayant la **même question mais des réponses différentes** : seule la première est importée. Reformule la question pour les distinguer.
- La comparaison est exacte (majuscules, ponctuation et espaces internes comptent).
- Pour un texte à trous, le « recto » est la phrase complète avec ses trous.
- Conséquence utile : tu peux **réimporter un fichier corrigé** sans créer de doublons.

### Formules mathématiques

- Une formule se place entre `$ … $` (au fil du texte) ou `$$ … $$` (formule centrée). Le nombre de `$` doit être **pair** ; pour parler d'argent, écris « euros ».
- À l'import, **une seule case** « Formules en syntaxe Mathematica (sinon LaTeX) » s'applique à **tout le fichier** (cochée par défaut, et mémorisée). Un même fichier est donc soit **Mathematica avec repli LaTeX**, soit **LaTeX seul**.
- En mode Mathematica, une formule qui ne se convertit pas est retentée en LaTeX **si elle en a l'allure** (une commande en `\`, un indice `_`, un exposant `^{`). Sinon un avertissement ⚠ s'affiche dans l'aperçu.
- Ne mélange pas les deux syntaxes **à l'intérieur d'un même** `$ … $` ; deux formules différentes dans une même cellule peuvent, elles, utiliser chacune sa syntaxe.
- Tableau complet des notations Mathematica : section « Formules mathématiques » de [`PROMPT_FICHES_REVISION.md`](PROMPT_FICHES_REVISION.md).

### Tags

- Séparés par des **espaces**, des virgules ou des `#` ; passés en **minuscules** automatiquement ; doublons supprimés.
- Les accents sont **conservés** (`dérivées` reste `dérivées`). Par confort de saisie, mieux vaut des tags sans accent ni espace (`second-degre`).
- **Excel** : colonne C, **différente à chaque ligne**. **Saisie en masse** : un seul champ « tags » pour **tout le collage**.

### Dossiers

- **Excel** : un seul dossier de destination par fichier, choisi à l'écran d'import (créé s'il n'existe pas). Séparateur de niveaux : `::` (ex. `École::Maths::Chapitre 3`).
- **Saisie en masse** : un dossier par défaut, modifiable en cours de route avec une ligne `## Dossier::Sous-dossier` (les séparateurs `>`, `›` et `/` y sont aussi acceptés).

### Mise en forme du texte

- Le texte est affiché **tel quel** : **pas de Markdown** (`**gras**` s'afficherait avec ses astérisques) et **pas de HTML**.
- Retours à la ligne : acceptés dans une cellule Excel ; en saisie en masse, écris `<br>`. (Le prompt existant les interdit par prudence ; l'appli, elle, les supporte.)
- **Images** : impossibles par import. Une image est une référence interne à un fichier stocké sur ton appareil ; un prompt ne peut pas en produire.
- Réponses courtes : l'écran est celui d'un téléphone, une idée par fiche.

### Fichiers Excel

- Formats lus : `.xlsx`, `.csv` (séparateur `;` ou `,`), `.tsv`, `.txt`. L'ancien `.xls` est refusé.
- **Un seul type de carte par fichier** : le type se choisit à l'import. Pour 4 types, il faut 4 fichiers (ou 4 envois).
- L'**en-tête** (ligne 1) est reconnu automatiquement s'il s'agit de mots comme *Recto, Verso, Question, Réponse, Phrase, Tags…* (une précision entre parenthèses est ignorée). Sinon, coche « La première ligne est un en-tête ».
- Une cellule qui commencerait par `=`, `+`, `-` ou `@` serait prise par Excel pour une formule : reformule.

---

## 3. Fiche détaillée de chaque type

### 3.1 Question → Réponse (basique)

**Dans l'appli.** On affiche le recto ; tu y réfléchis, tu retournes la carte, tu te notes. Une carte par ligne.

**Excel.** En-tête : `Recto | Verso | Tags (facultatif)`.

| Recto | Verso | Tags (facultatif) |
|---|---|---|
| Quelle est la dérivée de $x^n$ ($n$ entier) ? | $n x^(n-1)$ | ch3 derivees |
| Énoncer le théorème de Pythagore. | Dans un triangle rectangle d'hypoténuse $c$ : $a^2 + b^2 == c^2$. | ch3 geometrie |

**Saisie en masse.** `Quelle est la dérivée de $x^n$ ? :: $n x^(n-1)$` avec le type « Basique ».

**À utiliser pour.** Définitions, énoncés de théorèmes, méthodes, explications, erreurs fréquentes : tout ce qui demande une réponse en une ou deux phrases.

**Pièges.** Un verso vide est importable (l'aperçu indique « pas de réponse ») ; c'est le seul type qui l'accepte. Question vague (« Parle de… »), question oui/non et réponse à plusieurs parties sont à proscrire.

### 3.2 Recto-verso (2 sens)

**Dans l'appli.** Chaque ligne crée **deux cartes** : recto → verso, et verso → recto. Les deux sens ne sont pas demandés l'un juste après l'autre dans la session du jour.

**Excel.** Mêmes colonnes que ci-dessus, en-tête `Recto | Verso | Tags (facultatif)`.

| Recto | Verso | Tags (facultatif) |
|---|---|---|
| Énergie cinétique | $Subscript[E, c] == 1/2 m v^2$ | ch4 energie |
| Unité SI de la force | Newton (N) | ch4 unites |

**Saisie en masse.** `Unité SI de la force :: Newton (N)` avec le type « Recto-verso ».

**À utiliser pour.** Des **paires univoques et symétriques** : terme ↔ définition courte, nom ↔ formule, symbole ↔ nom, grandeur ↔ unité, mot ↔ traduction.

**Pièges.** Si le verso peut correspondre à plusieurs rectos (« Newton » est l'unité de la force, mais aussi un nom propre), la carte inverse est ambiguë : utilise Question → Réponse. Le doublon se mesure sur le **recto seul**.

### 3.3 Texte à trous

**Dans l'appli.** Un trou s'écrit `{{c1::mot}}` (c comme *cloze*, suivi d'un numéro). On te montre la phrase avec le trou remplacé par `[…]`.

- **Chaque numéro distinct = une carte.** Pour la carte *n*, seul le trou *n* est masqué ; les autres trous sont affichés en clair.
- Un **même numéro répété** dans la phrase est masqué **en même temps**, sur la même carte.
- Un champ facultatif « infos complémentaires » s'affiche sous la réponse ; il n'est pas alimenté par l'import Excel (seulement par la saisie en masse, voir plus bas).

**Excel.** En-tête : `Phrase (avec ___) | Mot à compléter | Tags (facultatif)`. Colonne A : la phrase avec **`___`** (trois underscores) à la place de chaque mot caché. Colonne B : le ou les mots cachés. L'application fabrique les `{{c1::…}}` elle-même.

| Phrase (avec ___) | Mot à compléter | Tags (facultatif) |
|---|---|---|
| La dérivée de $x^n$ est ___. | $n x^(n-1)$ | ch3 derivees |
| La ___ est la vitesse de variation de la position ; l'___ est celle de la vitesse. | vitesse ; accélération | ch4 cinematique |

**Règles de construction (exactes) :**

| Situation | Résultat |
|---|---|
| *n* trous et *n* mots séparés par ` ; ` | les trous reçoivent c1, c2… **dans l'ordre** : **n cartes** |
| *n* trous et **un seul** mot | le même mot dans tous les trous, tous numérotés c1 : **1 carte** (trous masqués ensemble) |
| *n* trous et un autre nombre de mots | ligne **bloquée** (« 3 trous mais 2 mots dans la colonne 2 ») |
| **aucun** marqueur dans la phrase | le mot de la colonne B est cherché dans la phrase (sans tenir compte de la casse) et masqué ; s'il est absent, ligne **bloquée** |
| phrase déjà écrite avec `{{c1::…}}` | gardée **telle quelle**, la colonne B est ignorée : permet de numérer librement les trous |

Marqueurs de trou reconnus : `___` (deux underscores ou plus), `[…]`, `[...]`, `(...)`, `{{}}` ; à défaut seulement, `...` ou `…` seuls.

**Saisie en masse.** Une ligne contenant `{{c1::…}}` **n'a pas besoin de réponse** et devient un texte à trous, **quel que soit le type choisi**. Exemple : `Si $\[CapitalDelta] > 0$, l'équation a {{c1::deux}} solutions réelles.` Ici le `___` n'est **pas** converti : écris directement les `{{cN::…}}`. Un ` :: texte` après la phrase alimente le champ « infos complémentaires ».

**À utiliser pour.** Une phrase clé, une définition ou une formule dont on cache 1 à 3 notions essentielles (terme, valeur, formule), jamais un mot grammatical.

**Pièges.**
- **Pas d'indice** : `{{c1::réponse::indice}}` n'est pas géré (l'écran afficherait `réponse::indice`). Mets l'indice dans la phrase.
- **Pas de trou dans un trou.**
- Les accolades d'une formule à l'intérieur d'un trou sont acceptées (`{{c1::$\frac{a}{b}$}}`).
- Le mot caché doit être **exactement** celui du cours et la phrase n'admettre qu'une seule réponse.

### 3.4 Saisie

**Dans l'appli.** Un champ de saisie sous la question. Tu tapes la réponse, tu valides, puis l'appli affiche ✓ ou ✗ et la réponse attendue. **Tu te notes ensuite toi-même** : la vérification est une aide, pas une note automatique.

**Comparaison.** Elle ignore les **majuscules**, **tous les espaces** et les signes `$`. Elle **ne tolère ni accent ni faute** : `Évariste` et `Evariste` sont différents.

**Excel.** En-tête : `Question | Réponse à taper | Tags (facultatif)`.

| Question | Réponse à taper | Tags (facultatif) |
|---|---|---|
| Symbole chimique du sodium ? | Na | ch5 chimie |
| Combien vaut $5!$ ? | 120 | ch3 combinatoire |

**Saisie en masse.** `Symbole chimique du sodium ? :: Na` avec le type « Saisie ».

**À utiliser pour.** Une réponse **courte (1 à 3 mots) et univoque**, qu'on peut taper : nombre, nom propre, symbole, terme précis.

**Pièges.** Réponse admettant des synonymes, un pluriel ou un accent douteux ; formule à taper (trop de variantes d'écriture) ; unité absente de la question quand la réponse est un nombre.

---

## 4. Ce que l'application ne fait pas

À rappeler dans un prompt pour éviter les surprises :

- aucun autre type de carte (pas de choix multiples, pas de glisser-déposer, pas d'occlusion d'image) ;
- pas d'images ni de sons importables ;
- pas de Markdown ni de HTML ;
- pas d'indice dans les trous, pas de trous imbriqués ;
- pas de tags différents par ligne en saisie en masse ;
- pas de types mélangés dans un fichier Excel ;
- une seule syntaxe de formule (Mathematica ou LaTeX) par envoi.

## 5. Deux façons d'importer

| | **Excel** (`/import`) | **Saisie en masse** (`/bulk`) |
|---|---|---|
| Accès | menu **⋯** d'un dossier → *Importer des cartes* (ou page *Ajouter* → *Excel*) | page *Ajouter* → *En masse* (ou, depuis l'import, *Coller du texte*) |
| Matière à fournir | un fichier `.xlsx` / `.csv` par type | un bloc de texte à coller |
| Types par envoi | **un** | un type au choix (basique, recto-verso ou saisie) **+ les trous**, qui se reconnaissent d'eux-mêmes |
| Tags | par ligne (colonne C) | un seul champ pour tout le collage |
| Dossiers | un seul par fichier | plusieurs, avec des lignes `## Dossier` |
| Trous | `___` + mots en colonne B | `{{c1::…}}` écrits à la main |
| Idéal pour | un chapitre complet, tous types, tags précis | un petit lot rapide, ou plusieurs dossiers d'un coup |

**Ma recommandation pour « un seul prompt qui sort des fiches de tous les types »** : demande **4 fichiers Excel** (c'est ce que fait `PROMPT_FICHES_REVISION.md`). Tu gardes des tags par fiche et chaque type est importé proprement. Réserve la saisie en masse aux lots courts.

### Format de la saisie en masse

```text
## École::Maths::Chapitre 3
Quelle est la dérivée de $x^n$ ? :: $n x^(n-1)$
Si $\[CapitalDelta] > 0$, l'équation a {{c1::deux}} solutions réelles.
Une question sur deux lignes :: ligne 1<br>ligne 2
// ce commentaire est ignoré
## École::Physique::Chapitre 1
Unité SI de la force ? :: Newton (N)
```

- Séparateur recto/verso : ` :: ` **entouré d'espaces**, ou une tabulation (pratique pour coller depuis un tableur). Le `::` collé d'un trou `{{c1::…}}` n'est pas pris pour un séparateur.
- Une ligne sans réponse : importable en « Basique » (avertissement « pas de réponse »), **bloquée** en « Recto-verso » et « Saisie ».
- Une ligne vide ou qui commence par `//` est ignorée.

### Contrôle après coup

L'aperçu d'import signale trois choses : les lignes **bloquées** (texte d'erreur et numéro de ligne), les **doublons** (ignorés par défaut), et les formules à vérifier (⚠). Recopie ces messages dans la conversation avec Claude pour qu'il corrige uniquement ces lignes ; le dernier chapitre de `PROMPT_FICHES_REVISION.md` contient la formule toute prête.

---

## 6. Briques de prompt

Assemble ton prompt avec : **Mission → Contexte → les briques de types voulus → Formules → Sortie → Règles de qualité**. Chaque brique ci-dessous est autonome et peut être collée telle quelle.

### Brique « Contexte » (à remplir)

````markdown
Matière : [ex. Mathématiques]
Chapitre : [ex. Dérivation et primitives]
Niveau : [ex. Terminale / L1 / prépa]
Tag du chapitre : [ex. ch3, en minuscules, sans espace ni accent]
Profondeur : [essentiel (≈ 30 fiches max) / standard / dense]
Langue des fiches : [celle du cours / français]
````

### Brique « Question → Réponse »

````markdown
TYPE « Question → Réponse » (fichier question-reponse.xlsx)
- Colonnes : A = question, B = réponse, C = tags. En-tête exact en ligne 1 : Recto | Verso | Tags (facultatif).
- Une fiche = une seule idée. Réponse d'une phrase ou d'une formule.
- La question se comprend seule (objet et hypothèses précisés, jamais « voir le cours »).
- Pas de question vague, pas de question oui/non, pas de réponse à plus de 4 éléments.
- Sert pour : définitions, théorèmes avec leurs hypothèses, méthodes, erreurs fréquentes.
````

### Brique « Recto-verso »

````markdown
TYPE « Recto-verso » (fichier recto-verso.xlsx)
- Colonnes : A = recto, B = verso, C = tags. En-tête exact : Recto | Verso | Tags (facultatif).
- Chaque ligne crée deux cartes (recto → verso et verso → recto) : ne mets que des paires UNIVOQUES et SYMÉTRIQUES
  (terme ↔ définition courte, nom ↔ formule, symbole ↔ nom, grandeur ↔ unité, mot ↔ traduction).
- Si le verso peut correspondre à plusieurs rectos, ne l'utilise pas ici : fais une fiche Question → Réponse.
````

### Brique « Texte à trous »

````markdown
TYPE « Texte à trous » (fichier texte-a-trous.xlsx)
- Colonnes : A = phrase complète avec ___ (trois underscores) à la place de chaque mot caché, B = les mots cachés
  dans l'ordre des trous, séparés par " ; ", C = tags. En-tête exact : Phrase (avec ___) | Mot à compléter | Tags (facultatif).
- 1 à 3 trous par phrase ; nombre de mots en B = nombre de ___ en A (chaque trou crée une carte).
- Cache une notion essentielle (terme, valeur, formule), jamais un mot grammatical ; le mot caché est exactement celui du cours.
- La phrase n'admet qu'une seule réponse. N'écris jamais {{c1::…}} toi-même ; pas d'indice, pas de trou dans un trou.
- N'utilise ___ que pour les trous.
````

### Brique « Saisie »

````markdown
TYPE « Saisie » (fichier saisie.xlsx)
- Colonnes : A = question, B = réponse à taper, C = tags. En-tête exact : Question | Réponse à taper | Tags (facultatif).
- Réponse de 1 à 3 mots, univoque, une seule écriture possible : nombre, nom, symbole, terme précis.
- L'appli ignore majuscules et espaces mais PAS les accents : choisis des réponses sans ambiguïté d'orthographe.
- Pas de formule ni de signe $ dans la colonne B ; écris 1/2 pour une fraction simple.
- Indique l'unité dans la question quand la réponse est un nombre.
````

### Brique « Formules »

````markdown
FORMULES
- Toute formule est entre deux signes $ ... $ (nombre pair de $ par cellule, pas de $$). Pour de l'argent, écris « euros ».
- Syntaxe demandée : [Mathematica / LaTeX].
- Mathematica : fonctions avec majuscule et crochets (Sin[x], Sqrt[x], Integrate[f[x], x]), égalité avec ==, Log = logarithme népérien.
  Toute notation hors de cette liste (ensembles, vecteurs, intervalles, chimie, ±…) s'écrit en LaTeX, dans son propre $ ... $,
  avec au moins une commande en \ ($x \in \mathbb{R}$, $\mathrm{H_2O}$). Ne mélange jamais les deux syntaxes dans un même $ ... $.
- LaTeX : standard compatible KaTeX, sans environnement ni package.
- Pas de Markdown (pas de **gras**), pas de HTML.
````

### Brique « Sortie Excel »

````markdown
SORTIE
- Un fichier .xlsx par type, une seule feuille, colonnes A, B, C, en-tête exact en ligne 1, aucune ligne vide, aucune cellule fusionnée.
- Toutes les cellules sont du texte. Aucune ne commence par =, +, - ou @.
- Colonnes A et B jamais vides. Colonne C : tags en minuscules sans accent, séparés par des espaces, le premier est le tag du chapitre.
- Chaque question (colonne A) est UNIQUE dans tous les fichiers : deux fiches ne peuvent pas avoir la même question.
- Ne crée pas un fichier dont le type n'a aucun contenu pertinent, et dis-le.
- Termine par : un tableau (fichier | type | nombre de fiches), la liste « À vérifier », et les notions volontairement non couvertes.
- Si tu ne peux pas créer de fichiers : un bloc CSV par type, séparateur ;, UTF-8, mêmes en-têtes, cellules entre guillemets.
````

### Brique « Sortie saisie en masse » (alternative à l'Excel)

````markdown
SORTIE
- Un seul bloc de texte brut, une fiche par ligne, au format :  question :: réponse   (" :: " entouré d'espaces).
- Texte à trous : une ligne avec {{c1::mot}} (numérotés c1, c2… dans la phrase), sans " :: " ; pas d'indice dans le trou.
- Retour à la ligne dans une fiche : <br>. Commentaire ignoré par l'appli : ligne commençant par //.
- Un dossier par chapitre : une ligne "## Dossier::Sous-dossier" avant ses fiches.
- Je choisis moi-même, à l'import, le type des lignes sans trous : produis donc UN bloc par type (Basique, Recto-verso, Saisie),
  chacun précédé d'une ligne de commentaire // qui le nomme. Les lignes à trous peuvent figurer dans n'importe lequel.
- Chaque question est UNIQUE dans l'ensemble des blocs.
````

### Squelette complet

````markdown
# Mission
Tu es expert en pédagogie de la mémorisation et en [matière]. À partir du cours joint, produis des fiches pour mon application
de répétition espacée Anki+. Respecte à la lettre les formats : l'application les lit automatiquement et ne corrige rien.
Ne me pose pas de questions : en cas d'ambiguïté, tranche et signale-le dans « À vérifier ».

# Contexte
[brique Contexte]

# Types de fiches demandés
[colle ici les briques de types voulus : Question → Réponse, Recto-verso, Texte à trous, Saisie]

# Formules
[brique Formules]

# Sortie
[brique Sortie Excel ou brique Sortie saisie en masse]

# Règles de qualité
Fidélité au cours (rien d'inventé) ; une idée par fiche ; question autonome ; pas de remplissage (25 bonnes fiches valent mieux que 60 médiocres) ;
un même fait n'apparaît qu'une fois, dans un seul type.
````

---

## 7. Quel type choisir ? (aide-mémoire)

| Le contenu est… | Type |
|---|---|
| une définition, un énoncé, une méthode, une explication | Question → Réponse |
| une paire qui se lit aussi dans l'autre sens | Recto-verso |
| une phrase ou formule dont 1 à 3 mots sont l'essentiel | Texte à trous |
| un mot, un nombre, un symbole qu'on peut taper sans ambiguïté | Saisie |

En cas d'hésitation entre deux types, garde **Question → Réponse** : c'est le plus tolérant (verso libre, aucune contrainte d'orthographe).
