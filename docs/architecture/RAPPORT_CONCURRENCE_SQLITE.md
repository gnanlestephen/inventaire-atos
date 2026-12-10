# Rapport de concurrence SQLite — ATOS INVENTORY (Phase B2.2)

## 1. Contexte et méthode

- Phase B2.1 déclarée terminée (38 tables, 16 vues, 40 triggers, 51 index).
- Objectif B2.2 : valider la concurrence réelle multi-connexions, réconcilier les 21 scénarios, vérifier les interactions de triggers.
- **Base réelle `.data/inventaire.db*` non touchée.** `db/schema.sql`, `src/`, `public/`, le prototype non modifiés.
- Bases de recette temporaires uniquement : `%TEMP%/recipe/conc_*.db`, `recipe_b22.db`, `txn.db`.
- Outil : Node v24.12.0, `node:sqlite` (SQLite 3.50.4).
- Chaque scénario de concurrence utilise **deux processus Node indépendants**, chacun ouvrant sa propre connexion `DatabaseSync` sur le même fichier, avec `PRAGMA foreign_keys=ON` et `PRAGMA busy_timeout=5000`.
- Les écritures sont encadrées par `BEGIN IMMEDIATE … COMMIT/ROLLBACK`.
- Aucune migration, aucun appel à `/api/reset`, aucune connexion frontend/backend.

## 2. Environnement de test

| Élément | Valeur |
|---|---|
| SQLite | 3.50.4 (`node:sqlite`) |
| Node | v24.12.0 |
| `PRAGMA foreign_keys` | ON |
| `PRAGMA busy_timeout` | 5000 ms |
| Mode de transaction | `BEGIN IMMEDIATE` |
| Connexions par scénario | 2 processus indépendants |
| Données | fictives uniquement |

## 3. Réconciliation des 21 scénarios

La phase B2.1 avait exécuté 15 scénarios (14 refus + S-02b + T-03 + T-21, en comptant S-02b). Six scénarios documentés dans le catalogue (`CATALOGUE_TRIGGERS_VUES_PROPOSE.md`) n'avaient pas été réellement joués : S-06, S-09, S-10, S-13, S-14, S-15. La phase B2.2 les a tous exécutés sur base de recette fraîche, en plus de rejouer l'ensemble.

Résultat : **21/21 scénarios exécutés et conformes (21 réussis, 0 échec)**.

