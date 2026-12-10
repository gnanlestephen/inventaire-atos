# Rapport de tests B3.3

**Date :** 2026-12-08. **Base :** recette isolée `%TEMP%/inventaire-b3-3-*.db`.

## Commandes exécutées

- `npm run test:b3-3` → **35/35** contrôles réussis.
- `npm run test:b3-2` → **37/37**.
- `npm run test:b3-1` → **16/16**.
- `npm test` → **18 + 30**.

## Couverture

- Création/modification/versioning des modèles de kits.
- Compositions théoriques et doublons.
- Création/consultation des kits réels.
- Composition réelle, ajout/retrait d'équipements, prévention des doublons.
- Comparaison attendu/réel.
- Création/modification/consultation d'équipes.
- Gestion des membres et désignation du responsable.
- Affectations à des personnes et équipes.
- Refus des affectations incompatibles (XOR, disponibilité).
- Unicité des affectations actives.
- Cohérence des statuts.
- Audit.
- Permissions des 5 rôles.
- Accès HTTP autorisés/refusés.
- CSRF.

## Résultats

Tous les contrôles passent. Base réelle non touchée.