# Plan d'implémentation — Phase B3.5 (validé)

**Statut :** arbitrages validés le 2026-12-08. Implémentation B3.5 démarrée sur base de recette isolée uniquement.

## Étape 0 — Mise à jour documentaire (fait)
- `VALIDATION_ARBITRAGES_B3_5.md`
- mise à jour `DECISIONS_METIER_FIGEES.md`, `DOSSIER_ARBITRAGES_B3_5.md`, `MATRICE_DEPENDANCES_B3_5.md`.

## Étape 1 — Fondations B3.5
- Services backend : `returns.mjs`, `resolutions.mjs`, `disputes.mjs`, `maintenance.mjs`, `inventories.mjs`.
- Routes API v1 correspondantes.
- Permissions serveur réutilisant la matrice validée.
- Audit append-only + transactions.

## Étape 2 — Retours et clôture normale
- Créer retour (lié affectation), ajouter lignes, clôturer retour.
- Retours successifs autorisés ; un composant dans un seul retour ouvert.
- `RETOUR_PARTIEL` calculé.
- Clôture normale d'affectation uniquement si composants retournés physiquement ou résolus terminalement.
- Clôture exceptionnelle refusée (non définie).

## Étape 3 — Résolutions et réformes
- Création résolution (EN_COURS/RESOLU) avec constat d'origine.
- Unicité terminale par constat.
- `RETOUR_PHYSIQUE` exige preuve de réception physique.
- `REGULARISATION`/`REFORME` justification obligatoire.
- Réforme : rôle GESTIONNAIRE/ADMINISTRATEUR, détachement kit explicite/trace si autorisé sinon blocage, jamais contourner T-02 ; effet T-21.

## Étape 4 — Litiges
- Ouverture manuelle, événements, clôture documentée.
- Un seul litige ouvert par équipement.
- Pas de modification automatique présence/statut.

## Étape 5 — Maintenance
- Ordres : création/validation/annulation/clôture.
- Transfert maintenance lié à ordre valide ; retour maintenance.
- Vérification avant remise en disponibilité.
- Aucun retour automatique à DISPONIBLE.

## Étape 6 — Inventaires
- Session, lignes, comptage, clôture.
- `NON_TROUVE` => `NON_LOCALISE` (pas PERDU).
- `ECART_LOCALISATION` sans modification définitive automatique.
- Lignes figées après clôture.

## Étape 7 — Tests
- Tests B3.5 isolés (DB temp).
- Tests permissions 5 rôles.
- Tests transitions/contraintes/triggers/audit/transactions.
- Concurrence critique ciblée (multi-process si pertinent).
- Non-régression B3.1-B3.4 + `npm test`.

## Hors périmètre / bloqué
- Clôture exceptionnelle d'affectation.
- Ouverture automatique de litiges.
- Workflow multi-étapes de validation non défini.
- Démarrage B3.6.