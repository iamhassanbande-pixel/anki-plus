# Prompt : fiches de révision prêtes à importer dans Anki+

Ce document contient **un prompt à donner à Claude avec ton support de cours**. Claude te rend **4 fichiers Excel**, un par type de fiche, que tu importes ensuite dans Anki+ en quelques clics.

## Mode d'emploi

1. Ouvre une **nouvelle conversation** avec Claude (claude.ai ou l'application), dans un mode où il peut **créer des fichiers** (téléchargeables). S'il ne peut pas, le prompt prévoit une solution de repli en CSV.
2. **Copie le bloc « Le prompt »** ci-dessous (tout ce qui est dans le cadre) et colle-le.
3. **Remplis les 7 champs** de la section « Mon contexte » (matière, chapitre, syntaxe des formules…).
4. **Joins ton cours** (PDF, photos de cahier, texte collé) et envoie. Fais **un chapitre à la fois** : les fiches sont meilleures et plus faciles à vérifier.
5. **Télécharge les fichiers** et importe-les dans Anki+ (section suivante).
6. Si l'aperçu d'import affiche des ⚠, voir « Corriger après l'import » plus bas.

## Importer dans Anki+

Sur l'accueil, ouvre le menu **⋯** du dossier du chapitre (ex. `École › Maths › Chapitre 3`) → **Importer des cartes**. Fais l'opération **une fois par fichier**, en choisissant le bon type :

| Fichier produit par Claude | Type à choisir dans Anki+ |
|---|---|
| `…-question-reponse.xlsx` | **Question → Réponse** |
| `…-recto-verso.xlsx` | **Recto-verso (2 sens)** |
| `…-texte-a-trous.xlsx` | **Texte à trous** |
| `…-saisie.xlsx` | **Saisie** |

L'en-tête (première ligne) est reconnu automatiquement. Vérifie que la case **« Formules en syntaxe Mathematica »** est cochée si tu as demandé du Mathematica (elle l'est par défaut), regarde l'aperçu, puis **Importer**. Les doublons sont ignorés par défaut : tu peux donc réimporter un fichier corrigé sans crainte.

## Le prompt

À copier en entier, **y compris** la section « Mon contexte » que tu remplis.

````markdown
# Mission

Tu es un expert en pédagogie de la mémorisation (répétition espacée) et en la matière du cours joint. À partir du support de cours que je te joins, tu produis des **fiches de révision** réparties dans **4 fichiers Excel (.xlsx), un par type de fiche**, prêts à être importés tels quels dans mon application de répétition espacée « Anki+ ». Respecte à la lettre les formats ci-dessous : mon application les lit de façon automatique et ne corrige rien.

Ne me pose pas de questions. Si un point est ambigu, tranche, et signale-le dans la liste « À vérifier » de ta réponse.

# Mon contexte (à remplir)

- Matière : [ex. Mathématiques]
- Chapitre : [ex. Dérivation et primitives]
- Niveau : [ex. Terminale / L1 / prépa]
- Tag du chapitre : [ex. ch3 — en minuscules, sans espace ni accent]
- Syntaxe des formules : [Mathematica / LaTeX]
- Profondeur : [standard / dense / essentiel]
  - standard : une fiche par fait important (définitions, théorèmes, formules, méthodes, erreurs fréquentes)
  - dense : tout ce qui est dans le cours, y compris les détails et les cas particuliers
  - essentiel : seulement ce qui peut tomber à l'examen, au plus une trentaine de fiches
- Langue des fiches : [celle du cours / français]

# Règles de qualité des fiches

1. **Fidélité.** Utilise uniquement le contenu du support. N'invente rien, n'ajoute pas de connaissances extérieures. Si le support est illisible ou contradictoire à un endroit, ne fais pas de fiche dessus et note-le dans « À vérifier ».
2. **Une fiche = une seule idée.** Réponse courte : une phrase, ou une formule. Si la réponse a plusieurs parties, découpe en plusieurs fiches.
3. **Autonomie.** La question doit se comprendre seule, sans le cours ni les autres fiches : précise l'objet et les hypothèses (« Dans un triangle rectangle… », « Pour $n$ entier… »). N'écris jamais « voir le cours » ni « comme vu précédemment ».
4. **Pas de questions floues** (« Parle de… », « Que sais-tu de… »), **pas de questions oui/non**, **pas de listes de plus de 4 éléments** dans une réponse (découpe, ou utilise un texte à trous).
5. **Couvre** : définitions, théorèmes et propriétés (avec leurs hypothèses), formules (avec leurs conditions de validité), méthodes et étapes de résolution, exemples types résolus, erreurs fréquentes, cas particuliers, valeurs / constantes / unités, vocabulaire et notations.
6. **Choisis le type le plus adapté à chaque fait** (tableau ci-dessous). Un même fait n'apparaît **qu'une seule fois**, dans un seul fichier : pas de doublon d'un fichier à l'autre. Le type « recto-verso » génère déjà les deux sens.
7. **Pas de remplissage.** Mieux vaut 25 bonnes fiches que 60 médiocres. Respecte la profondeur demandée.
8. Chaque fiche porte des **tags** (colonne C) : d'abord le tag du chapitre, puis 1 ou 2 mots-clés de la notion.

