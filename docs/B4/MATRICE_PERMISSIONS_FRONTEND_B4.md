# B4 — Matrice des permissions de l'interface

Source serveur : `src/backend/roles.mjs` (`ROLE_MATRIX` et `SENSITIVE`). Le frontend ne fait que masquer ou montrer. Le serveur refuse toute action non autorisée (tests 403 inclus).

## 1. Menus visibles

| Menu | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| Tableau de bord | oui | oui | oui | oui | oui |
| Équipements | oui | oui | oui | oui | oui |
| Catégories & emplacements | oui | oui | oui | oui | oui |
| Modèles de kits | oui | oui | oui | oui | oui |
| Kits | oui | oui | oui | oui | oui |
| Affectations | oui | oui | oui | oui | oui |
| Manifestes | oui | oui | oui | oui | oui |
| Réceptions | oui | oui | oui | oui | oui |
| Retours | oui | oui | oui | oui | oui |
| Résolutions | oui | oui | **non** | oui | oui |
| Maintenance | oui | oui | **non** | oui | oui |
| Inventaires | oui | oui | oui | oui | oui |
| Litiges | oui | oui | **non** | oui | oui |
| Consommables | oui | oui | oui | oui | oui |
| Équipes / Membres | oui | oui | oui | **non** | **non** |
| Utilisateurs | oui | **non** | **non** | **non** | **non** |
| Audit | oui | oui | **non** | **non** | oui |
| Rapports & exports | oui | oui | oui | oui | oui |

Une route directe vers un menu masqué affiche « Accès refusé » et n'appelle aucune API (capture 24).

## 2. Boutons d'action

| Action | Condition d'affichage | Contrôle serveur |
|---|---|---|
| Créer/modifier un équipement, le retirer | `equipments:write` | oui |
| Gérer catégories, emplacements | `categories:write` | oui |
| Créer/modifier un modèle, une ligne, activer, versionner | `kit_models:write` | oui |
| Créer/modifier un kit, attacher/détacher | `kits:write` | oui |
| Créer une équipe, un membre, désigner un responsable | `teams:write` | oui |
| Affecter, clôturer une affectation | `assignments:write` | oui |
| Ajouter/retirer une ligne de manifeste | `manifests:write` | oui |
| Sceller, décider une exclusion | action sensible `manifests:seal`, `validate_exclusion` | oui |
| Déclarer le départ | action sensible `departures:declare` | oui |
| Enregistrer une réception | action sensible `receptions:record` | oui |
| Ouvrir un retour, ajouter un constat | sensible `returns:open` + `returns:write` | oui |
| Clôturer un retour | sensible `returns:close` | oui |
| Créer/résoudre une résolution | `resolutions:write` + sensible `resolutions:resolve` | oui |
| Décider une réforme | sensible `resolutions:reform_decision` | oui |
| Ouvrir un litige | sensible `disputes:open` | oui |
| Ajouter un événement à un litige | `disputes:write` | oui |
| Clôturer un litige | sensible `disputes:close` | oui |
| Ouvrir un ordre de maintenance | sensible `maintenance:open` | oui |
| Démarrer / enregistrer le retour | `maintenance:write` | oui |
| Vérifier, clôturer la maintenance | sensible `maintenance:verify`, `maintenance:close` | oui |
| Créer un inventaire, ajouter/corriger un relevé | `inventories:write` | oui |
| Clôturer un inventaire | sensible `inventories:close` | oui |
| Entrée / sortie de consommable | `consumables:write` | oui |
| Ajustement de consommable | sensible `consumables:adjust` | oui |
| Exporter un rapport | sensible `reports:export` + module du rapport | oui |
| Créer/modifier un utilisateur | `users:write` | oui |

## 3. Ce que le frontend ne fait pas

- Il n'édite jamais `statut_gestion` à la main.
- Il n'ouvre pas de litige automatiquement.
- Il ne propose pas de clôture exceptionnelle d'affectation.
- Il ne propose pas de circuit de réforme multi-étapes.
- Il ne propose pas d'export PDF ou XLSX.
- Il n'invente aucun seuil d'alerte autre que `min_quantity`.
- Il n'affiche aucune donnée fictive dans l'application (le jeu de recette est créé par script et reste dans `.data/b4-recette.db`).

## 4. Écart connu

La carte des actions sensibles est dupliquée dans `public/js/session.js` pour l'affichage. Toute évolution de `roles.mjs` doit être répercutée. Une exposition des actions sensibles par `/auth/me` supprimerait cette duplication (proposition B5, non réalisée).
