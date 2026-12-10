# Inventaire — Atos Africa / ANID

Application autonome de **stock du matériel, des kits et des consommables** : base SQLite,
API JSON et interface web. Node natif ; l'interface n'utilise aucune bibliothèque externe.

Le modèle reprend le contexte du projet e-ID Togo : l'ANID (Agence Nationale
d'Identification) pilote l'identification biométrique, mise en œuvre par le consortium
Atos–IDEMIA. Les kits d'identification biométrique déployés sur les sites d'enregistrement
comprennent un ordinateur, un lecteur d'empreintes digitales, un capteur d'iris, une
imprimante avec scanner, des trépieds, des lumières et des tableaux blancs.

## Démarrage

```bash
npm run dev      # http://127.0.0.1:3210
```

| Commande | Rôle |
| --- | --- |
| `npm run dev` / `npm start` | démarre le serveur (port 3210, sur 127.0.0.1) |
| `node scripts/b4-seed.mjs` | crée la base de démonstration `.data/b4-recette.db` |
| `npm test` | base + bot, puis 30 contrôles HTTP, sur base temporaire |

La base par défaut est `.data/inventaire-b3.db`. Un autre fichier se donne avec la variable
d'environnement `INVENTORY_B3_DB` :

```bash
INVENTORY_B3_DB=.data/b4-recette.db npm start
```

## Connexion

Au premier lancement, `/login` propose de **créer le compte administrateur** : aucun mot de passe
par défaut n'est livré. Les mots de passe sont hachés en **scrypt** (sel inclus) et les sessions
durent 7 jours dans un cookie `HttpOnly` + `SameSite=Strict`. Huit échecs en 5 minutes bloquent
temporairement la connexion. Le bouton de déconnexion est en bas de la barre latérale.

Les rôles sont `ADMINISTRATEUR`, `GESTIONNAIRE`, `MAGASINIER`, `TECHNICIEN` et `LECTEUR`.
Chaque rôle a des droits de lecture et d'écriture par module, appliqués côté serveur.

## Écrans

Le menu ne montre que les écrans de stock :

| Écran | Contenu |
| --- | --- |
| **Tableau de bord** | 4 cartes-liens (équipements, en stock, défectueux, kits à compléter), tableau des défectueux par catégorie, tableau des kits incomplets (présents / attendus, manquants) |
| **Équipements** | liste filtrable (recherche, catégorie, emplacement, statut, présence, état, case « Défectueux ») ; fiche détaillée avec les caractéristiques techniques, les mouvements et le journal d'audit |
| **Kits** | kits déployés, composition attendue par catégorie, éléments manquants, équipements rattachés |
| **Modèles de kits** | nomenclature par version : une ligne par catégorie attendue et quantité requise |
| **Catégories & emplacements** | référentiels du matériel (catégories, sites, magasins) |
| **Consommables** | stocks non sérialisés, seuil d'alerte, entrées, sorties et ajustements tracés |
| **Utilisateurs** | comptes, rôles, statut et matrice des permissions (réservé à l'administrateur) |

### Équipements

Chaque fiche enregistre la référence, le nom, la catégorie, la marque, le modèle, le
**numéro de série**, l'emplacement, l'état physique, la présence, le statut de gestion et les
notes.

Les caractéristiques techniques sont quatre colonnes de la table `equipments` :

| Champ | Colonne | Exemple |
| --- | --- | --- |
| Processeur | `cpu` | `Intel Core i5-1235U` |
| Mémoire (RAM) | `ram` | `16 Go` |
| Stockage | `storage` | `SSD 512 Go` |
| Ports USB | `usb_ports` | `4` |

Elles se saisissent dans le formulaire et s'affichent sur la fiche. Les bases existantes sont
migrées au démarrage : les colonnes manquantes sont ajoutées sans perte de données.

Un équipement est **défectueux** quand son état physique vaut `A_REPARER` ou `HORS_SERVICE`.
Le filtre `#/equipments?defectueux=1` et la carte du tableau de bord utilisent la même règle.

Depuis la fiche, l'administrateur ou le gestionnaire peut **retirer** un équipement (statut
`RETIRE`, motif obligatoire) ou le **supprimer définitivement**.

## Suppression définitive

La suppression efface la fiche, ses mouvements d'actif et son historique de rattachement aux
kits. Elle est refusée avec un message clair (409, pas 500) dans ces cas :

- l'équipement est encore dans un kit, ou l'équipement est affecté ;
- l'équipement figure dans un manifeste, une réception, un retour, une résolution, un litige,
  une maintenance ou un inventaire.

Dans ces cas, il faut d'abord le détacher ou le retirer du parc. La suppression reste tracée
dans le journal d'audit.