| Identifiant | Objectif | Attendu | Réel | Statut | Preuve d'exécution |
|---|---|---|---|---|---|
| S-01 | Sceller un manifeste vide | refus T-05 | REFUS | Réussi | `scripts/_b22_scenarios.mjs` → `S-01 OK REFUS` |
| S-02 | Sceller avec exclusion en attente | refus T-05 | REFUS | Réussi | `S-02 OK REFUS` (EXC1 EN_ATTENTE) |
| S-02b | Valider l'exclusion puis sceller | succès | SUCCÈS | Réussi | `S-02b OK SUCCÈS` |
| S-03 | Ajouter une ligne après scellement | refus T-04 | REFUS | Réussi | `S-03 OK REFUS` |
| S-04 | Départ sur manifeste brouillon | refus T-07 | REFUS | Réussi | `S-04 OK REFUS` |
| S-05 | Réception sans départ | refus T-09 | REFUS | Réussi | `S-05 OK REFUS` |
| S-06 | Constat sur objet exclu | refus T-10 | REFUS | Réussi | `S-06 OK REFUS` (equipment 2 exclu) |
| S-07 | `UPDATE` d'une réception | refus T-08 | REFUS | Réussi | `S-07 OK REFUS` |
| S-08 | Clore un retour avec composant non résolu | refus T-13 | REFUS | Réussi | `S-08 OK REFUS` |
| S-09 | Deux résolutions terminales sur le même constat | refus index unique | REFUS | Réussi | `S-09 OK REFUS` (`ux_resolution_retour_terminal`) |
| S-10 | Deux litiges ouverts sur le même équipement | refus index unique | REFUS | Réussi | `S-10 OK REFUS` (`ux_disputes_open_equipment`) |
| S-11 | Clore un litige sans décision | refus T-16 | REFUS | Réussi | `S-11 OK REFUS` |
| S-12 | Désactiver le dernier administrateur | refus T-11 | REFUS | Réussi | `S-12 OK REFUS` |
| S-13 | Affecter deux bénéficiaires (2 colonnes) | refus CHECK | REFUS | Réussi | `S-13 OK REFUS` (CHECK XOR) |
| S-14 | Affecter un objet déjà affecté | refus index unique | REFUS | Réussi | `S-14 OK REFUS` (`ux_assignments_equipment_active`) |
| S-15 | Mettre un équipement dans deux kits | refus index unique | REFUS | Réussi | `S-15 OK REFUS` (`ux_kit_equipments_active`) |
| S-16 | `presence='PERDU'` + `statut='DISPONIBLE'` | refus T-01 | REFUS | Réussi | `S-16 OK REFUS` |
| S-17 | Mouvement de consommable incohérent | refus T-17 | REFUS | Réussi | `S-17 OK REFUS` |
| S-18 | `UPDATE` du journal d'audit | refus T-18 | REFUS | Réussi | `S-18 OK REFUS` |
| T-03 | Synchronisation composition kit | succès | SUCCÈS | Réussi | `T-03 OK SUCCÈS` (before `current_kit_id=null`, after `=1, DANS_KIT`) |
| T-21 | Effet de réforme (REFORME → HORS_SERVICE/RETIRE) | succès | SUCCÈS | Réussi | `T-21 OK SUCCÈS` (eq `HORS_SERVICE` + `RETIRE`, `current_kit_id=null`) |

Preuve globale : `scripts/_b22_scenarios.mjs` → `{ total: 21, pass: 21, fail: 0 }` ; fichier `%TEMP%/recipe/b22_scenarios_results.json`.

## 4. Tests de concurrence réels (multi-connexions)

Chaque scénario : 2 processus Node indépendants, connexions séparées, `BEGIN IMMEDIATE`.

| ID | Scénario | Objectif | Résultat attendu | Résultat réel | Statut | Preuve |
|---|---|---|---|---|---|---|
| CC-01 | Double affectation simultanée | un seul objet affecté | 1 succès, 1 refus UNIQUE | A OK, B `UNIQUE constraint failed: assignments.equipment_id` | Réussi | `conc_double-assign` : `activeAssignments=1`, ref `ASG_A` |
| CC-02 | Double scellement d'un manifeste | pas de corruption | protection par statut | A et B OK (idempotent au niveau DB) | Partiel | `conc_double-seal` : `status=SCELLE`, `seal_number=S1` ; voir §5.2 |
| CC-03 | Double résolution d'un même constat | une seule résolution terminale | 1 succès, 1 refus | A OK, B `résolution non conforme` (T-15) | Réussi | `conc_double-resolve` : `terminalResolutions=1` |
| CC-04 | Modification concurrente d'une composition de kit | un seul attachement actif | 1 succès, 1 refus UNIQUE | A OK, B `UNIQUE constraint failed: kit_equipments.kit_id, equipment_id` | Réussi | `conc_kit-composition` : `activeAttachments=1` |
| CC-05 | Deux mouvements concurrents sur un même équipement | pas de corruption | sérialisation | A et B OK, valeur finale `location_id=3` | Réussi* | `conc_concurrent-moves` : last-write-wins (voir §5.3) |
| CC-06 | Modification simultanée d'un même compte | pas de corruption | sérialisation | A et B OK, `display_name=NameB` | Réussi* | `conc_concurrent-account` : last-write-wins (voir §5.3) |
| CC-07a | Protection dernier admin — 2 admins, désactivation croisée | au moins 1 admin actif | 1 succès, 1 refus T-11 | A OK (admin), B `dernier administrateur actif : opération interdite` (admin2) | Réussi | `conc_lastadmin-two-admins` : `activeAdmins=1` |
| CC-07b | Protection dernier admin — 1 admin, 2 désactivations simultanées | admin reste actif | 2 refus T-11 | A et B `dernier administrateur actif : opération interdite` | Réussi | `conc_lastadmin-single` : `status=ACTIF` |

