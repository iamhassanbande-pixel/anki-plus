# Synchronisation avec Supabase

Anki+ marche **sans réseau** : chaque appareil garde sa base complète. Supabase sert uniquement à relayer les changements entre appareils (PC ↔ iPhone) et à garder une copie en ligne.

## Mise en route (≈ 10 minutes)

1. **Crée un projet** gratuit sur [supabase.com](https://supabase.com) (région proche, par exemple Paris/Francfort).
2. **Crée la table** : *SQL Editor* → *New query* → colle tout le contenu de [`supabase/schema.sql`](supabase/schema.sql) → *Run*. (Sans erreur, c'est fait ; le script peut être relancé sans risque.)
3. **Récupère les clés** : *Project Settings → API* : l'**URL du projet** et la clé **anon public**.
4. **Renseigne-les** dans un fichier `.env.local` à la racine du projet (modèle : `.env.example`) :
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
   Relance `npm run dev`. Sur Vercel : *Settings → Environment Variables*, mêmes deux noms, puis redéploie.
5. Dans l'app, ouvre ☁️ (accueil) → **Créer le compte** (email + mot de passe de ton choix). Si Supabase demande une confirmation, clique sur le lien reçu par mail, puis **Se connecter**.
6. Sur l'autre appareil : ☁️ → **Se connecter** avec les mêmes identifiants. Tout arrive en quelques secondes.
7. (Recommandé) Une fois ton compte créé : *Authentication → Sign In / Providers → Email* → désactive **Allow new users to sign up**. Plus personne d'autre ne pourra créer de compte sur ton projet.

> Pour éviter l'étape de confirmation par mail : *Authentication → Sign In / Providers → Email → Confirm email* désactivé.

La clé « anon » est **publique par conception** (elle finit dans le code de la page). Elle ne donne accès à rien sans compte connecté, et la table est protégée par des règles de sécurité (RLS) : chacun ne voit que ses lignes.

## Comment ça marche

- **Identifiants UUID** : chaque paquet, note, carte… a un identifiant unique créé sur l'appareil, donc deux appareils ne se marchent jamais dessus.
- **Suivi automatique** : toute modification locale est marquée « à envoyer » ; toute suppression laisse une trace (*tombstone*) pour la répercuter.
- **Synchro** (automatique) : au lancement, au retour sur l'app, quand le réseau revient, 4 s après une modification, et chaque minute. On **reçoit** d'abord (ce qui a un numéro `seq` plus grand que le curseur local), puis on **envoie**.
- **Conflits** : sur un même enregistrement, la modification la **plus récente** gagne (horloge de l'appareil, vérifiée aussi côté serveur). L'**historique de révisions** n'est jamais modifié : les deux appareils fusionnent leurs révisions sans perte.
- **Hors ligne** : tout reste sur l'appareil et part au retour du réseau. Le badge ☁️ de l'accueil indique l'état et le nombre de modifications en attente.
- **Premier lancement de cette version** : l'ancienne base locale (identifiants numériques) est recopiée automatiquement avec des UUID. L'ancienne copie n'est pas supprimée.

## Déploiement (Vercel)

1. Le code est sur GitHub (dépôt privé) ; chaque `git push` sur `main` redéploie automatiquement.
2. Variables d'environnement du projet Vercel (*Settings → Environment Variables*, cocher Production, Preview et Development) :
   `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` (clé **publishable** uniquement, jamais la clé secrète).
   Ces valeurs sont lues **à la construction** du site : après les avoir ajoutées ou modifiées, il faut redéployer (*Deployments → ⋯ → Redeploy*).
3. Dans Supabase (*Authentication → URL Configuration*) : **Site URL** = l'adresse Vercel, et l'ajouter aussi aux **Redirect URLs**.
4. iPhone : ouvrir l'adresse dans Safari → Partager → *Sur l'écran d'accueil*.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| « La table « records » n'existe pas » | `supabase/schema.sql` n'a pas été exécuté |
| « Email ou mot de passe incorrect » | compte pas créé, ou email non confirmé |
| « Session expirée ou accès refusé » | reconnecte-toi (☁️ → Se déconnecter / Se connecter) |
| Badge gris « hors ligne » | pas de réseau, ou projet Supabase en pause (plan gratuit après 7 jours d'inactivité : le relancer depuis le tableau de bord) |

Bouton **Vérifier la configuration** dans ☁️ : teste la session et la présence de la table.

## Sauvegardes

La synchro n'est pas une sauvegarde (une suppression se propage). Garde l'export JSON de la page *Données* de temps en temps. Restaurer une sauvegarde remplace tout, **y compris sur le serveur** (la restauration se propage aux autres appareils).
