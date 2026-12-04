# Anki+

Répétition espacée (FSRS) pour les maths et les sciences : cartes LaTeX/Mathematica, trous, import Excel, session du jour chronométrée, entraînement par dossier, examens, statistiques. Fonctionne **hors ligne** (PWA) ; Supabase sert seulement à synchroniser les appareils (voir [`SUPABASE.md`](SUPABASE.md)).

## Régularité

- **Série 🔥** et **objectif hebdomadaire** (par défaut 5 jours sur 7) sur l'accueil.
- **« Pas d'énergie ? Juste 3 min »** : mini-session qui compte pour la série et la journée (révisions dues d'abord).
- **Coût d'un jour sauté** : nombre de cartes qui seront dues demain si tu ne révises pas aujourd'hui.
- **Alerte de synchro** : bandeau sur l'accueil si la synchro échoue depuis 2 jours ou plus (projet Supabase en pause, session expirée…).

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

Vercel, déploiement automatique à chaque `git push` sur `main`. Variables d'environnement et réglages Supabase : [`SUPABASE.md`](SUPABASE.md).

**Le site ne se met pas à jour ?** Réglages → « Version de l'app » compare la version de l'appareil à celle en ligne (`/version.json`). Si « En ligne » ne change pas après une fusion sur `main`, c'est que Vercel n'a pas déployé :

- Sur l'offre **Hobby**, Vercel bloque les déploiements d'un dépôt **privé** dont l'auteur du commit n'est pas le propriétaire du projet (« Bloqué » dans l'onglet Deployments). Un dépôt public n'a pas cette limite.
- Un déploiement manqué ne se rattrape pas tout seul : il faut un nouveau commit sur `main`, ou un *Deploy Hook* (Vercel → Settings → Git → Deploy Hooks).