\* « Réussi » au sens de l'absence de corruption et de l'atomicité ; le comportement last-write-wins est documenté comme risque résiduel (§5.3).

Preuve globale : `scripts/_b22_concurrency.mjs` ; fichier `%TEMP%/recipe/b22_concurrency_results.json`. Aucune erreur `SQLITE_BUSY` observée (avec `busy_timeout=5000`).

## 5. Observations et risques

### 5.1. Sémantique de `RAISE(ABORT)` dans une transaction

Test empirique (`scripts/_b22_txn.mjs`) : un `RAISE(ABORT)` dans un trigger annule **l'instruction courante** et ses effets, mais **ne annule pas la transaction**. Les écritures précédentes restent actives et un `COMMIT` ultérieur les persiste. Conséquence pour les services Node : sur toute erreur SQL (trigger, contrainte), il faut explicitement `ROLLBACK` la transaction ; ne pas se fier au trigger pour annuler l'ensemble. C'est une correction de la mention du catalogue qui indiquait que ABORT annulait la transaction entière.

### 5.2. Scellement idempotent au niveau base (risque)

Le trigger T-05 valide les préconditions du scellement, mais ne bloque pas la ré-exécution d'un `UPDATE … SET status='SCELLE'` sur un manifeste déjà scellé. Deux appels concurrents avec le même `seal_number` réussissent tous deux (le second écrase `sealed_at`/`sealed_by`).

**Protection requise côté service** : conditionner l'écriture par le statut courant et vérifier le nombre de lignes affectées :
```sql
UPDATE manifests SET status='SCELLE', seal_number=?, sealed_at=?, sealed_by=?
WHERE number=? AND status='BROUILLON';
```
Si `changes = 0` → refuser (déjà scellé ou état incompatible). Sans cette garde, double scellement possible.

### 5.3. Mises à jour concurrentes de même ligne (last-write-wins)

Les tables `equipments` (localisation) et `users` (profil) n'ont pas de colonne de version. Deux écritures concurrentes réussissent toutes deux ; la dernière écrase la précédente (perte de mise à jour silencieuse). Recommandation pour les services : utiliser `updated_at` comme jeton de version (comparaison `WHERE updated_at = ?` lors de l'UPDATE) ou ajouter une colonne `version INTEGER` lors de la migration applicative. Aucune modification du schéma cible n'est faite ici.

### 5.4. Protection du dernier administrateur (T-11)

Le décompte dans le trigger est correct sous sérialisation des écritures (`BEGIN IMMEDIATE`). Les deux variantes testées (désactivation croisée de deux admins ; double désactivation du dernier admin) se comportent comme attendu. **Risque si les services utilisent des transactions différées (`BEGIN` sans `IMMEDIATE`)** : deux transactions peuvent toutes deux lire « au moins 2 admins », puis écrire, contournant la protection. Recommandation ferme : toute transaction comportant une écriture doit démarrer par `BEGIN IMMEDIATE`.

### 5.5. Interaction T-21 / T-02 (constat documenté)

Le trigger T-21 (`trg_resolution_reforme_effect`) passe l'équipement en `HORS_SERVICE` + `RETIRE` lors d'une résolution en `REFORME`. Le trigger T-02 (`trg_equipments_kit_consistency`) exige que `statut_gestion='DANS_KIT'` soit accompagné d'un `current_kit_id` non nul, et inversement. En conséquence, **T-21 ne peut pas s'appliquer à un équipement actuellement dans un kit** : T-02 lève `kit et statut de gestion incohérents` avant que l'effet ne s'applique (vérifié sur base de recette).

