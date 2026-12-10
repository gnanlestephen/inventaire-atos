# Rapport B3.5 — Retours et résolutions

Date : 2026-12-08

## Fonctionnalités opérationnelles

- Retours successifs liés à une affectation (`/api/v1/returns`).
- Lignes de retour avec constats `PRESENT`/`ABSENT`/`REFUSE`.
- Contrôle T-14 : un composant ne peut être dans qu'un seul retour ouvert.
- Clôture d'un retour (`/api/v1/returns/:id/close`).
- Calcul de progression / clôture normale d'affectation via `assignments.closeAssignment`.
- Résolutions terminales uniques par constat d'origine (retour XOR réception).
- Preuve physique requise pour `RETOUR_PHYSIQUE` (constat `PRESENT`/`RECU`).
- Justification requise pour `REGULARISATION` et `REFORME`.
- Garde-fou T-02/T-21 pour réforme : composant de kit doit être détaché avant réforme.

## Fonctionnalités bloquées

- Clôture exceptionnelle d'affectation (rôles/circuit/justificatifs non définis).
- Régularisations sensibles multi-étapes avec seuils d'approbation (non définis).

## Limites connues

- Mouvement `RETOUR_AFFECTATION` créé lors de la création d'un retour (lien métier respecté).
- Corrélation stricte au constat d'origine ajoutée en B3.5.1 (dernier constat non `PRESENT`).
- Tests de concurrence multi-processus exécutés en B3.5.1 : voir `RAPPORT_CONCURRENCE_B3_5.md`.