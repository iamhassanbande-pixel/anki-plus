# DESIGN.md — Anki+

Direction visuelle : **Ardoise** (bleu-gris profond, accent turquoise, formes arrondies, ombres douces). Choisie par le propriétaire parmi trois propositions (« Direction 3 »). Application personnelle de répétition espacée, utilisée surtout sur iPhone, interface en français.

Avant de créer ou de modifier de l'interface, lis ce fichier. Le code visuel vit dans `src/app/globals.css` (variables) et `src/components/Icon.tsx` (icônes).

Légende : *Dit* = formulé par le propriétaire (sa demande initiale, entre guillemets). *Déduit* = raison que je propose à partir de ce qui a été mesuré pendant la refonte ; à confirmer ou corriger.

## Principe général

- **L'interface change, jamais le comportement.** FSRS, synchronisation Supabase, stockage local, raccourcis clavier et textes français restent tels quels, sauf nécessité visuelle.
  Why (dit) : « sans changer le comportement ».
- **Plus fin, plus calme, plus cohérent.** Chaque écran sort du même jeu de variables ; aucune valeur visuelle n'est inventée localement.
  Why (dit) : « plus fine, plus calme, plus cohérente et plus agréable ».

## Couleur

- **Toute couleur passe par un jeton de `globals.css` : `bg-card`, `bg-raised`, `text-muted`, `text-accent`, `bg-ok`/`warn`/`bad`/`info`, `bg-rate-again|hard|good|easy`.** Jamais d'hexadécimal ni de palette Tailwind brute (`bg-red-500`) dans un composant. Exception : le fond blanc du canevas de compression d'image (`src/lib/images.ts`).
  Why (déduit) : le mode sombre et le mode clair se règlent en un seul endroit ; une couleur en dur reste fausse dans l'un des deux.
- **Texte posé sur une couleur pleine : `text-on-solid` (états, accent) ou `text-on-rate` (boutons de notation).**
  Why (déduit) : en sombre les couleurs pleines sont claires, le texte doit devenir foncé ; le contraste mesuré dépasse 4,5:1 dans les deux thèmes.
- **Couleur d'état et couleur de notation sont deux familles distinctes.** `ok/warn/bad` disent un état (synchro, alerte, réussite) ; `rate-*` ne sert qu'aux quatre boutons de notation et à leurs indicateurs. Ne jamais prendre `rate-good` pour dire « terminé ».
  Why (déduit) : une substitution automatique a un jour transformé des pastilles d'état en couleurs de notation ; les deux familles ont des teintes proches mais des sens différents.
- **Le contraste se vérifie, il ne se juge pas à l'œil.** Texte ≥ 4,5:1, grands titres et icônes ≥ 3:1, clair et sombre. En clair, `ok`, `warn`, `bad` et `rate-hard` sont volontairement foncés (`#0a6847`, `#8f4a04`, `#ab2830`, `#9a5206`).
  Why (dit) : contrôle d'accessibilité demandé (« contraste »).
- **Le mode sombre suit le système (`prefers-color-scheme`), pas de réglage manuel.**

## Surfaces

- **Cartes et listes : classe `.surface`** (`rounded-xl border border-border bg-card shadow-card`). La carte du jour et les cartes de révision ajoutent `rounded-3xl`/`rounded-2xl bg-linear-to-br from-card to-raised`.
  Why (déduit) : une seule définition de « surface » évite que les écrans divergent.
- **Ombres : `shadow-card` (repos) et `shadow-float` (au-dessus du reste). Jamais colorées.**
  Why (déduit) : en sombre, les ombres noires profondes + un liseré clair en haut suffisent à séparer ; une ombre colorée salit le fond.
- **Rayons : `rounded-lg` champs et puces, `rounded-xl` boutons et listes, `rounded-2xl`/`3xl` cartes mises en avant.** Pas d'autre valeur.

## Typographie

- **Polices du système uniquement** (`system-ui, -apple-system, "SF Pro Text"…`). Aucune police téléchargée, aucun appel à un service externe (`next/font/google` exclu).
  Why (dit) : « police du système ou auto-hébergée, aucun appel externe », l'application doit rester utilisable hors-ligne.