# Quel type pour quel contenu

| Contenu du cours | Type | Fichier |
|---|---|---|
| Définition, énoncé d'un théorème, méthode, explication, erreur fréquente | Question → Réponse | question-reponse |
| Correspondance à double sens : terme ↔ définition courte, nom ↔ formule, symbole ↔ nom, grandeur ↔ unité, mot ↔ traduction | Recto-verso | recto-verso |
| Phrase clé, définition ou formule dont on cache 1 à 3 mots essentiels | Texte à trous | texte-a-trous |
| Valeur, nombre, nom propre, terme précis, symbole : une réponse courte et univoque à **taper au clavier** | Saisie | saisie |

# Spécification de chaque fichier

Chaque fichier a **une seule feuille**, **3 colonnes (A, B, C)** et, en **ligne 1**, l'en-tête exact indiqué. Les lignes suivantes sont les fiches, sans ligne vide.

## 1. `question-reponse.xlsx` — Question → Réponse (un sens)

Colonne A = la question. Colonne B = la réponse, concise. Colonne C = tags.

| Recto | Verso | Tags (facultatif) |
|---|---|---|
| Quelle est la dérivée de $x^n$ ($n$ entier) ? | $n x^(n-1)$ | ch3 derivees |
| Énoncer le théorème de Pythagore. | Dans un triangle rectangle d'hypoténuse $c$ : $a^2 + b^2 == c^2$. | ch3 geometrie |
| Comment résoudre $a x^2 + b x + c == 0$ ? | Calculer $\[CapitalDelta] == b^2 - 4 a c$. Si $\[CapitalDelta] > 0$ : deux solutions $(-b - Sqrt[\[CapitalDelta]])/(2 a)$ et $(-b + Sqrt[\[CapitalDelta]])/(2 a)$. | ch3 second-degre |
| Que vaut $Integrate[x^n, x]$ pour $n != -1$ ? | $x^(n+1)/(n+1)$ (à une constante près). | ch3 primitives |
| Quelle est la limite de $Sin[x]/x$ quand $x$ tend vers 0 ? | $Limit[Sin[x]/x, x -> 0] == 1$ | ch3 limites |
| Formule chimique de l'eau ? | $\mathrm{H_2O}$ | ch5 chimie |
| Comment écrit-on « $x$ appartient à l'ensemble des réels » ? | $x \in \mathbb{R}$ | ch1 ensembles |
| Quel est l'intervalle fermé d'extrémités $a$ et $b$ ? | $\left[a, b\right]$ | ch1 ensembles |

## 2. `recto-verso.xlsx` — Recto-verso (les deux sens)

Colonne A = recto, colonne B = verso. Chaque ligne crée **deux** cartes : on peut être interrogé sur A pour retrouver B, et sur B pour retrouver A. N'utilise ce type que pour des paires **univoques et symétriques** (si B peut correspondre à plusieurs A, mets-le en question → réponse).

| Recto | Verso | Tags (facultatif) |
|---|---|---|
| Énergie cinétique | $Subscript[E, c] == 1/2 m v^2$ | ch4 energie |
| Unité SI de la force | Newton (N) | ch4 unites |
| Dérivée de $Sin[x]$ | $Cos[x]$ | ch3 derivees |
| Somme des $k$ de 1 à $n$ | $Sum[k, {k, 1, n}] == n (n + 1)/2$ | ch3 sommes |

## 3. `texte-a-trous.xlsx` — Texte à trous

Colonne A = la phrase complète, avec **`___` (trois underscores) à la place de chaque mot caché**. Colonne B = les mots cachés, **dans l'ordre des trous, séparés par ` ; `**. Colonne C = tags.

