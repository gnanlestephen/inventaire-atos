# Matrice de migration — modèle actuel → modèle cible

**Statut : planification.** Aucune migration n'a été exécutée. `db/schema.sql` et `.data/inventaire.db` sont inchangés.

**Légende** — Types d'opération : `CONSERVER`, `ÉTENDRE` (ajout de colonnes/index), `CRÉER`, `TRANSFORMER` (colonnes/valeurs), `DÉPRÉCIER` (conservée, plus alimentée), `NE PAS TOUCHER`.
Risque : **H** élevé, **M** moyen, **B** faible.

---

## 0. État réel constaté (lecture seule)

Base inspectée **via une copie** dans un répertoire temporaire, puis ouverte en lecture seule. Aucun fichier de `.data/` n'a été modifié [CONFIRMÉ].

| Objet | Lignes | Observation |
|---|---|---|
| `items` | **0** | Aucune donnée métier |
| `categories` | **0** | Référentiel vide |
| `locations` | **0** | Référentiel vide |
| `operators` | **0** | Vide |
| `movements` | **0** | Vide |
| `kit_components` | **0** | Vide |
| `recaps` | **0** | Vide |
| `bot_messages` | **0** | Vide |
| `users` | **1** | `admin` / `Admin Test` / rôle `admin` |
| `sessions` | **2** | Sessions ouvertes |
| `settings` | **2** | `initialized=1`, `demo=0` |
| `sqlite_sequence` | 9 entrées | Des tables ont déjà contenu des lignes → un reset antérieur est probable |

**Conséquences majeures**
1. **Aucune donnée métier à convertir** : le risque de perte est nul aujourd'hui, mais **ce constat ne doit pas devenir un argument pour écraser la base** — l'utilisateur peut saisir des données avant la migration.
2. **Les données vivent dans le WAL** : le fichier `.db` seul apparaissait vide, toutes les pages utiles étant dans `.db-wal` (82 Ko). **Sauvegarder uniquement `.data/inventaire.db` perdrait les données.** Toute sauvegarde doit copier `.db` + `.db-wal` + `.db-shm`, ou utiliser `VACUUM INTO`.
3. `PRAGMA foreign_keys = ON` est **déjà actif** (`src/db.mjs:85`) : les nouvelles contraintes seront appliquées dès la migration, y compris les `RESTRICT` qui peuvent faire échouer des suppressions existantes.

---

## 1. Matrice

