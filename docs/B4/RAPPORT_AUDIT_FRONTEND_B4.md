# B4 — Rapport d'audit initial du frontend

Date : 9 décembre 2026 · Périmètre : interface utilisateur ATOS INVENTORY.

## 1. Méthode

Lecture de :

- `public/index.html` (632 lignes), `public/app.js` (1 552 lignes), `public/styles.css` (1 609 lignes) ;
- `public/login.html`, `public/login.js`, `public/login.css` ;
- `src/server.mjs` (ancien serveur) et `src/backend/server.mjs` (serveur B3, 1 091 lignes) ;
- `prototype/atos-inventory-prototype.html` (2 080 lignes, maquette validée) ;
- les services `src/backend/*.mjs`, `roles.mjs`, `reports.mjs` et les matrices B3.1 à B3.6.

## 2. Constats

### 2.1 Le frontend existant ne parle pas au backend B3

`public/app.js` appelle des routes de l'ancien serveur (`/api/items`, `/api/auth/state`, `/api/export.csv`) et non `/api/v1/*`. Il affiche un assistant de démonstration et des données de démonstration. Il ne connaît ni les équipements sérialisés, ni les kits, ni les manifestes, ni les permissions B3.

Conclusion : l'interface existante ne peut pas être branchée par simple réglage. Ses composants visuels (barre latérale, cartes, tableaux, tiroir) restent réutilisables comme base de style.

### 2.2 Le serveur B3 ne servait aucun fichier

`src/backend/server.mjs` ne répondait que sur `/api/v1/*` et `/health` en JSON. Aucun fichier statique n'était servi. La base par défaut est `.data/inventaire-b3.db`, distincte de `.data/inventaire.db`.

Correction B4 : ajout d'un service statique `public/` (types MIME, `no-store` pour le HTML, protection contre la traversée de répertoire, HEAD).

### 2.3 Le prototype est une maquette, pas une spécification

Le prototype contient 25 écrans et des actions simulées : export PDF/XLSX, recherche globale, notifications, fournisseurs, contrats, salariés, licences, code-barres. Ces fonctions n'existent pas dans l'API B3. Elles ne sont pas reprises.

Les décisions métier validées (B3.3–B3.6) priment : trois axes indépendants, manifeste scellé immuable, clôture d'affectation bloquée sans preuve, réforme après détachement, aucun seuil ni réservation inventés.

### 2.4 Direction visuelle

La maquette fournie par le demandeur (barre latérale blanche, accent bleu, tuiles d'indicateurs, carte de filtres, badges de statut) est retenue. Les jetons du prototype (navy, accent, gris, rayons, ombres) sont conservés et adaptés en thème clair.

## 3. Écrans identifiés et décision

| Écran prototype | Décision B4 |
|---|---|
| Tableau de bord | Repris, alimenté par les rapports serveur |
| Équipements, fiche, formulaire | Repris, avec les trois axes affichés séparément |
| Catégories, emplacements | Repris |
| Modèles de kits, kits | Repris, avec comparaison attendu/réel |
| Équipes, membres, affectations | Repris |
| Manifestes, scellement, réception | Repris, avec immuabilité visible |
| Retours, résolutions | Repris |
| Maintenance, inventaires, litiges | Repris |
| Consommables | Repris, avec permission `consumables:adjust` |
| Rapports | Repris, 17 rapports, export CSV seulement |
| Utilisateurs, audit | Repris (lecture/écriture selon rôle) |
| Fournisseurs, contrats, salariés, licences, code-barres, notifications, PDF/XLSX | **Non repris** : absents du backend |
| Assistant conversationnel | **Non repris** : aucune API correspondante |

## 4. Décisions techniques

- Stack conservée : HTML, CSS, JavaScript natif (modules ES), aucune dépendance ajoutée, aucun build.
- Un seul client API (`public/js/api.js`) : cookies de session, en-têtes JSON, erreurs normalisées, téléchargement d'export.
- Un routeur par hash, des vues par module, des composants UI partagés.
- Les règles métier restent côté serveur. Le frontend n'affiche que des permissions (indice visuel) et laisse le serveur refuser.
- Chart.js local n'est pas utilisé : les indicateurs sont des barres CSS, plus légères et sans données fictives.

## 5. Risques identifiés

1. Manifeste de kit impossible à sceller via l'API actuelle (voir `RISQUES_ET_LIMITATIONS_B4.md`).
2. Les lignes de réception ne sont pas exposées : impossible de créer un litige depuis un constat de réception dans l'interface.
3. Confirmation d'un constat `A_CONFIRMER` non exposée par l'API.
4. La matrice des actions sensibles est dupliquée côté frontend pour l'affichage ; le serveur reste l'autorité.