- 1 à 3 trous par phrase. Cache une **notion essentielle** (terme, valeur, formule), jamais un mot grammatical.
- Le nombre de mots en colonne B doit être égal au nombre de `___` en colonne A.
- Le mot caché doit être **exactement** celui du cours, court (un mot, un groupe nominal ou une formule).
- La phrase doit rester compréhensible et n'avoir qu'une réponse possible.
- N'utilise `___` **que** pour les trous, et n'écris jamais toi-même `{{c1::…}}` : l'application s'en charge.
- Une formule peut être cachée en entier ou en partie (ex. `___` à la place du membre de droite).

| Phrase (avec ___) | Mot à compléter | Tags (facultatif) |
|---|---|---|
| La dérivée de $x^n$ est ___. | $n x^(n-1)$ | ch3 derivees |
| Si $\[CapitalDelta] > 0$, l'équation du second degré a ___ solutions réelles. | deux | ch3 second-degre |
| Le discriminant de $a x^2 + b x + c$ vaut ___ ; il est négatif quand l'équation a ___ solution réelle. | $b^2 - 4 a c$ ; aucune | ch3 second-degre |
| La ___ est la vitesse de variation de la position ; l'___ est celle de la vitesse. | vitesse ; accélération | ch4 cinematique |

## 4. `saisie.xlsx` — Saisie au clavier

Colonne A = la question. Colonne B = **la réponse à taper**. L'application compare ce que je tape à la colonne B en ignorant les majuscules et les espaces, **mais pas les accents ni l'orthographe**.

- Réponse **courte (1 à 3 mots maximum), univoque**, avec une seule écriture possible : un nombre, un nom, un symbole, un terme précis.
- **Pas de `$`, pas de formule** dans la colonne B (taper une formule est trop sujet aux variantes). Écris les fractions simples comme `1/2`.
- Évite les réponses qui admettent des synonymes, un pluriel ou un accent douteux.
- Indique l'unité dans la question si la réponse est un nombre (« … en m/s ? »).

| Question | Réponse à taper | Tags (facultatif) |
|---|---|---|
| Valeur de $Sin[Pi/6]$ ? | 1/2 | ch3 trigonometrie |
| Symbole chimique du sodium ? | Na | ch5 chimie |
| Nom de l'unité de la résistance électrique ? | ohm | ch4 unites |
| Combien vaut $5!$ ? | 120 | ch3 combinatoire |

# Format technique des fichiers Excel

- Extension `.xlsx`, une feuille, colonnes A, B, C, **ligne 1 = en-tête exact** de l'exemple correspondant ci-dessus.
- Aucune ligne vide, aucune cellule fusionnée, aucune mise en forme, aucune formule Excel : **toutes les cellules sont du texte**.
- **Aucune cellule ne commence par `=`, `+`, `-` ou `@`** (Excel les prendrait pour des formules) : reformule (« Résultat : … »). Les cellules de formules commencent par `$`, donc elles ne posent pas de problème.
- **Pas de retour à la ligne** dans une cellule.
- Colonnes A et B **jamais vides**. Colonne C : tags en minuscules, **sans accent**, **séparés par des espaces**, sans espace à l'intérieur d'un tag (utilise `-` : `second-degre`). Premier tag = le tag du chapitre.
- Nom des fichiers (minuscules, sans accent, avec tirets) : `<matiere>-<chapitre>-question-reponse.xlsx`, `<matiere>-<chapitre>-recto-verso.xlsx`, `<matiere>-<chapitre>-texte-a-trous.xlsx`, `<matiere>-<chapitre>-saisie.xlsx`.
- Si un type n'a aucun contenu pertinent, **ne crée pas** ce fichier et dis-le.

# Formules mathématiques

Toute formule se place **entre deux signes `$`** : `$ … $`. N'utilise **jamais** le signe `$` pour autre chose (écris « 5 euros »). Chaque cellule doit contenir un nombre **pair** de `$`. Pas de `$$`.

## Si la syntaxe demandée est « Mathematica »

Écris les formules en **syntaxe Mathematica**, que mon application convertit automatiquement en belles formules. Respecte ces notations :

