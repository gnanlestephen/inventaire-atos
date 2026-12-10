# Rapport B3.5 — Inventaires physiques

Date : 2026-12-08

## Fonctionnalités opérationnelles

- Sessions d'inventaire par emplacement (`/api/v1/inventories`).
- Lignes de comptage avec constats `TROUVE`/`NON_TROUVE`/`ECART_LOCALISATION`.
- `NON_TROUVE` => présence `NON_LOCALISE` (jamais `PERDU` automatique).
- `ECART_LOCALISATION` sans modification automatique d'emplacement (examen requis).
- Clôture de session possible avec écarts (T-19 fige les lignes).
- Consultation des anomalies après clôture (`/api/v1/inventories/:id/anomalies`).

## Fonctionnalités bloquées

- Régularisation automatique des écarts (conditionnée aux rôles/justificatifs).
- Conversion automatique `NON_LOCALISE` en `PERDU`.

## Limites connues

- `PERDU` reste une décision humaine explicite, non implémentée comme action automatique.
- Aucun déclenchement automatique de litige depuis un constat `NON_TROUVE`.