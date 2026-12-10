# Rapport de clôture de la phase B2 — ATOS INVENTORY

## 1. Synthèse

La phase B2 (schéma cible, triggers, validation) et sa sous-phase B2.2 (concurrence) sont **terminées**. Aucune migration applicative, aucune intégration frontend/backend, aucune modification de la base réelle n'a été effectuée.

- Schéma cible compilé et validé sur SQLite 3.50.4 : 38 tables, 16 vues, 40 triggers, 51 index.
- 20/20 tests de contraintes réussis (B2.1).
- 16/16 vues exécutées avec succès (B2.1).
- **21/21 scénarios métier exécutés et conformes** (B2.2 réconciliation).
- Concurrence réelle multi-connexions validée sur 7 scénarios (+ variante).
- `PRAGMA integrity_check = ok`, `foreign_key_check` vide.

## 2. Bilan des mécanismes validés

| Mécanisme | Statut | Preuve |
|---|---|---|
| Invariants structurels (CHECK, FK, UNIQUE) | Validé | 20/20 contraintes (`_schema_tests.mjs`) |
| Index partiels uniques (affectation, kit, litige, résolution) | Validé | S-09, S-10, S-14, S-15 + concurrence CC-01/CC-03/CC-04 |
| Triggers d'immutabilité (réceptions, audit, manifeste scellé) | Validé | S-03, S-07, S-18 |
| Triggers de cohérence des axes (T-01, T-02) | Validé | S-16 + interaction T-03 |
| Triggers de workflow (scellement, départ, réception, retour, litige, dernier admin, réforme) | Validé | S-01, S-02, S-04, S-05, S-06, S-08, S-11, S-12, T-21 |
| Synchronisation kit ↔ équipement (T-03) | Validé | T-03 (before/after) |
| Effet de réforme (T-21) | Validé | T-21 (sur équipement hors kit) |
| Vues (16) | Validé | 16/16 (`_views_scenarios.mjs`) |
| Concurrence — unicité sous écritures sérialisées | Validé | CC-01, CC-03, CC-04, CC-07a, CC-07b |
| Concurrence — protection dernier administrateur | Validé | CC-07a, CC-07b |
| Atomicité T-17 (consommable) | Validé | stock inchangé après abort |
| Intégrité / FK | Validé | `integrity_check=ok`, `foreign_key_check` vide |

## 3. Réconciliation des 21 scénarios

Statut final : **21/21 exécutés et conformes** (voir tableau détaillé dans `RAPPORT_CONCURRENCE_SQLITE.md` §3).

Répartition : 18 scénarios de refus (S-01…S-18) + S-02b succès + T-03 succès + T-21 succès = 21. Les six scénarios auparavant seulement documentés (S-06, S-09, S-10, S-13, S-14, S-15) ont été réellement exécutés en B2.2.

## 4. Risques résiduels

1. **Scellement idempotent au niveau base** : T-05 ne bloque pas la ré-exécution. Protection requise côté service (`WHERE status='BROUILLON'` + vérification `changes`). Voir `RAPPORT_CONCURRENCE_SQLITE.md` §5.2.
2. **Last-write-wins** sur `equipments.location_id` et `users.display_name` (pas de colonne de version). Recommandation : conditionner par `updated_at`. Voir §5.3.
3. **T-21 / T-02** : la réforme d'un équipement dans un kit échoue tant que le détachement n'est pas fait. Deux options proposées (§5.5), à arbitrer.
4. **Transactions différées** : la protection du dernier admin suppose `BEGIN IMMEDIATE`. À imposer dans les services.
5. **Sémantique ABORT** : ne roule pas la transaction ; `ROLLBACK` explicite requis. Voir §5.1.

## 5. Limitations non testées

- Plus de 2 connexions simultanées.
- Charge soutenue, transactions longues, contention au-delà du `busy_timeout`.
- `SQLITE_BUSY` / `SQLITE_LOCKED` sous haute contention (non observés).
- Rollback applicatif multi-étapes.
- Mode WAL et checkpoints.
- Concurrence sur `reference_counters`.
- Concurrence sur création de litiges/résolutions multi-constats.

## 6. Points métier encore en attente d'arbitrage humain

- Procédure exceptionnelle de clôture d'affectation sans retour physique (motif, justificatif, audit, rôles).
- Seuil/validateur hiérarchique pour régularisations et réformes.
- Rôles autorisés à créer des ordres de maintenance et à décider des réformes.
- Mappage final des rôles (§7.2 de `MATRICE_ROLES_CIBLE.md`).
- Option de correction T-21/T-02 (5.5 ci-dessus).

## 7. Livrables produits en B2.2

- `docs/architecture/RAPPORT_CONCURRENCE_SQLITE.md`
- `docs/architecture/RAPPORT_CLOTURE_PHASE_B2.md`

Livrables B2.1 conservés : `CATALOGUE_TRIGGERS_VALIDATION.md`, `RAPPORT_COMPILATION_SCHEMA_SQLITE.md`, `RAPPORT_TESTS_SCHEMA_SQLITE.md`, `RAPPORT_VALIDATION_VUES_SQLITE.md`, `RAPPORT_SCENARIOS_METIER_SQLITE.md`, `BILAN_PHASE_B2_1.md`.

## 8. Condition de fin — statut

- Scénarios de concurrence réellement exécutés : oui (8 exécutions, 2 connexions chacune).
- Résultats documentés : oui.
- Décompte des 21 scénarios réconcilié : oui (21/21).
- Problème détecté : oui (T-21/T-02, scellement idempotent, last-write-wins) — mécanismes identifiés et corrections proposées, base réelle non touchée.

**Phase B2.2 terminée.** Prêt pour la phase suivante (développement des services métier) sous réserve des arbitrages humains listés en §6.