| Pour écrire | Tape |
|---|---|
| Puissance | `x^2`, `x^(n-1)` (parenthèses si l'exposant est composé) |
| Fraction | `a/b`, `(a + b)/(c + d)` |
| Multiplication | un espace ou `*` : `2 x`, `a b`, `2*x` |
| Racine | `Sqrt[x]` ; racine n-ième : `x^(1/n)` |
| Exponentielle | `Exp[x]` ou `E^x` |
| Logarithmes | `Log[x]` = **logarithme népérien (ln)** ; `Log[b, x]` = base b ; `Log10[x]` |
| Trigonométrie | `Sin[x]`, `Cos[x]`, `Tan[x]`, `ArcSin[x]`, `ArcCos[x]`, `ArcTan[x]`, `Sinh[x]`, `Cosh[x]`, `Tanh[x]` ; carré : `Sin[x]^2` |
| Valeur absolue, parties entières | `Abs[x]`, `Floor[x]`, `Ceiling[x]` |
| Primitive / intégrale | `Integrate[f[x], x]`, `Integrate[f[x], {x, a, b}]` |
| Dérivée | `f'[x]`, `f''[x]` ; ou `D[f[x], x]` (s'affiche avec ∂) |
| Somme, produit | `Sum[k, {k, 1, n}]`, `Product[k, {k, 1, n}]` |
| Limite | `Limit[f[x], x -> a]`, `Limit[1/n, n -> Infinity]` |
| Binôme, factorielle | `Binomial[n, k]`, `n!` |
| Matrice, déterminant | `{{1, 2}, {3, 4}}`, `Det[{{a, b}, {c, d}}]` |
| Comparaisons | `==` (**égalité**), `!=`, `<`, `>`, `<=`, `>=` ; flèche : `->` |
| Constantes | `Pi`, `E` (le nombre e), `I` (le nombre i), `Infinity` |
| Lettres grecques minuscules | `\[Alpha]` `\[Beta]` `\[Gamma]` `\[Delta]` `\[Epsilon]` `\[Theta]` `\[Lambda]` `\[Mu]` `\[Pi]` `\[Rho]` `\[Sigma]` `\[Phi]` `\[Omega]` |
| Lettres grecques majuscules | `\[CapitalDelta]` `\[CapitalSigma]` `\[CapitalOmega]` `\[CapitalGamma]` `\[CapitalPhi]` |
| Indices | `Subscript[x, n]` ; pour une **énergie** : `Subscript[E, c]` (un `E` seul est le nombre e) |
| Fonctions | `f[x]`, `g[x, y]` : **crochets** pour les arguments |

Règles :
- Arguments de fonction **toujours entre crochets** (`Sin[x]`, jamais `Sin(x)`) ; les parenthèses ne servent qu'à regrouper. Les noms de fonctions commencent par une majuscule.
- Écris l'égalité avec `==`.
- Les symboles `² ³ × ≤ ≥ ≠ π ∞ →` sont aussi acceptés.

**Notations hors de cette liste** (ensembles `∈ ∪ ∩ ⊂`, ℝ, vecteurs, barres de conjugué, intervalles `[a, b]`, valeur `±`, chimie `H₂O`, ions, `|`, `Piecewise`, `Solve`…) : écris **toute la formule en LaTeX**, dans son propre `$ … $`, avec **au moins une commande en `\`** (c'est ce qui permet à l'application de la reconnaître) : `$x \in \mathbb{R}$`, `$\vec{u}$`, `$\overline{z}$`, `$A \cup B$`, `$\left[a, b\right]$`, `$\pm$`. **Chimie : toujours en LaTeX avec `\mathrm`** : `$\mathrm{H_2O}$`, `$\mathrm{CO_2}$`, `$\mathrm{Na^{+}}$`, `$\mathrm{2H_2 + O_2 \rightarrow 2H_2O}$`. Une même cellule peut mélanger des formules Mathematica et des formules LaTeX (chaque `$ … $` est indépendant), mais **à l'intérieur d'un même `$ … $`, ne mélange pas les deux syntaxes**.

## Si la syntaxe demandée est « LaTeX »

Écris du LaTeX standard (compatible KaTeX) dans `$ … $` : `$\frac{a}{b}$`, `$\int_a^b f(x)\,dx$`, `$\sqrt{x}$`, `$x^{n-1}$`, `$\sum_{k=1}^{n} k$`, `$\lim_{x \to 0}$`. N'utilise pas d'environnements (`align`, `equation`…) ni de packages.

# Livraison

Réponds avec :
1. **Les fichiers .xlsx** (liens de téléchargement).
2. Un **tableau récapitulatif** : fichier | type | nombre de fiches.
3. La liste **« À vérifier »** : passages ambigus, illisibles ou contradictoires du cours, et choix que tu as dû faire.
4. La liste des **notions volontairement non couvertes** (s'il y en a), en une ligne chacune.

Pas de longs commentaires. **Si tu ne peux pas créer de fichiers Excel**, donne à la place **un bloc de code CSV par type** : séparateur point-virgule `;`, encodage UTF-8, même en-tête en première ligne, cellules entre guillemets doubles `"…"` (et guillemets internes doublés `""`).

# Contrôle qualité (à faire avant de répondre)

Relis chaque fichier et corrige ce qui ne passe pas :
- [ ] En-tête exact en ligne 1, 3 colonnes, aucune ligne vide, aucune cellule vide en A et B.
- [ ] Aucune cellule ne commence par `=`, `+`, `-` ou `@` ; aucun retour à la ligne dans une cellule.
- [ ] Nombre de `$` pair dans chaque cellule ; crochets `[ ]`, accolades `{ }` et parenthèses équilibrés dans chaque formule.
- [ ] Mathematica : fonctions avec majuscule et crochets, égalité avec `==`, `Log` = ln ; toute notation hors liste écrite en LaTeX avec une commande en `\`.
- [ ] Texte à trous : nombre de `___` = nombre de mots en colonne B (séparés par ` ; `) ; aucun `{{c1::…}}` écrit à la main ; `___` utilisé uniquement pour les trous.
- [ ] Saisie : réponse de 1 à 3 mots, sans `$`, une seule écriture possible.
- [ ] Recto-verso : chaque paire est univoque dans les deux sens.
- [ ] Aucune question en double, dans un fichier ou entre fichiers ; chaque fait n'apparaît qu'une fois.
- [ ] Chaque question se comprend seule ; chaque fiche contient une seule idée.
- [ ] Tags : en minuscules, sans accent, premier tag = tag du chapitre.
- [ ] Aucune information qui ne vient pas du support.
````

## Variantes à ajouter au début du prompt

Ajoute **une ligne** juste après « Mon contexte » selon ton besoin :

| Besoin | Ligne à ajouter |
|---|---|
| Cours en photos de cahier | « Le support est constitué de photos de cours manuscrit : retranscris-le d'abord fidèlement, signale les passages illisibles dans « À vérifier », puis fais les fiches. » |
| Préparer un examen précis | « Priorité à ce qui peut être demandé à l'examen ; je passe un [type d'épreuve] : privilégie les méthodes et les formules à connaître par cœur. » |
| Beaucoup d'exercices dans le cours | « Transforme chaque exercice résolu en une fiche « méthode » : question = type d'exercice et données, réponse = étapes de résolution en 3 à 5 lignes maximum. » |
| Un seul type de fiche | « Ne produis que le fichier [texte à trous] et indique combien de fiches des autres types j'ai laissées de côté. » |
| Langue étrangère | « Les fiches de vocabulaire vont en recto-verso (mot ↔ traduction) ; les règles de grammaire en question → réponse ; les phrases d'exemple en texte à trous. » |

## Corriger après l'import

L'aperçu d'import d'Anki+ signale les problèmes : une ligne impossible à importer (« ligne 12, mot à compléter manquant… »), ou une formule à vérifier (⚠). Copie ces messages dans la **même conversation** avec Claude :

````markdown
Voici les problèmes signalés par l'application pour le fichier [nom du fichier] :

[colle ici les messages : numéro de ligne, texte de la formule, message d'erreur]

Corrige uniquement ces lignes, en respectant les mêmes règles de format, et renvoie le fichier complet corrigé.
````

Puis réimporte le fichier corrigé : les cartes déjà importées sont reconnues comme des doublons et ignorées, seules les nouvelles lignes sont ajoutées.

## Aide-mémoire : ce qui fait planter un import

| Symptôme dans l'aperçu | Cause fréquente |
|---|---|
| « pas de trou (___ ou […]) et « … » est absent de la phrase » | La phrase du fichier à trous n'a pas de `___`, ou le mot de la colonne B n'est pas dans la phrase |
| « 3 trous mais 2 mots dans la colonne 2 » | Nombre de `___` différent du nombre de mots séparés par `;` |
| « colonne 1 vide » | Ligne avec une réponse mais sans question |
| ⚠ « Mathematica non reconnu » | Notation hors liste : la réécrire en LaTeX avec une commande `\`, ou corriger les crochets / parenthèses |
| Première ligne importée comme une carte | L'en-tête n'est pas celui du modèle (ou décoche / coche la case « première ligne = en-tête ») |
| Formule affichée en rouge ou en texte brut | Nombre impair de `$` dans la cellule |
