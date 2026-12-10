# Déploiement — Vercel + Render

L'application est un seul serveur Node qui sert l'interface (`public/`) et l'API (`/api/v1`).
La base est un fichier SQLite : elle a besoin d'un **disque qui garde les données**. Render
fournit ce disque ; Vercel, qui ne garde pas de disque, sert seulement l'interface et
transmet les appels d'API à Render.

```
Navigateur → Vercel (fichiers de public/) → proxy /api → Render (API + SQLite sur disque)
```

Le service Render seul suffit : il sert aussi l'interface. Vercel est une façade publique
facultative, utile pour un nom de domaine et un cache de fichiers statiques.

## Prérequis

- Un dépôt Git avec ce code (GitHub, GitLab ou Bitbucket).
- Un compte Render et, si besoin, un compte Vercel.
- Un mot de passe fort pour le premier compte administrateur, créé après le déploiement.

## 1. Render — application et base

### Option A : Blueprint (fichier `render.yaml`)

1. Dans Render : **New → Blueprint**, choisir le dépôt.
2. Render lit `render.yaml` : service `inventaire-atos`, disque `/var/data` (1 Go),
   base `/var/data/inventaire.db`, `HOST=0.0.0.0`.
3. Renseigner `TRUSTED_ORIGINS` si un front Vercel est utilisé (voir section 2). Sinon,
   laisser vide.
4. **Apply** puis attendre la fin du déploiement.

### Option B : service manuel

1. **New → Web Service**, choisir le dépôt.
2. Runtime **Node**, build `npm ci --omit=dev`, start `npm start`.
3. Ajouter un disque : nom `inventaire-data`, montage `/var/data`, 1 Go.
4. Variables d'environnement :

| Variable | Valeur | Rôle |
| --- | --- | --- |
| `NODE_VERSION` | `22.12.0` | Node 22 minimum (module `node:sqlite`) |
| `HOST` | `0.0.0.0` | Render doit joindre le serveur depuis l'extérieur |
| `INVENTORY_B3_DB` | `/var/data/inventaire.db` | base gardée par le disque |
| `TRUSTED_ORIGINS` | `https://mon-front.vercel.app` | origines autorisées en plus de l'hôte (facultatif) |
| `COOKIE_SECURE` | `1` | force le cookie `Secure` (facultatif, détecté sinon) |

Le serveur lit `PORT` fourni par Render. Le contrôle de santé est `GET /health`.

5. Ouvrir l'URL du service, puis `/login` : l'application propose de **créer le compte
   administrateur**. Aucun mot de passe par défaut n'existe.

### Disque et sauvegarde

- Le disque Render n'est pas sauvegardé automatiquement. Télécharger
  `/var/data/inventaire.db` régulièrement (et arrêter le service avant une copie à chaud).
- Un seul service doit écrire la base. Ne pas mettre plusieurs instances derrière le même
  disque.
- Le plan gratuit Render ne propose pas de disque persistant : la base serait perdue à
  chaque redéploiement. Utiliser le plan Starter.

## 2. Vercel — interface publique (facultatif)

La configuration Vercel est dans `public/vercel.json` : c'est le dossier `public/` qui est
déployé comme racine du projet. Il n'y a pas de commande de build.

1. **Add New → Project**, choisir le même dépôt GitHub.
2. Framework : **Other**. Pas de commande de build. **Root Directory** : `public`.
3. Dans `public/vercel.json`, remplacer `https://inventaire-api.onrender.com` par l'URL
   réelle du service Render (deux `rewrites` : `/api/:path*` et `/health`). Le chemin
   `/login` est réécrit vers `/login.html`.
4. Déployer, puis ajouter le domaine Vercel dans `TRUSTED_ORIGINS` côté Render
   (ex. `https://inventaire-atos.vercel.app`) et redéployer Render.
5. Ouvrir le domaine Vercel : la connexion et les données passent par Render.

Déploiement par ligne de commande (session Vercel ouverte) :

```bash
npx vercel deploy public --prod --yes -p inventaire-atos --create-if-missing
```

État actuel : le projet `inventaire-atos` est déployé sur https://inventaire-atos.vercel.app.
Les pages statiques répondent (`/`, `/login`) mais l'API n'est pas encore en ligne :
`/health` et `/api/v1/*` renvoient la réponse d'un autre service à l'adresse
`inventaire-api.onrender.com`. La connexion ne marche donc pas avant l'étape 1 (Render),
puis la mise à jour de l'URL dans `public/vercel.json` et un nouveau déploiement.

Pourquoi `TRUSTED_ORIGINS` : l'API refuse toute écriture dont l'en-tête `origin` ne
correspond pas à l'hôte. Derrière le proxy Vercel, l'origine est le domaine Vercel ; cette
variable l'autorise explicitement.

Si la session ne tient pas sur le domaine Vercel (cookie refusé par le proxy), utiliser
directement l'URL Render : tout y fonctionne sans proxy.

## 3. Après le déploiement

- Se connecter et créer le compte administrateur.
- Créer les catégories, emplacements et modèles de kits, puis les équipements.
- Vérifier `GET /health` (réponse `{"ok":true}`) et une écriture (création d'une fiche).
- Mettre en place une copie régulière du fichier SQLite.

## Limites connues en production

- SQLite sur disque réseau : une seule instance, pas de montée en charge horizontale.
- Pas de sauvegarde automatique : la copie du fichier est à la charge de l'exploitant.
- Pas de HTTPS géré par l'application : Render et Vercel le fournissent devant elle.
- La première requête après une longue veille peut être lente (démarrage du service).
