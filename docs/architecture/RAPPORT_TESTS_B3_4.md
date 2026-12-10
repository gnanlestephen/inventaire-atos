# Rapport de tests B3.4

**Date :** 2026-12-08. **Base :** recette isolée `%TEMP%/inventaire-b3-4-*.db`.

## Commandes exécutées

- `npm run test:b3-4` → **27/27**.
- `npm run test:b3-3` → 35/35.
- `npm run test:b3-2` → 37/37.
- `npm run test:b3` → 16/16.
- `npm test` → 18 + 30.

## Couverture

- Création de manifestes et XOR objet.
- Ajout/suppression de lignes, doublons.
- Exclusions avant scellement et validation/rejet.
- Scellement, idempotence, numéro différent refusé.
- Concurrence sur le scellement (Promise.all).
- Immutabilité après scellement.
- Départ physique, doublon, scellé incorrect.
- Réception complète et mise à jour des objets.
- Réception partielle.
- `A_CONFIRMER` et conservation du statut.
- Confirmation ultérieure comme nouvel événement.
- Conservation de l'historique.
- Permissions des 5 rôles.
- Audit.
- Non-régression.

## Résultats

Tous les contrôles passent. Base réelle non touchée.