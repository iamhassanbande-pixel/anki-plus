# Anki+

Répétition espacée (FSRS) pour les maths et les sciences : cartes LaTeX/Mathematica, trous, import Excel, session du jour chronométrée, entraînement par dossier, examens, statistiques. Fonctionne **hors ligne** (PWA) ; un petit serveur Cloudflare (Worker + base D1) sert seulement à synchroniser les appareils (voir [`SYNC.md`](SYNC.md)).

## Régularité

- **Série 🔥** et **objectif hebdomadaire** (par défaut 5 jours sur 7) sur l'accueil.
- **« Pas d'énergie ? Juste 3 min »** : mini-session qui compte pour la série et la journée (révisions dues d'abord).
- **Coût d'un jour sauté** : nombre de cartes qui seront dues demain si tu ne révises pas aujourd'hui.
- **Alerte de synchro** : bandeau sur l'accueil si la synchro échoue depuis 2 jours ou plus (serveur en panne, erreur répétée…).

Durée de la session, mini-session et objectif se règlent dans ⚙️ Réglages.

## Développement

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # tests unitaires (Vitest)
npm run typecheck  # génère les types Next puis tsc
npm run lint
npm run build
```

Le projet utilise une version récente de Next.js : lire `node_modules/next/dist/docs/` avant de toucher aux conventions de Next (voir `AGENTS.md`).

## Déploiement

Cloudflare (Workers Builds) : chaque fusion dans `main` construit et déploie le site sur <https://anki-plus.vinvest.win>. Base et mot de passe : [`SYNC.md`](SYNC.md).

**Le site ne se met pas à jour ?** Réglages → « Version de l'app » compare la version de l'appareil à celle en ligne (`/version.json`). Si « En ligne » ne change pas après une fusion sur `main`, regarder le journal de construction (Cloudflare → `anki-plus` → *Deployments*).
