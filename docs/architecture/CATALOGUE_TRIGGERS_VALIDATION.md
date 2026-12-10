# Catalogue des triggers — réconciliation et validation (B2.1)

## 1. Réconciliation

22 triggers logiques du catalogue sont implémentés dans `schema.cible.proposition.sql` (certains regroupés en plusieurs objets SQL selon l'événement : INSERT/UPDATE/DELETE), soit 40 objets `TRIGGER` au total.

| Trigger | Règle protégée | Table | Événement | Implémenté | Test |
|---|---|---|---|---|---|
| T-01 | Trois axes cohérents | equipments | BEFORE UPDATE | oui | S-16 (refus), T-01b |
| T-02 | Kit/statut cohérents | equipments | BEFORE UPDATE | oui | contrainte |
| T-03 | Sync composition kit | kit_equipments | AFTER INSERT/UPDATE | oui | T-03 (sync) |
| T-04 | Lignes manifeste figées | manifest_lines | BEFORE INSERT/UPDATE/DELETE | oui | S-03 |
| T-05 | Scellement valide | manifests | BEFORE UPDATE | oui | S-01, S-02 |
| T-06 | Règles d'exclusion | manifest_exclusions | BEFORE/AFTER | oui | S-02 |
| T-07 | Départ sur scellé | departures | BEFORE INSERT/AFTER | oui | S-04 |
| T-08 | Réception immuable | receptions, reception_lines | BEFORE UPDATE/DELETE | oui | S-07 |
| T-09 | Réception avec départ | receptions | BEFORE INSERT | oui | S-05 |
| T-10 | Constat sur objet embarqué | reception_lines | BEFORE INSERT | oui | S-06 |
| T-11 | Dernier admin protégé | users | BEFORE UPDATE/DELETE | oui | S-12 |
| T-12 | Responsable membre de l'équipe | teams | AFTER INSERT/BEFORE UPDATE | oui | — |
| T-13 | Clôture retour avec résolutions | returns | BEFORE UPDATE | oui | S-08 |
| T-14 | Ligne de retour valide | return_lines | BEFORE INSERT | oui | — |
| T-15 | Résolution conforme | component_resolutions | BEFORE INSERT/UPDATE | oui | — |
| T-16 | Clôture de litige motivée | disputes | BEFORE UPDATE | oui | S-11 |
| T-17 | Cohérence mouvement consommable | consumable_movements | AFTER INSERT | oui | S-17 |
| T-18 | Audit en ajout seul | audit_log | BEFORE UPDATE/DELETE | oui | S-18 |
| T-19 | Relevés figés si clos | inventory_lines | BEFORE INSERT/UPDATE/DELETE | oui | — |
| T-20 | Versioning modèle de kit | kit_model_lines | BEFORE UPDATE/DELETE | oui | — |
| T-21 | Effet de réforme | component_resolutions | AFTER UPDATE | oui | T-21 |
| T-22 | Exclusions figées après scellement | manifest_exclusions | BEFORE INSERT/UPDATE/DELETE | oui | — |

## 2. Répartition des mécanismes

- Invariants structurels : CHECK, FK, UNIQUE, index partiels.
- Invariants inter-tables et immutabilité : triggers (ci-dessus).
- Workflows, numérotation, concurrence : services Node (hors base, à implémenter en phase backend).

## 3. Blocages

Aucun blocage ouvert pour les triggers. Les points métier encore à valider (procédure exceptionnelle de clôture d'affectation, seuil de justification) restent documentés dans `DECISIONS_METIER_FIGEES.md`.