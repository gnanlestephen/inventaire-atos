# B4 — Matrice écrans / API

Routes de l'interface : `#/...`. Toutes les API sont sous `/api/v1`. Le serveur contrôle chaque appel.

| Écran (route) | Fichier | API utilisées | Permission de lecture | Actions |
|---|---|---|---|---|
| Connexion (`/login`) | `public/login.html`, `login.js` | `GET /auth/state`, `POST /auth/setup`, `POST /auth/login` | publique | connexion, création du 1er compte |
| Tableau de bord (`#/dashboard`) | `js/views/dashboard.js` | `GET /reports/parc`, `equipements-etat`, `equipements-presence`, `kits`, `affectations`, `maintenances`, `litiges`, `inventaires`, `retours`, `mouvements` ; `GET /consumables/summary` ; `GET /inventories/:id/anomalies` | par module, appel conditionnel | liens vers rapports et parc |
| Équipements (`#/equipments`) | `js/views/parc.js` | `GET /equipments`, `GET /reports/parc` | `equipments:read` | filtres, pagination, création |
| Fiche équipement (`#/equipments/:id`) | idem | `GET /equipments/:id`, `/history`, `PATCH`, `POST /:id/retire` | `equipments:read` | modifier, retirer avec motif |
| Catégories & emplacements (`#/categories`) | idem | `GET/POST/PATCH /categories`, `GET/POST/PATCH /locations` | `categories:read` | créer, modifier |
| Modèles de kits (`#/kit-models`, `/:id`) | `js/views/kits.js` | `GET/POST/PATCH /kit-models`, `POST /:id/lines`, `POST /:id/versions`, `DELETE /:id/lines/:lineId` | `kit_models:read` | activer, archiver, versionner |
| Kits (`#/kits`, `/:id`) | idem | `GET/POST/PATCH /kits`, `GET /:id/composition`, `/:id/completeness`, `POST/DELETE /:id/components` | `kits:read` | composer, détacher, modifier |
| Équipes (`#/teams`, `/:id`) | idem | `GET/POST/PATCH /teams`, `GET /:id/members` | `teams:read` | responsable, membres |
| Membres (`#/members`) | idem | `GET/POST/PATCH /members` | `teams:read` | créer, modifier |
| Affectations (`#/assignments`) | idem | `GET/POST /assignments`, `POST /:id/close` | `assignments:read` | affecter, clôturer |
| Manifestes (`#/manifests`, `/:id`) | `js/views/manifests.js` | `GET/POST /manifests`, `POST /:id/lines`, `DELETE /:id/lines/:lineId`, `POST /:id/exclusions`, `POST /:id/exclusions/:exc/validate`, `POST /:id/seal`, `POST /:id/departure`, `POST /:id/reception` | `manifests:read` | sceller, départ, réception ; kit : composition, scellement conditionnel |
| Réceptions (`#/receptions`, `/:id`) | idem | `GET /receptions`, `GET /receptions/:id`, `GET /reception-lines`, `POST /reception-lines/:id/confirm` | `receptions:read` | consultation, confirmation d'un constat `A_CONFIRMER` |
| Litiges (`#/disputes`) | idem | `GET/POST /disputes`, `GET /:id`, `POST /:id/events`, `POST /:id/close` ; `GET /reception-lines` | `disputes:read` | ouvrir depuis constat de retour ou de réception, événement, clôturer |
| Retours (`#/returns`, `/:id`) | idem | `GET/POST /returns`, `GET /:id/progress`, `POST /:id/lines`, `POST /:id/close` | `returns:read` | constats, clôture |
| Résolutions (`#/resolutions`) | idem | `GET/POST /resolutions`, `POST /:id/resolve` | `resolutions:read` | régularisation, réforme |
| Maintenance (`#/maintenance`, `/:id`) | `js/views/ops.js` | `GET/POST /maintenance`, `POST /:id/start|return|verify|close|cancel` | `maintenance:read` | vérification et clôture |
| Inventaires (`#/inventories`, `/:id`) | idem | `GET/POST /inventories`, `POST /:id/lines`, `PATCH /:id/lines/:lineId`, `GET /:id/anomalies`, `POST /:id/close` | `inventories:read` | relevés, clôture |
| Consommables (`#/consumables`, `/:id`) | `js/views/consumables.js` | `GET/POST/PATCH /consumables`, `GET /categories`, `/summary`, `GET/POST /:id/movements` | `consumables:read` | entrée, sortie, ajustement |
| Rapports (`#/reports`, `/:key`) | `js/views/reports.js` | `GET /reports`, `GET /reports/:key`, `GET /reports/:key/export` | `reports:read` + module du rapport | filtres, pagination, export CSV |
| Utilisateurs (`#/users`) | `js/views/admin.js` | `GET/POST/PATCH /users`, `GET /roles` | `users:read` | créer, rôle, statut |
| Audit (`#/audit`) | idem | `GET /audit?limit&offset` | `audit:read` | pagination |

## Écarts assumés

- Aucun écran PDF/XLSX, licences, fournisseurs, contrats, salariés : absents du backend.
- Le bouton d'export n'apparaît que si `reports:export` est autorisé (ADMINISTRATEUR, GESTIONNAIRE).
- La clôture exceptionnelle d'affectation et le circuit multi-étapes de réforme ne sont pas exposés.
- `A_CONFIRMER` est exposé en B4.5 : retrouvé par constat, confirmé par un nouvel événement de réception.