**Proposition de correction** (à valider, sans toucher à la base réelle ni au schéma figé) :
- option A : amender T-21 pour mettre aussi `current_kit_id = NULL` (`UPDATE equipments SET etat_physique='HORS_SERVICE', statut_gestion='RETIRE', current_kit_id=NULL, updated_at=…`) **et** exiger côté service le détachement préalable de `kit_equipments` (mise à jour de `detached_at`) ;
- option B : conditionner T-21 pour lever une erreur si `current_kit_id IS NOT NULL`, imposant un détachement explicite avant réforme.

Dans les deux cas, la règle « un équipement réformé est retiré » reste garantie ; seule la séquence de détachement change. Aucune modification n'est appliquée dans cette phase.

### 5.6. Vérification des interactions de triggers

Les combinaisons suivantes ont été exercées avec succès :
- T-03 (sync kit) : son `UPDATE equipments` passe T-01 et T-02 (cohérence maintenue).
- T-06 (validation exclusion) : son `AFTER UPDATE` met `manifest_lines.included=0` ; T-04 (immuabilité) ne bloque pas car le manifeste est alors en `BROUILLON` (T-06 exige le brouillon à l'insertion).
- T-07 (départ) : son `AFTER INSERT` passe le manifeste à `EN_TRANSIT` ; T-05 ne s'active que sur `SCELLE`.
- T-17 (consommable) : vérifie la cohérence puis met à jour le stock dans le même trigger ; atomicité confirmée (§Test C).
- T-21 (réforme) : passe T-01/T-02 pour un équipement hors kit.

Aucun conflit contradictoire détecté entre triggers protégeant une même règle, en dehors du point 5.5.

### 5.7. Limites non testées

- Plus de 2 connexions simultanées (seulement 2 testées).
- Charge soutenue / transactions longues / lock contention au-delà du `busy_timeout`.
- `SQLITE_BUSY` et `SQLITE_LOCKED` sous haute contention (non observés ici).
- Rollback applicatif sur erreur mid-transaction (vérifié unitairement, pas en scénario multi-étapes).
- WAL mode vs rollback journal (mode par défaut non précisé dans le schéma ; à fixer côté service).
- Comportement avec `PRAGMA journal_mode=WAL` et checkpoints.
- Concurrence sur `reference_counters` (numérotation) — non testée ici, mais le mécanisme `INSERT … ON CONFLICT DO UPDATE … RETURNING` est sérialisé par SQLite.
- Concurrence sur la création de litiges/résolutions avec plusieurs constats distincts (non testée).

## 6. Recommandations pour les futurs services Node.js

1. Ouvrir chaque connexion avec `PRAGMA foreign_keys=ON` et `PRAGMA busy_timeout=5000` (ou plus).
2. Toute transaction comportant une écriture commence par `BEGIN IMMEDIATE`.
3. Sur toute erreur SQL, exécuter `ROLLBACK` explicitement (les triggers ne roulent pas la transaction).
4. Scellement : `UPDATE … WHERE status='BROUILLON'` + vérification `changes`.
5. Mises à jour de ligne sensible : conditionner par `updated_at` (ou ajouter `version`).
6. Détacher un équipement de son kit avant de le réformer (ou attendre validation de l'option 5.5).
7. Numérotation : utiliser `reference_counters` dans la transaction `BEGIN IMMEDIATE`.

## 7. Conclusion

- Concurrence réelle multi-connexions validée pour les 7 scénarios demandés (plus la variante mono-administrateur).
- Aucune corruption d'état, aucune duplication, aucun `SQLITE_BUSY`.
- Les protections déclaratives (index partiels uniques, triggers) tiennent sous écritures sérialisées.
- Deux risques résiduels documentés (scellement idempotent, last-write-wins) et une interaction de triggers (T-21/T-02) à arbitrer.
- Aucune modification de la base réelle, du schéma figé ni du code applicatif.