| Table actuelle | Évolution nécessaire | Table cible | Type d'opération | Risque | Précaution |
|---|---|---|---|---|---|
| `items` | Éclater en deux notions : `kind='COMPOSANT'` → équipement sérialisé ; `kind='KIT'` → kit réel + modèle synthétique. Trois axes à dériver de `status` + `condition`. | `equipments`, `kits`, `kit_models`, `kit_model_lines`, `kit_equipments` | **TRANSFORMER** + conserver la table | **H** | Migration en deux temps : créer la cible, copier, **vérifier**, basculer la lecture, ne jamais supprimer `items` avant décision. `quantity > 1` : un équipement par unité (la cible n'a pas de quantité d'équipement). `condition` `USE/HS` → `USAGE/HORS_SERVICE`. `status` legacy → trois axes via table de correspondance (voir §2). |
| `kit_components` | Nomenclature quantitative (kit → composant, quantité). Deux usages mélangés : composition d'un kit et « stock de rechange ». | `kit_model_lines` (attente) + `kit_equipments` (réel) | **TRANSFORMER** + conserver | **H** | Une ligne `kit_components` ne dit pas si le composant est **physiquement** dans le kit. Convertir en `kit_model_lines` (attente) puis, seulement si `items.status` l'indique, en `kit_equipments`. Ne pas inventer d'attachement. |
| `movements` | Journal d'événements quantitatifs (`quantity_delta`, `quantity_after`, `from/to` en texte). | `asset_movements` (nouvelle) + `consumable_movements` | **CONSERVER** (déprécier) + **CRÉER** | **H** | **Collision de nom** : la table cible des mouvements s'appelle `asset_movements`. L'ancienne reste en lecture pour le bot. Conversion des lignes : `type` legacy (`ENTREE/SORTIE/AJUSTEMENT/TRANSFERT/CHANGEMENT_ETAT/MAINTENANCE`) → `asset_movements` uniquement pour `TRANSFERT`/`MAINTENANCE` avec objet unique ; les mouvements de quantité vont dans `consumable_movements` **si** l'objet est consommable. Ne pas convertir à l'aveugle. |
| `categories` | Ajout `code`, `is_active`, horodatages. | `categories` | **ÉTENDRE** | B | `ALTER TABLE ADD COLUMN` nullable, backfill `code = 'CAT-' \|\| printf('%02d', id)`, puis index unique. Aucune perte. |
| `locations` | Ajout `code`, `kind`, `is_active`, horodatages. | `locations` | **ÉTENDRE** | B | `kind` initialisé à `STOCK` par défaut ; reclasser manuellement les sites et prestataires (décision humaine). |
| `operators` | Notion remplacée par `members` (personnes) et `users` (comptes). Des noms libres y sont stockés. | `members` + `users` | **DÉPRÉCIER** | M | Conserver la table. Ne pas dédupliquer automatiquement : un « opérateur » peut ne correspondre à aucun membre. Migration manuelle assistée, avec rapport des noms non résolus. |
| `recaps` | Aucun changement. | `recaps` | **CONSERVER** | B | Dépend de `items` : conserver `items` tant que `recaps` existe. |
| `bot_messages` | Aucun changement. | `bot_messages` | **CONSERVER** | B | Idem. |
| `users` | `role` texte (`admin`/`operateur`) → `role_id` FK ; ajout `status`, `last_login_at`, `member_id`, `updated_at`. | `users` | **TRANSFORMER** | **H** | Migration en 4 étapes : (1) ajouter `role_id` nullable ; (2) backfill (`admin`→`ADMINISTRATEUR`, `operateur`→`GESTIONNAIRE` **[À ARBITRER]**) ; (3) rendre `password_hash` inchangé, ne **jamais** recalculer ; (4) ajouter la FK. Ne pas renommer `username` (le code s'y réfère). |
| `sessions` | Ajout `revoked_at`, `ip`, `user_agent`. | `sessions` | **ÉTENDRE** | B | Colonnes nullables, aucune réécriture. Les sessions actives restent valides. |
| `settings` | Ajout `updated_at`. | `settings` | **ÉTENDRE** | B | Colonne nullable. **Ne pas** réinitialiser `initialized`/`demo` : ce serait un reset déguisé. |
| — | Référentiel de rôles et permissions | `roles`, `role_permissions` | **CRÉER** | M | 5 rôles + matrice initiale. La matrice est une **proposition** à valider (voir points métier §7). |
| — | Équipes et membres | `teams`, `members` | **CRÉER** | M | Import manuel depuis les opérateurs / utilisateurs. Pas d'import automatique inventé. |
| — | Parc : équipements, kits, modèles | `equipments`, `kits`, `kit_models`, `kit_model_lines`, `kit_equipments` | **CRÉER** puis **alimenter** | **H** | Alimentation uniquement depuis `items`, avec rapport ligne à ligne. Aucune donnée inventée. |
| — | Affectations | `assignments` | **CRÉER** | M | Aucune source legacy fiable : `items.holder` (texte libre) ne suffit pas à créer une affectation. Convertir seulement si le détenteur correspond à un membre/équipe connu, sinon laisser vide et signaler. |
| — | Manifestes, lignes, exclusions, départs | `manifests`, `manifest_lines`, `manifest_exclusions`, `departures` | **CRÉER** | M | Aucune source legacy. Tables vides au départ. |
| — | Réceptions et constats | `receptions`, `reception_lines` | **CRÉER** | M | Vides au départ. |
| — | Retours et résolutions | `returns`, `return_lines`, `component_resolutions` | **CRÉER** | M | Vides. `assigned_at`/`closed_at` à alimenter depuis le journal si une affectation est créée. |
| — | Litiges | `disputes`, `dispute_events` | **CRÉER** | B | Vides. |
| — | Maintenance | `maintenance_orders` | **CRÉER** | M | Les mouvements `MAINTENANCE` legacy peuvent suggérer des ordres ; ne pas les fabriquer automatiquement. |
| — | Consommables | `consumables`, `consumable_movements`, `kit_consumable_links` | **CRÉER** | M | `items` sans série et avec quantité pourraient devenir des consommables **[À ARBITRER]** : la règle de tri n'est pas connue. |
| — | Inventaires | `inventories`, `inventory_lines` | **CRÉER** | B | Vides. |
| — | Audit et compteurs | `audit_log`, `reference_counters`, `documents` | **CRÉER** | B | `reference_counters` initialisé au max des références migrées, sinon collision de références. |
| — | Vues (13) | `v_*` | **CRÉER** | B | Créées après les tables et après les données, pour éviter des agrégats faux pendant la copie. |
| — | Triggers (20) | `trg_*` | **CRÉER** | **H** | **Créer les triggers APRÈS la migration des données**, sinon la conversion peut être bloquée par des règles auxquelles les données historiques ne satisfont pas. |

---

## 2. Correspondance des valeurs legacy

### `items.status` → trois axes (proposition, à valider)

| `status` legacy | `etat_physique` | `presence` | `statut_gestion` | Commentaire |
|---|---|---|---|---|
| `EN_SERVICE` | inchangé depuis `condition` | `PRESENT` | `DISPONIBLE` ou `AFFECTE` si `holder` non vide | Mélange présence/gestion dans l'ancien modèle |
| `EN_STOCK` | inchangé | `PRESENT` | `DISPONIBLE` | — |
| `EN_REPARATION` | `A_REPARER` | `PRESENT` | `EN_MAINTENANCE` | Perte d'information : l'ancien statut ne distingue pas atelier interne / prestataire |
| `REFORME` | `HORS_SERVICE` | `PRESENT` | `RETIRE` | **Correspondance `REFORME`→`RETIRE` à arbitrer** |
| `PERDU` | inchangé | `PERDU` | `RETIRE` | Le prototype laissait `DISPONIBLE` : ne pas reproduire |

### `items.condition` → `etat_physique`

| Legacy | Cible |
|---|---|
| `NEUF` | `NEUF` |
| `BON` | `BON` |
| `USE` | `USAGE` |
| `HS` | `HORS_SERVICE` |

### `movements.type` → `asset_movements.type`

| Legacy | Cible | Condition |
|---|---|---|
| `TRANSFERT` | `TRANSFERT` | objet unique |
| `MAINTENANCE` | `TRANSFERT_MAINTENANCE` | objet unique |
| `ENTREE` / `SORTIE` | `ENTREE` / `SORTIE` | uniquement pour un consommable |
| `AJUSTEMENT` | — | pas d'équivalent : reste dans le journal legacy |
| `CHANGEMENT_ETAT` | — | devient un événement d'audit, pas un mouvement |

> Toute ligne non convertible **reste dans la table legacy** et est listée dans le rapport de migration. On ne jette rien.

---

## 3. Stratégie de migration (additive, réversible)

### Phase 0 — Sauvegarde vérifiée (obligatoire)
```sql
-- Copie cohérente, y compris le WAL, sans toucher à la base en service
VACUUM INTO '/chemin/backup/inventaire-YYYYMMDD-HHMM.db';
PRAGMA integrity_check;        -- sur la copie
```
Contrôles : nombre de lignes par table identique à la source ; `PRAGMA foreign_key_check` vide.
**Ne pas** copier uniquement le `.db` (cf. §0.2).

### Phase 1 — Base de recette
Créer une base **neuve** depuis `schema.cible.proposition.sql` dans un fichier distinct (`.data/recette.db`), y compris triggers et vues. Aucun impact sur la base réelle.

### Phase 2 — Script de reprise (hors ligne)
`scripts/migrate-v2.mjs` (à écrire, non écrit à ce jour) :
1. `BEGIN IMMEDIATE`
2. création des référentiels cibles + `reference_counters` initialisé
3. copie `items` → `equipments`/`kits` avec rapport ligne à ligne
4. copie des mouvements convertibles
5. `PRAGMA foreign_key_check`
6. `COMMIT` uniquement si zéro erreur ; sinon `ROLLBACK` intégral
7. sortie : `rapport-migration.csv` (lignes converties, ignorées, motifs)

### Phase 3 — Contrôles
- `PRAGMA integrity_check` = `ok`
- `PRAGMA foreign_key_check` = aucun résultat
- égalité des comptes : `equipments + kits` créés = `items` traités
- aucune référence dupliquée : `SELECT reference, COUNT(*) FROM equipments GROUP BY reference HAVING COUNT(*) > 1` → vide
- réconciliation des indicateurs : `v_dashboard_kpis` vs comptage manuel

### Phase 4 — Bascule applicative (plus tard, autorisation requise)
- Le serveur lit les nouvelles tables, les anciennes restent en lecture.
- `items`, `kit_components`, `movements`, `operators` : **dépréciées, non supprimées**.
- Période d'observation ; retour arrière possible tant que les anciennes tables existent.

### Phase 5 — Nettoyage (hors périmètre, décision ultérieure)
Aucune suppression n'est planifiée. Elle exigerait une sauvegarde, une validation explicite et une période de rétention.

---

## 4. Points de rupture à surveiller

| Point | Risque | Parade |
|---|---|---|
| `PRAGMA foreign_keys = ON` + `RESTRICT` | Des suppressions existantes (`reset`, suppression d'items) échoueront | Ne pas toucher aux fonctions existantes avant refonte ; tester `npm test` sur la base de recette |
| `users.username` `COLLATE NOCASE` | Deux comptes `Admin`/`admin` deviendraient uniques | Vérifier avant migration |
| Rôles `admin`/`operateur` | Mapping métier non évident | Decision explicite (§7 des points métier) |
| `items` conservée + `equipments` | Double source pendant la transition | Vue de compatibilité en lecture, jamais d'écriture dans les deux |
| WAL | Sauvegarde incomplète | `VACUUM INTO` |
| Triggers avant données | Blocage de conversion | Créer les triggers **après** la reprise |
| Concurrence serveur | Deux processus écrivant | `busy_timeout`, `BEGIN IMMEDIATE`, un seul serveur |

---

## 5. Ce que cette matrice ne fait pas

- Elle **n'écrit aucun script**. Aucun `migrate-v2.mjs` n'existe.
- Elle **ne modifie pas** `db/schema.sql`.
- Elle **ne lance rien**.
- Elle **ne garantit pas** la fidélité à l'architecture v1.1.4, faute de documents.