## Kits incomplets

Un kit est incomplet quand il manque un élément attendu par son modèle. Le calcul compare,
catégorie par catégorie, les équipements rattachés au kit et la quantité requise par le modèle.
Il ne se fait pas par simple différence de quantités totales.

## Base de données

Fichier SQLite en mode WAL, clés étrangères actives. Le schéma de référence est
`docs/architecture/schema.cible.proposition.sql`.

| Table | Contenu |
| --- | --- |
| `equipments` | matériel sérialisé, dont `serial`, `cpu`, `ram`, `storage`, `usb_ports` |
| `categories`, `locations` | référentiels |
| `kit_models`, `kit_model_lines` | modèles de kits et quantités attendues par catégorie |
| `kits`, `kit_equipments` | kits déployés et rattachement des équipements |
| `asset_movements` | mouvements physiques du matériel |
| `consumables`, `consumable_movements` | stocks non sérialisés et leurs mouvements |
| `users`, `sessions`, `roles`, `role_permissions` | comptes et droits |
| `audit_log` | journal des créations, modifications et suppressions |

## API

API JSON sous `/api/v1` : `equipments`, `categories`, `locations`, `kits`, `kit-models`,
`consumables`, `users`, `reports` (`/reports/parc`, `/reports/equipements-defectueux`,
`/reports/kits-incomplets`).

Toute écriture exige un en-tête `origin` égal à l'hôte du serveur ; sinon la réponse est
`403 Origine non autorisée`. Les erreurs métier renvoient un code JSON
(`VALIDATION_FAILED`, `CONFLICT`, `RULE_VIOLATION`, `NOT_FOUND`) avec un message en français.

## Tests

`npm test` lance les contrôles de la base et du bot, puis 30 contrôles HTTP, sur une base
temporaire : la base réelle n'est pas touchée. D'autres suites existent :
`npm run test:b3`, `test:b3-2` à `test:b3-6`, `test:b4`, `test:b4-5`, `test:security`.

## Données de démonstration

`node scripts/b4-seed.mjs` écrit `.data/b4-recette.db` (jamais la base réelle) : matériel
informatique, kits, affectations, retours, litiges et manifestes, avec des comptes de recette.
Le mot de passe de ces comptes est affiché par le script. `scripts/b4-5-seed-extra.mjs` ajoute
des données complémentaires sur cette même base. Les quantités, dates et mouvements sont fictifs.

## Déploiement

Le serveur sert l'interface et l'API ; la base SQLite a besoin d'un disque persistant.
Cible : **Render** pour l'application et la base, **Vercel** en façade publique facultative.
Les fichiers `render.yaml` et `public/vercel.json` sont prêts ; le mode pas à pas est dans
[`docs/deployment/DEPLOIEMENT.md`](docs/deployment/DEPLOIEMENT.md). Le dépôt GitHub privé
est `gnanlestephen/inventaire-atos`. L'interface est déployée sur
https://inventaire-atos.vercel.app ; l'API Render reste à créer.

| Variable | Rôle |
| --- | --- |
| `PORT` | port d'écoute (Render le fournit) |
| `HOST` | interface d'écoute ; `0.0.0.0` sur Render, `127.0.0.1` par défaut |
| `INVENTORY_B3_DB` | chemin du fichier SQLite (`/var/data/inventaire.db` sur Render) |
| `TRUSTED_ORIGINS` | origines autorisées en plus de l'hôte, séparées par des virgules |
| `COOKIE_SECURE` | `1` force le cookie de session en `Secure` |

## Limites connues

- **Composition ≠ stock** : la nomenclature décrit ce que contient un kit ; elle ne décrémente
  pas automatiquement le stock lors du montage.
- Un seul niveau d'administration pratique ; le serveur écoute sur `127.0.0.1` (à mettre
  derrière HTTPS pour un accès distant).
- Pas de photos, pièces jointes, codes-barres/QR, import CSV.
- Suppression définitive seulement pour un équipement sans document lié ; pas de sauvegarde
  automatique du fichier SQLite.

## Identité visuelle

`public/logo.svg` et `public/favicon.svg` : marque provisoire (dégradé bleu, motif de stock).
Palette : navy `#001028`, bleu `#0B5CFF`, cyan `#00C8FF`.
Pour utiliser le logo officiel Atos, remplacer ces deux fichiers sans les renommer.

## Sources

- ANID — Agence Nationale d'Identification, présentation et communiqué POC e-ID
  (`anid.gouv.tg`), composition des kits d'identification biométrique.
- République Togolaise — identification biométrique confiée à Atos et IDEMIA (1er juin 2023).
- IDEMIA — communiqué sur le système national eID du Togo (MOSIP, WURI, kits d'enrôlement).
