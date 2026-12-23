# Synchronisation (Cloudflare D1)

Anki+ marche **sans réseau** : chaque appareil garde sa base complète. Le serveur sert uniquement à relayer les changements entre appareils (PC ↔ iPhone) et à garder une copie en ligne.

## Les pièces

| Pièce | Rôle |
|---|---|
| `worker/index.ts` | Le Worker Cloudflare : `/api/login`, `/api/logout`, `/api/records` ; sert aussi le site statique |
| Base D1 `anki-plus` | Une seule table `records` (`migrations/`) |
| Secrets `APP_EMAIL`, `APP_PASSWORD` | Les identifiants de connexion, enregistrés dans Cloudflare, jamais dans le code |
| `src/lib/sync.ts`, `sync-client.ts` | Le moteur dans l'app et son branchement sur le serveur |

## Mise en route

1. Fusionner dans `main` : Cloudflare construit et déploie tout seul.
2. Tableau de bord Cloudflare → *Workers & Pages* → `anki-plus` → *Settings* → **Variables and Secrets** (la section du Worker, **pas** celle de la partie *Build* : les variables de construction ne sont pas lues par le site) → *Add* : deux entrées de type **Secret**, `APP_EMAIL` et `APP_PASSWORD`, puis *Deploy*.
3. Dans l'app, sur chaque appareil : ☁️ → email et mot de passe → **Se connecter**.

Changer `APP_PASSWORD` déconnecte tous les appareils. Il n'y a **pas de limite au nombre d'essais** (choix assumé pour un site personnel) : seule la longueur du mot de passe protège les données.

## Comment ça marche

- **Identifiants UUID** : deux appareils ne se marchent jamais dessus.
- **Suivi automatique** : toute modification locale est marquée « à envoyer » ; toute suppression laisse une trace.
- **Synchro** : au lancement, au retour sur l'app, quand le réseau revient, 4 s après une modification, et chaque minute. On reçoit d'abord, puis on envoie.
- **Conflits** : sur un même enregistrement, la modification la plus récente gagne. L'historique de révisions se fusionne sans perte.
- **Adresse** : les adresses `*.workers.dev` renvoient vers `CANONICAL_HOST` (`wrangler.jsonc`).

## Développement

```bash
STATIC_EXPORT=1 npm run build
npx wrangler d1 migrations apply anki-plus --local
npx wrangler dev --var APP_EMAIL:moi@exemple.fr --var APP_PASSWORD:essai      # http://localhost:8787
```

`npm run dev` seul n'a pas de serveur de synchro (le reste de l'app fonctionne).

**Changer le schéma** : ajouter un fichier dans `migrations/`, puis `npx wrangler d1 migrations apply anki-plus --remote` **avant** de fusionner (le déploiement automatique ne l'applique pas).

## Sauvegardes

La synchro n'est pas une sauvegarde (une suppression se propage). Garder l'export JSON de la page *Données*. D1 permet aussi de revenir à un état antérieur de la base (*Time Travel*, 7 jours en offre gratuite).