- **Échelle : `text-display` (grand chiffre), `text-title` (titre d'écran, avec `font-bold`), `text-headline` (titre de carte), `text-base`, `text-footnote`/`text-sm`.** Ne pas descendre sous 11 px (`text-[0.6875rem]`, libellés de la barre de navigation).
- **Tout chiffre qui change utilise `tabular-nums`** (compteurs, durées, intervalles de notation, séries).
  Why (déduit) : les chiffres de largeur variable font bouger le texte voisin quand la valeur change.
- **Champs de saisie à 16 px minimum** (règle globale dans `globals.css`).
  Why (déduit) : en dessous, iOS zoome la page au focus.

## Espacement et mise en page

- **Cibles tactiles : 44 px minimum de haut et de large pour tout contrôle principal** (`min-h-11`, `size-11`). Les étiquettes `#tag` posées dans une ligne de texte peuvent descendre à 24 px (minimum WCAG 2.2 AA). Un contrôle plus petit visuellement prend son 44 px par padding, pas par taille d'icône.
  Why (dit) : contrôle d'accessibilité demandé (« cibles tactiles »), usage principal au pouce sur iPhone.
- **Un nom sans espace ne doit jamais élargir la page** : `overflow-wrap: anywhere` est posé sur `body`. Les noms de dossier longs se coupent avec `line-clamp-2` ou `truncate` selon la place ; une formule large passe à la ligne (aux opérateurs et aux relations, règle `.katex-display` de `globals.css`) ; la carte de révision ne défile pas horizontalement, le geste de glissement l'occupe.
  Why (dit) : « noms de dossiers très longs, formules larges » ; mesuré : un nom de 100 caractères sans espace portait la page à 690 px sur un écran de 390 px.
- **Un bloc qui dépend d'une lecture locale (IndexedDB, `navigator.storage`) n'apparaît pas après coup.** La page lit tout en une requête, ou affiche « Chargement… » jusqu'à ce que tout soit là. Aucun bandeau ne s'insère au-dessus de contenu déjà affiché.
  Why (dit) : contrôle `fix-layout-shift`. Mesuré en réseau lent : décalage cumulé 0,107 → 0 sur l'accueil, 0,27 → 0 sur Données.
- **Plein écran : `dvh`, marges de sécurité (`env(safe-area-inset-*)`), `themeColor` clair et sombre** (voir `layout.tsx`). L'écran de révision libère le bas (pas de barre de navigation).
- **Listes et nombres : toujours testés au pire cas** : 1 carte / des milliers, nom d'un caractère / de 100, dossier vide, série de 400 jours, CJK et emoji. Les milliers du graphique « Révisions à venir » s'écrivent « 1,3k ».
  Why (dit) : contrôle `break-ui` demandé (« listes vides, gros nombres »).

## Mouvement

- **Les gestes fréquents sont instantanés** : noter une carte, révéler la réponse n'ont aucune animation d'entrée ou de sortie. Seuls le retour au toucher (100 ms) et le retour de la carte glissée (180 ms, ease-out) existent.
  Why (dit) : « les actions fréquentes (noter une carte, révéler une réponse) doivent rester instantanées ».
- **Seules `transform`, `opacity` (et `filter` sur les boutons) s'animent. Jamais `transition-all`.** Courbe d'entrée/sortie `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`), durées `--dur-press` 100 ms et `--dur-ui` 200 ms, rien au-delà de 300 ms. Une barre de progression grandit par `scaleX`, pas par `width`.
  Why (déduit) : seules ces propriétés restent fluides sans recalcul de mise en page ; mesuré, l'ancienne barre animée en `width` et le retour de carte à courbe générique ont été corrigés.
- **Le survol n'existe que pour un pointeur précis** : `@media (hover: hover) and (pointer: fine)`.
  Why (déduit) : sur écran tactile, un survol reste « collé » après le toucher.
- **`prefers-reduced-motion` est respecté globalement** (bloc en fin de `globals.css`) : durées à 0,01 ms, pas de zoom au toucher, pas de confettis. Toute nouvelle animation Tailwind utilise `motion-safe:`.
  Why (dit) : « respecte `prefers-reduced-motion` ».
- **Mouvement décoratif : seulement en fin de session** (confettis, `pop-in`, rares) ; jamais sur un écran qu'on ouvre tous les jours.

## Interaction

- **Icônes : toujours le composant `<Icon name=… />`** (trait 1,75, `currentColor`, décoratives). Jamais d'emoji comme icône d'interface ; le libellé est porté par le bouton ou le lien (`aria-label` quand il n'y a que l'icône).
  Why (déduit) : le rendu des emoji change selon l'appareil ; le trait suit la couleur du thème.
- **Boutons : classe `.btn`** (+ `bg-accent`, `bg-ok`… ; secondaire : `btn-quiet`). Le texte d'un bouton n'est pas sélectionnable (appui long) ; `touch-action: manipulation`, pas de surbrillance de toucher.
- **Le focus clavier reste visible** (`:focus-visible`, contour accent 2 px). Ne jamais écrire `outline-none` sans le remplacer, sauf `.field` qui a son propre anneau.
- **Navigation basse flottante, masquée pendant la révision ; l'onglet actif porte `aria-current="page"`.**

## Indicateurs de performance

- **Un indicateur chiffré n'apparaît qu'avec son incertitude ou son effectif.** Taux de réussite : intervalle de Wilson à 95 % ; mesures du modèle : nombre de réponses affiché. Sous le seuil (`MIN_FOR_QUALITY` = 200 réponses, `MIN_FOR_COMPARISON` = 30), on écrit « pas encore assez de réponses » avec une barre de progression, jamais un chiffre trompeur.
  Why (dit) : « des indicateurs fiables ».
- **Les cartes de contrôle (`probe`) servent à mesurer, pas à planifier.** Elles sont exclues de la rétention réelle (sinon elle serait biaisée) et annoncées à l'écran (« Contrôle : … »). Réglable (0 à 10 par session) dans les Réglages.
- **Les notes d'examen sont le seul juge du progrès réel.** La page Examens rapproche la préparation (révisions des 30 jours avant) des notes, en le disant : sous 10 notes, ce sont des repères, pas des preuves.

## Contrôle avant de rendre une modification d'interface

1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` et `STATIC_EXPORT=1 npm run build` passent.
2. Captures à 390 px, clair et sombre, de l'écran modifié ; pas de défilement horizontal (`scrollWidth` = largeur de la fenêtre).
3. Cas extrêmes de la section « Espacement » ci-dessus.
4. Aucun contrôle sous 44 px, aucun décalage à l'affichage (réseau lent, cache désactivé).

## Limites connues

- Chargement des polices KaTeX (embarquées, locales) : un petit décalage (≈ 0,02 mesuré sur la liste des cartes en réseau lent et CPU ralenti) quand une formule change de police après le premier affichage. Inhérent au rendu des formules ; non corrigé.
- Cases à cocher des réglages (28 px) : plus petites que 44 px ; la ligne entière n'est pas encore cliquable.
