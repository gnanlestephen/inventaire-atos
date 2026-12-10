# Rapport de tests B3.2

**Date :** 2026-12-08. **Base :** recette isolée `%TEMP%/inventaire-b3-2-*.db`.

## 1. Commandes exécutées

- `npm run test:b3-2` → **37/37** contrôles réussis.
- `npm run test:b3` → **16/16**.
- `npm test` → **18 + 30**.

## 2. Couverture B3.2

- Création/modification/suppression des catégories (doublons, références).
- Création/modification/suppression des emplacements (doublons, kind invalide, références).
- Création/consultation/recherche/filtrage des équipements.
- Validation des champs obligatoires.
- Détection des doublons (nom de catégorie, nom d'emplacement, numéro de série).
- Respect des trois axes indépendants.
- Transitions interdites (statut de gestion direct, présence incohérente, axes invalides).
- Historique et audit.
- Permissions des 5 rôles (lecture/écriture, accès refusés).
- Accès HTTP autorisés et refusés.
- Gestion des références inexistantes.
- Transactions et rollback (via fondations).
- CSRF (origine refusée).

## 3. Résultats

Tous les contrôles passent. Aucune erreur 500 observée. La base réelle `.data/inventaire.db` n'a pas été touchée.