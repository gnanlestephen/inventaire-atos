# Schéma cible SQLite — proposition

**Statut : proposition de conception.** Aucun DDL n'a été exécuté, `db/schema.sql` est intact, `.data/inventaire.db` n'a pas été modifiée.
**Base technique retenue :** SQLite (Node.js, `node:sqlite`). Aucune introduction de PostgreSQL, Supabase ou D1.

**Légende**
- **[CONFIRMÉ]** — vérifié dans le dépôt ou la base.
- **[DÉDUIT]** — déduit du prototype et du code existant.
- **[HYPOTHÈSE]** — choix de conception à valider.
- **[À ARBITRER]** — dépend d'une décision métier (voir `POINTS_METIER_A_ARBITRER.md`).

> **Avertissement de fidélité.** Les documents *Architecture v1.1.4* et *Complément révision 3* sont absents du dépôt. Cette proposition **n'est pas** l'architecture v1.1.4 : c'est une reconstitution cohérente à partir des 25 écrans, des règles énoncées dans les consignes et du modèle existant. Aucun identifiant RG n'est inventé.

---

## 1. Principes directeurs

1. **Trois axes indépendants** sur tout objet sérialisé : `etat_physique`, `presence`, `statut_gestion`. Jamais de colonne fusionnée.
2. **Séparation objet / composition** : un modèle décrit une attente, un kit réel décrit une présence.
3. **Séparation affectation (administratif) / mouvement (physique)**.
4. **Événements immuables** : réceptions, départs, retours, résolutions, litiges, audit sont en ajout seul.
5. **Références lisibles** (`EQP-0001`, `MAN-2026-014`) générées par un compteur transactionnel, pas par `MAX(id)+1`.
6. **Intégrité déclarative d'abord** (`CHECK`, `UNIQUE`, index partiels, clés étrangères), **triggers ensuite** pour ce que le déclaratif ne peut pas exprimer.
7. **Aucune donnée détruite** : les tables existantes restent en place ; l'évolution est additive (voir `MATRICE_MIGRATION.md`).
8. **SQLite n'a pas de RLS** : les permissions sont appliquées par le serveur Node. La table `role_permissions` sert de **référentiel de décision**, jamais de barrière de sécurité en soi.

### 1.1. Conventions physiques

| Sujet | Convention |
|---|---|
| Identifiants | `INTEGER PRIMARY KEY AUTOINCREMENT` |
| Horodatages | `TEXT` ISO 8601 UTC (`2026-12-08T10:22:00Z`), comparables lexicalement |
| Booléens | `INTEGER NOT NULL DEFAULT 0 CHECK (x IN (0,1))` |
| Quantités | `INTEGER NOT NULL CHECK (x >= 0)` — jamais de décimales |
| Montants | `INTEGER` en FCFA |
| Énumérations | `TEXT` + `CHECK (col IN (...))` |
| Suppression | interdite sur les tables d'événements ; `ON DELETE RESTRICT` par défaut, `SET NULL` sur les référentiels facultatifs |
| Clés étrangères | `PRAGMA foreign_keys = ON` — **[CONFIRMÉ]** déjà exécuté à chaque connexion dans `src/db.mjs:85` |
| Index partiels | utilisés pour les invariants « un seul actif » |
| Noms | tables au pluriel, colonnes `snake_case`, index `idx_<table>_<colonnes>` |

---

## 2. Couverture fonctionnelle (30 domaines demandés → tables)

| # | Domaine | Table(s) cible(s) |
|---|---|---|
| 1 | Catégories | `categories` |
| 2 | Emplacements | `locations` |
| 3 | Utilisateurs | `users` |
| 4 | Comptes d'accès | `users` + `sessions` + `roles` + `role_permissions` |
| 5 | Équipes | `teams` |
| 6 | Membres d'équipes | `members` |
| 7 | Équipements | `equipments` |
| 8 | Modèles de kits | `kit_models` |
| 9 | Composants théoriques | `kit_model_lines` |
| 10 | Kits réels | `kits` |
| 11 | Composition réelle | `kit_equipments` |
| 12 | Affectations | `assignments` |
| 13 | Mouvements | `asset_movements` |
| 14 | Manifestes | `manifests` |
| 15 | Exclusions | `manifest_exclusions` |
| 16 | Départs | `departures` |
| 17 | Réceptions | `receptions` |
| 18 | Constats de réception | `reception_lines` |
| 19 | Retours de composants | `returns` + `return_lines` |
| 20 | Résolutions | `component_resolutions` |
| 21 | Litiges | `disputes` + `dispute_events` |
| 22 | Maintenances | `maintenance_orders` |
| 23 | Consommables | `consumables` |
| 24 | Mouvements de consommables | `consumable_movements` |
| 25 | Liens consommables ↔ kits | `kit_consumable_links` |
| 26 | Inventaires | `inventories` |
| 27 | Relevés d'inventaire | `inventory_lines` |
| 28 | Journal d'audit | `audit_log` |
| 29 | Compteurs de références | `reference_counters` |
| 30 | Compléments nécessaires | `documents`, `settings`, `manifest_lines`, `recaps`, `bot_messages`, `operators` |

**Nombre de tables proposé : 38**, dont 2 reprises (`recaps`, `bot_messages`) et 1 table technique (`settings`). Le chiffre de 30 était une couverture fonctionnelle, pas un objectif : les 38 correspondent à 35 tables métier + 3 techniques/historiques.

**4 tables existantes sont conservées sans modification** : `items`, `kit_components`, `movements` (journal actuel) et `operators`. Total après migration : **42 objets**, dont 36 nouveaux.

Détail : le domaine 14 (manifestes) exige une table de lignes (`manifest_lines`) non citée dans la liste, et le domaine 21 (litiges) exige un suivi (`dispute_events`). Ces deux ajouts sont **strictement nécessaires** et justifiés.

**Collision de nom évitée** : la table cible des mouvements s'appelle `asset_movements`, car `movements` désigne déjà le journal des mises à jour du modèle actuel, utilisé par `src/bot.mjs` et `src/server.mjs`. Renommer l'existant casserait du code opérationnel ; le nom distinct est la solution la moins risquée.

---

## 3. Modèle détaillé

### 3.1. Référentiels

#### `categories`
| Colonne | Type | Contraintes |
|---|---|---|
| id | INTEGER | PK AUTOINCREMENT |
| code | TEXT | NOT NULL UNIQUE |
| name | TEXT | NOT NULL UNIQUE |
| is_active | INTEGER | NOT NULL DEFAULT 1, CHECK IN (0,1) |
| created_at / updated_at | TEXT | NOT NULL |

Usage : catégorie d'équipement et **type attendu** dans les lignes de modèle de kit.

#### `locations`
| Colonne | Type | Contraintes |
|---|---|---|
| id | INTEGER | PK |
| code | TEXT | NOT NULL UNIQUE |
| name | TEXT | NOT NULL UNIQUE |
| city | TEXT | NOT NULL DEFAULT '' |
| kind | TEXT | NOT NULL CHECK IN ('STOCK','SITE','ATELIER','PRESTATAIRE') |
| is_active | INTEGER | NOT NULL DEFAULT 1 |

`kind` permet de distinguer un site d'enrôlement d'un prestataire de maintenance — distinction absente du modèle actuel [DÉDUIT].

#### `teams`
| Colonne | Type | Contraintes |
|---|---|---|
| id | INTEGER | PK |
| code | TEXT | NOT NULL UNIQUE |
| name | TEXT | NOT NULL UNIQUE |
| site_location_id | INTEGER | REFERENCES locations(id) ON DELETE SET NULL |
| lead_member_id | INTEGER | REFERENCES members(id) ON DELETE SET NULL |
| status | TEXT | NOT NULL DEFAULT 'ACTIVE' CHECK IN ('ACTIVE','SUSPENDUE') |
| created_at / updated_at | TEXT | NOT NULL |

`lead_member_id` est nullable et **non contraint à appartenir à l'équipe** au niveau déclaratif (cycle d'insertion) ; la cohérence est vérifiée par trigger (voir catalogue, T-12).

#### `members`
| Colonne | Type | Contraintes |
|---|---|---|
| id | INTEGER | PK |
| code | TEXT | NOT NULL UNIQUE |
| first_name / last_name | TEXT | NOT NULL |
| function | TEXT | NOT NULL DEFAULT '' |
| email | TEXT | NULL, CHECK (email IS NULL OR email LIKE '%_@_%._%') |
| phone | TEXT | NOT NULL DEFAULT '' |
| team_id | INTEGER | REFERENCES teams(id) ON DELETE SET NULL |
| status | TEXT | NOT NULL DEFAULT 'ACTIF' CHECK IN ('ACTIF','INACTIF') |
| created_at / updated_at | TEXT | NOT NULL |

Un membre peut être **bénéficiaire** d'une affectation : c'est la `Personne` du prototype [DÉDUIT].

#### `roles` / `role_permissions`
```sql
CREATE TABLE roles (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  code  TEXT NOT NULL UNIQUE
        CHECK (code IN ('ADMINISTRATEUR','GESTIONNAIRE','MAGASINIER','TECHNICIEN','LECTEUR')),
  label TEXT NOT NULL,
  rank  INTEGER NOT NULL DEFAULT 0   -- ordre d'affichage
);

CREATE TABLE role_permissions (
  role_id   INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module    TEXT NOT NULL,           -- 'equipments', 'manifests', ...
  can_read  INTEGER NOT NULL DEFAULT 0 CHECK (can_read IN (0,1)),
  can_write INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0,1)),
  PRIMARY KEY (role_id, module),
  CHECK (can_write = 0 OR can_read = 1)   -- écrire implique lire
);
```
**Important** : cette table **n'est pas** un mécanisme de sécurité. Le serveur lit la permission puis refuse la requête. Sans ce contrôle serveur, la matrice n'est qu'un affichage — c'est exactement le reproche fait au prototype.

#### `users` / `sessions`
```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role_id       INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  member_id     INTEGER REFERENCES members(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF','INACTIF')),
  last_login_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
```
`sessions` : `id TEXT PK`, `user_id` (RESTRICT), `created_at`, `expires_at`, `revoked_at`, `ip`, `user_agent`. Reprise de l'existant + `revoked_at` pour la déconnexion forcée.

**Protection du dernier administrateur** : ni déclarative ni sûre en SQL seul (compter les admins actifs dans un `BEFORE UPDATE` est possible mais sujet à concurrence). Elle doit vivre dans **le service Node** (transaction `BEGIN IMMEDIATE`) **et** être doublée par un trigger de garde (T-11).

### 3.2. Parc

#### `equipments` — cœur du modèle
```sql
CREATE TABLE equipments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reference      TEXT NOT NULL UNIQUE,          -- EQP-0001
  name           TEXT NOT NULL,
  category_id    INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  brand          TEXT NOT NULL DEFAULT '',
  model          TEXT NOT NULL DEFAULT '',
  serial         TEXT,                          -- NULL si non sérialisé
  location_id    INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  etat_physique  TEXT NOT NULL DEFAULT 'BON'
                 CHECK (etat_physique IN ('NEUF','BON','USAGE','A_REPARER','HORS_SERVICE')),
  presence       TEXT NOT NULL DEFAULT 'PRESENT'
                 CHECK (presence IN ('PRESENT','NON_LOCALISE','PERDU','VOLE')),
  statut_gestion TEXT NOT NULL DEFAULT 'DISPONIBLE'
                 CHECK (statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT',
                                           'EN_TRANSIT','EN_MAINTENANCE','RETIRE')),
  current_kit_id INTEGER REFERENCES kits(id) ON DELETE SET NULL,
  notes          TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_equipments_serial
  ON equipments(serial) WHERE serial IS NOT NULL AND serial <> '';
CREATE INDEX ix_equipments_statut  ON equipments(statut_gestion);
CREATE INDEX ix_equipments_presence ON equipments(presence);
CREATE INDEX ix_equipments_cat     ON equipments(category_id);
```

**Décisions structurantes**
- `current_kit_id` est une **dénormalisation contrôlée** : elle évite une jointure sur `kit_equipments` pour chaque liste. Elle est maintenue par trigger (T-03) et reste vérifiable via la vue `v_kit_composition`.
- `statut_gestion` et `presence` sont **indépendants** : rien n'interdit formellement `presence='PERDU'` + `statut='DISPONIBLE'` au niveau CHECK (ce serait une contrainte inter-colonnes, possible mais rigide). Le trigger T-01 pose la règle métier.
- Pas de `quantity` par équipement : un équipement sérialisé = 1 unité. Les consommables portent la quantité.

##### Vocabulaire à arbitrer
| Proposition | Existant (`items.status`) | Observation |
|---|---|---|
| `RETIRE` | `REFORME` | **[À ARBITRER]** Le prototype utilise `RETIRE`. Le schéma actuel utilise `REFORME`. Sémantique probablement identique ; ne pas fusionner sans décision. |
| `USAGE` | `USE` | Simple normalisation de libellé. |
| `HORS_SERVICE` | `HS` | Idem. |
| — | `EN_SERVICE`, `EN_STOCK`, `EN_REPARATION` | **Absents de la cible** : ce sont des mélanges d'axes. `EN_STOCK` ≈ `DISPONIBLE`, `EN_REPARATION` ≈ `EN_MAINTENANCE`, `EN_SERVICE` n'a pas d'équivalent car il mélange présence et gestion. Conversion obligatoire (voir matrice). |

#### `kit_models` / `kit_model_lines`
```sql
CREATE TABLE kit_models (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE,      -- MOD-ENR-01
  name       TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  status     TEXT NOT NULL DEFAULT 'BROUILLON'
             CHECK (status IN ('BROUILLON','ACTIF','ARCHIVE')),
  created_at TEXT NOT NULL,
  UNIQUE (code, version)
);

CREATE TABLE kit_model_lines (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_model_id      INTEGER NOT NULL REFERENCES kit_models(id) ON DELETE CASCADE,
  category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  label             TEXT NOT NULL,
  required_quantity INTEGER NOT NULL DEFAULT 1 CHECK (required_quantity > 0),
  UNIQUE (kit_model_id, category_id)
);
```
La ligne est définie **par catégorie** (donc par type attendu), pas par libellé libre : c'est ce qui permet de vérifier qu'un kit contient bien un scanner et un portable, et pas deux portables. C'est précisément le défaut D-07/D-08 de l'audit des données [CONFIRMÉ sur le prototype].

**Contrainte forte** : une ligne de modèle ne pointe jamais vers un équipement réel. Impossible donc de « confondre modèle et kit », par construction.

#### `kits` / `kit_equipments`
```sql
CREATE TABLE kits (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reference     TEXT NOT NULL UNIQUE,     -- KIT-0001
  name          TEXT NOT NULL,
  kit_model_id  INTEGER NOT NULL REFERENCES kit_models(id) ON DELETE RESTRICT,
  location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  statut_gestion TEXT NOT NULL DEFAULT 'DISPONIBLE'
                 CHECK (statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT',
                                           'EN_TRANSIT','EN_MAINTENANCE','RETIRE')),
  presence      TEXT NOT NULL DEFAULT 'PRESENT'
                 CHECK (presence IN ('PRESENT','NON_LOCALISE','PERDU','VOLE')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE kit_equipments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_id       INTEGER NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  attached_at  TEXT NOT NULL,
  detached_at  TEXT,
  CHECK (detached_at IS NULL OR detached_at >= attached_at)
);
-- un équipement ne peut être que dans UN kit à la fois
CREATE UNIQUE INDEX ux_kit_equipments_active
  ON kit_equipments(equipment_id) WHERE detached_at IS NULL;
-- pas de doublon dans le même kit
CREATE UNIQUE INDEX ux_kit_equipments_pair
  ON kit_equipments(kit_id, equipment_id) WHERE detached_at IS NULL;
```
La composition réelle est **historique** : détacher un composant ne supprime pas la ligne, il la date. On peut donc reconstituer « ce que contenait le kit au moment du scellement ».

### 3.3. Affectations et mouvements

```sql
CREATE TABLE assignments (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  reference            TEXT NOT NULL UNIQUE,      -- AFF-0005
  equipment_id         INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id               INTEGER REFERENCES kits(id) ON DELETE RESTRICT,
  beneficiary_member_id INTEGER REFERENCES members(id) ON DELETE RESTRICT,
  beneficiary_team_id   INTEGER REFERENCES teams(id) ON DELETE RESTRICT,
  status               TEXT NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('ACTIVE','RETOUR_EN_COURS','CLOTUREE')),
  assigned_at          TEXT NOT NULL,
  closed_at            TEXT,
  note                 TEXT NOT NULL DEFAULT '',
  created_by           INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  -- XOR objet
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  -- XOR bénéficiaire
  CHECK ((beneficiary_member_id IS NOT NULL) <> (beneficiary_team_id IS NOT NULL)),
  CHECK ((status = 'CLOTUREE') = (closed_at IS NOT NULL))
);
-- un seul objet sous affectation active
CREATE UNIQUE INDEX ux_assignments_equipment_active
  ON assignments(equipment_id) WHERE equipment_id IS NOT NULL AND status <> 'CLOTUREE';
CREATE UNIQUE INDEX ux_assignments_kit_active
  ON assignments(kit_id) WHERE kit_id IS NOT NULL AND status <> 'CLOTUREE';
```
Le `CHECK` XOR porté par la table est **le** point qui rend impossible l'affectation d'un objet à deux bénéficiaires ou d'un bénéficiaire à deux objets dans la même ligne. L'index partiel empêche deux affectations simultanées du même objet.

> Nommée `asset_movements` (et non `movements`) pour ne pas entrer en collision avec le journal existant. Voir §2.

```sql
CREATE TABLE asset_movements (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reference      TEXT NOT NULL UNIQUE,        -- MOV-2026-0064
  type           TEXT NOT NULL CHECK (type IN (
                   'ENTREE','SORTIE','TRANSFERT','AFFECTATION','RETOUR_AFFECTATION',
                   'TRANSFERT_MAINTENANCE','RETOUR_MAINTENANCE','RECEPTION')),
  equipment_id   INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id         INTEGER REFERENCES kits(id) ON DELETE RESTRICT,
  from_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  to_location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  manifest_id    INTEGER REFERENCES manifests(id) ON DELETE SET NULL,
  departure_id   INTEGER REFERENCES departures(id) ON DELETE SET NULL,
  maintenance_id INTEGER REFERENCES maintenance_orders(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'TERMINE'
                 CHECK (status IN ('EN_TRANSIT','TERMINE','RETOUR_EN_COURS','ANNULE')),
  occurred_at    TEXT NOT NULL,
  recorded_at    TEXT NOT NULL,
  recorded_by    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes          TEXT NOT NULL DEFAULT '',
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL))
);
```
`movements` porte **le physique**. `assignments` porte **l'administratif**. Aucune clé étrangère de l'un vers l'autre : le lien est événementiel (une affectation peut être créée sans mouvement, un mouvement peut exister sans affectation). C'est la traduction directe de la règle « séparer affectation administrative et mouvement physique ».

### 3.4. Chaîne manifeste → départ → réception

```sql
CREATE TABLE manifests (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  number                 TEXT NOT NULL UNIQUE,     -- MAN-2026-014
  equipment_id           INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id                 INTEGER REFERENCES kits(id) ON DELETE RESTRICT,
  origin_location_id     INTEGER REFERENCES locations(id) ON DELETE RESTRICT,
  destination_location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  status                 TEXT NOT NULL DEFAULT 'BROUILLON'
                         CHECK (status IN ('BROUILLON','SCELLE','EN_TRANSIT','RECEPTIONNE','ANNULE')),
  seal_number            TEXT UNIQUE,
  sealed_at              TEXT,
  sealed_by              INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  created_at             TEXT NOT NULL,
  created_by             INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  CHECK ((status IN ('SCELLE','EN_TRANSIT','RECEPTIONNE')) = (sealed_at IS NOT NULL))
);
```

```sql
CREATE TABLE manifest_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  included     INTEGER NOT NULL DEFAULT 1 CHECK (included IN (0,1)),
  UNIQUE (manifest_id, equipment_id)
);
```
- Un équipement sérialisé : **pas de colonne quantité**. La quantité expédiée vaut 1 par construction [CONFIRMÉ : demande explicite §5.4].
- `included = 0` conserve la trace d'une ligne retirée avant scellement sans la supprimer.

```sql
CREATE TABLE manifest_exclusions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT NOT NULL UNIQUE,          -- EXC-0008
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'EN_ATTENTE'
               CHECK (status IN ('EN_ATTENTE','VALIDEE','REJETEE')),
  decided_by   INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_at   TEXT NOT NULL,
  validated_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  validated_at TEXT,
  UNIQUE (manifest_id, equipment_id),
  CHECK ((status = 'EN_ATTENTE') = (validated_at IS NULL))
);
```

```sql
CREATE TABLE departures (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reference   TEXT NOT NULL UNIQUE,           -- DEP-0011
  manifest_id INTEGER NOT NULL UNIQUE REFERENCES manifests(id) ON DELETE RESTRICT,
  departed_at TEXT NOT NULL,
  declared_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  seal_number TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'PLANIFIE'
              CHECK (status IN ('PLANIFIE','A_DEPART','ANNULE')),
  created_at  TEXT NOT NULL
);
```
`manifest_id UNIQUE` : un manifeste a **au plus un** départ. Le `seal_number` du départ doit correspondre à celui du manifeste (trigger T-07).

```sql
CREATE TABLE receptions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT NOT NULL UNIQUE,          -- RCP-0003
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id) ON DELETE RESTRICT,
  departure_id INTEGER NOT NULL REFERENCES departures(id) ON DELETE RESTRICT,
  type         TEXT NOT NULL
               CHECK (type IN ('RECU','RECU_AVEC_RESERVE','REFUSE','A_CONFIRMER')),
  received_at  TEXT NOT NULL,
  location_id  INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  agent_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  comment      TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL
);

CREATE TABLE reception_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reception_id  INTEGER NOT NULL REFERENCES receptions(id) ON DELETE RESTRICT,
  equipment_id  INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  constat       TEXT NOT NULL
                CHECK (constat IN ('RECU','ABSENT','REFUSE','A_CONFIRMER')),
  comment       TEXT NOT NULL DEFAULT '',
  UNIQUE (reception_id, equipment_id)
);
```
`A_CONFIRMER` est un **constat de réception**, jamais une valeur de `presence`. Le CHECK l'interdit structurellement dans `equipments.presence`.

**Immutabilité** : `receptions` et `reception_lines` n'ont ni `updated_at` ni `deleted_at`, et les triggers T-08/T-09 bloquent `UPDATE`/`DELETE`. Conséquence : la confirmation d'un constat `A_CONFIRMER` doit produire **un nouvel événement** référençant le précédent. **[À ARBITRER]** (voir points métier §6).

### 3.5. Retours et résolutions

```sql
CREATE TABLE returns (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reference     TEXT NOT NULL UNIQUE,         -- RET-0046
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE RESTRICT,
  equipment_id  INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id        INTEGER REFERENCES kits(id) ON DELETE RESTRICT,
  returned_at   TEXT NOT NULL,
  location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'RETOUR_EN_COURS'
                CHECK (status IN ('RETOUR_EN_COURS','RETOUR_PARTIEL','CLOTURE')),
  note          TEXT NOT NULL DEFAULT '',
  created_by    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at     TEXT,
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL))
);

CREATE TABLE return_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id    INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  constat      TEXT NOT NULL CHECK (constat IN ('PRESENT','ABSENT','REFUSE')),
  comment      TEXT NOT NULL DEFAULT '',
  UNIQUE (return_id, equipment_id)
);
-- un composant ne peut être engagé que dans un seul retour ouvert
CREATE UNIQUE INDEX ux_return_lines_open
  ON return_lines(equipment_id)
  WHERE return_id IN (SELECT id FROM returns WHERE status <> 'CLOTURE');
```
> L'index partiel avec sous-requête est **accepté par SQLite** mais fragile à l'évolution. La version retenue en production sera un index partiel sur une colonne `open` maintenue par trigger, ou un trigger `BEFORE INSERT` (T-13). Voir le catalogue.

```sql
CREATE TABLE component_resolutions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  reference         TEXT NOT NULL UNIQUE,     -- RES-0011
  retour_composant_origine_id    INTEGER REFERENCES return_lines(id) ON DELETE RESTRICT,
  reception_composant_origine_id INTEGER REFERENCES reception_lines(id) ON DELETE RESTRICT,
  equipment_id      INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  resolution_type   TEXT NOT NULL
                    CHECK (resolution_type IN ('RETOUR_PHYSIQUE','REGULARISATION','REFORME')),
  justification     TEXT NOT NULL,
  document_id       INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'EN_COURS'
                    CHECK (status IN ('EN_COURS','RESOLU')),
  decided_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_at        TEXT NOT NULL,
  closed_at         TEXT,
  -- exactement une source de constat
  CHECK ((retour_composant_origine_id IS NOT NULL) <> (reception_composant_origine_id IS NOT NULL)),
  CHECK ((status = 'RESOLU') = (closed_at IS NOT NULL)),
  -- une régularisation exige une justification non vide (doublée par trigger T-15)
  CHECK (resolution_type <> 'REGULARISATION' OR length(trim(justification)) >= 10)
);
-- unicité de la résolution TERMINALE pour un constat donné
CREATE UNIQUE INDEX ux_resolution_retour_terminal
  ON component_resolutions(retour_composant_origine_id)
  WHERE status = 'RESOLU' AND retour_composant_origine_id IS NOT NULL;
CREATE UNIQUE INDEX ux_resolution_reception_terminal
  ON component_resolutions(reception_composant_origine_id)
  WHERE status = 'RESOLU' AND reception_composant_origine_id IS NOT NULL;
```
C'est **la** garantie demandée : un constat initial ne peut recevoir qu'une seule résolution terminale. Un `UPDATE` qui tente de passer une deuxième résolution à `RESOLU` échoue sur l'index unique.

### 3.6. Litiges

```sql
CREATE TABLE disputes (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  reference           TEXT NOT NULL UNIQUE,     -- LIT-0042
  equipment_id        INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  retour_composant_origine_id      INTEGER REFERENCES return_lines(id) ON DELETE RESTRICT,
  reception_composant_origine_id   INTEGER REFERENCES reception_lines(id) ON DELETE RESTRICT,
  constat             TEXT NOT NULL CHECK (constat IN ('ABSENT','REFUSE')),
  priority            TEXT NOT NULL DEFAULT 'MOYENNE'
                      CHECK (priority IN ('HAUTE','MOYENNE','BASSE')),
  status              TEXT NOT NULL DEFAULT 'OUVERT'
                      CHECK (status IN ('OUVERT','EN_COURS','CLOTURE')),
  opened_at           TEXT NOT NULL,
  opened_by           INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at           TEXT,
  closed_by           INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  decision            TEXT,
  comment             TEXT NOT NULL DEFAULT '',
  CHECK (retour_composant_origine_id IS NOT NULL OR reception_composant_origine_id IS NOT NULL),
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL)),
  CHECK (status <> 'CLOTURE' OR length(trim(coalesce(decision,''))) > 0)
);
-- un seul litige ouvert par équipement
CREATE UNIQUE INDEX ux_disputes_open_equipment
  ON disputes(equipment_id) WHERE status <> 'CLOTURE';
```
Un litige **clos** ne réapparaît pas : la contrainte d'unicité ne porte que sur les litiges ouverts, ce qui autorise l'historique. Une réception partielle ne peut donc pas faire disparaître le litige initial, et une nouvelle anomalie sur le même objet après clôture ouvre un nouveau litige — sans jamais réutiliser l'ancien.

```sql
CREATE TABLE dispute_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  dispute_id INTEGER NOT NULL REFERENCES disputes(id) ON DELETE RESTRICT,
  action     TEXT NOT NULL,
  comment    TEXT NOT NULL DEFAULT '',
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  actor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
```

### 3.7. Maintenance

```sql
CREATE TABLE maintenance_orders (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  reference          TEXT NOT NULL UNIQUE,      -- MNT-0031
  equipment_id       INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  intervention_type  TEXT NOT NULL,
  provider           TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'OUVERT'
                     CHECK (status IN ('OUVERT','EN_COURS','CLOTURE','ANNULE')),
  opened_at          TEXT NOT NULL,
  closed_at          TEXT,
  movement_id        INTEGER REFERENCES movements(id) ON DELETE SET NULL,
  diagnosis          TEXT NOT NULL DEFAULT '',
  returned_at        TEXT,
  verified_at        TEXT,
  verified_by        INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  verified_etat_physique TEXT,
  verification_note  TEXT NOT NULL DEFAULT '',
  created_by         INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK ((status IN ('CLOTURE','ANNULE')) = (closed_at IS NOT NULL)),
  CHECK (verified_at IS NULL OR verified_by IS NOT NULL)
);
```

B3.5.1 : `verified_at`, `verified_by`, `verified_etat_physique` et `verification_note` enregistrent la vérification serveur du retour de maintenance. La clôture exige cette vérification.
Règle de transition (T-16) : l'objet passe `EN_MAINTENANCE` à l'ouverture et **reste** `EN_MAINTENANCE` après réception si l'ordre n'est pas clos — c'est la disposition §5.8.

### 3.8. Consommables

```sql
CREATE TABLE consumables (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT NOT NULL UNIQUE,            -- CON-TONER-01
  name         TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT '',
  unit         TEXT NOT NULL DEFAULT 'unité',
  quantity     INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_quantity INTEGER NOT NULL DEFAULT 0 CHECK (min_quantity >= 0),
  location_id  INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE consumable_movements (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  consumable_id  INTEGER NOT NULL REFERENCES consumables(id) ON DELETE RESTRICT,
  type           TEXT NOT NULL CHECK (type IN ('ENTREE','SORTIE','AJUSTEMENT')),
  quantity_delta INTEGER NOT NULL,
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  reason         TEXT NOT NULL DEFAULT '',
  operator_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TEXT NOT NULL
);

CREATE TABLE kit_consumable_links (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_model_id  INTEGER REFERENCES kit_models(id) ON DELETE CASCADE,
  kit_id        INTEGER REFERENCES kits(id) ON DELETE CASCADE,
  consumable_id INTEGER NOT NULL REFERENCES consumables(id) ON DELETE RESTRICT,
  quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  CHECK ((kit_model_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  UNIQUE (kit_model_id, consumable_id),
  UNIQUE (kit_id, consumable_id)
);
```
Le mouvement de consommable **n'est pas** rétroactif : `quantity_after` est calculé par transaction et vérifié par trigger (T-17), le stock n'est jamais recalculé à la lecture.

### 3.9. Inventaires

```sql
CREATE TABLE inventories (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  reference            TEXT NOT NULL UNIQUE,    -- INV-2026-11
  perimeter_location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  status               TEXT NOT NULL DEFAULT 'EN_COURS'
                       CHECK (status IN ('EN_COURS','CLOTURE')),
  started_at           TEXT NOT NULL,
  closed_at            TEXT,
  responsible_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at           TEXT NOT NULL,
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL))
);

CREATE TABLE inventory_lines (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_id         INTEGER NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
  equipment_id         INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  expected_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  observed_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  constat              TEXT NOT NULL
                       CHECK (constat IN ('TROUVE','NON_TROUVE','ECART_LOCALISATION')),
  observed_at          TEXT NOT NULL,
  comment              TEXT NOT NULL DEFAULT '',
  UNIQUE (inventory_id, equipment_id),
  CHECK (constat <> 'ECART_LOCALISATION'
         OR observed_location_id IS NOT NULL)
);
```
`attendu / trouvés / écarts` **ne sont pas stockés** : ils sont calculés par la vue `v_inventory_summary`. C'est la correction directe de l'anomalie D-37/D-39/D-40.

### 3.10. Gouvernance

```sql
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL,
  actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module      TEXT NOT NULL,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   INTEGER,
  entity_ref  TEXT NOT NULL DEFAULT '',
  before_json TEXT,
  after_json  TEXT,
  ip          TEXT NOT NULL DEFAULT '',
  request_id  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_audit_time   ON audit_log(occurred_at DESC);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id);

CREATE TABLE reference_counters (
  scope      TEXT NOT NULL,     -- EQP, KIT, MAN, DEP, RCP, RET, RES, LIT, MNT, AFF, MOV, INV, EXC, CON
  year       INTEGER NOT NULL,  -- 0 si le préfixe ne porte pas d'année
  last_value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, year)
);
```
Génération de référence (service, dans une transaction `BEGIN IMMEDIATE`) :
```sql
INSERT INTO reference_counters(scope, year, last_value) VALUES ('EQP', 0, 1)
ON CONFLICT(scope, year) DO UPDATE SET last_value = last_value + 1
RETURNING last_value;
```
Puis formatage `EQP-` + `printf('%04d', v)`. Aucune course possible : SQLite sérialise les écritures.

```sql
CREATE TABLE documents (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT NOT NULL UNIQUE,
  entity_type  TEXT NOT NULL,          -- 'dispute', 'resolution', 'reception'...
  entity_id    INTEGER,
  filename     TEXT NOT NULL,
  mime_type    TEXT NOT NULL DEFAULT '',
  byte_size    INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
  sha256       TEXT,
  uploaded_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_at  TEXT NOT NULL
);
```
> **Limite explicite** : le `sha256` est calculé par Node avant insertion. **SQLite ne le revérifie pas.** Ce n'est donc pas une preuve d'intégrité vérifiée par la base, seulement une empreinte enregistrée. Toute vérification doit être faite par le service qui relit le fichier.

### 3.11. Tables existantes conservées

- `settings (key TEXT PK, value TEXT NOT NULL, updated_at TEXT)` — reprise + `updated_at`.
- `recaps` — conservée pour le bot existant, aucune nouvelle dépendance.
- `bot_messages` — conservée.
- `operators` — **dépréciée** : remplacée par `members` + `users`. Maintenue en lecture pour ne pas casser `src/bot.mjs` ; aucune écriture nouvelle. [CONFIRMÉ : `operators` est utilisée par le code actuel]

---

## 4. Diagramme des relations principales

```
categories ──┬─< equipments >── locations
             │        │  └── current_kit_id ──┐
             └─< kit_model_lines >── kit_models ──< kits >── locations
                                                    │
                              kit_equipments <──────┘
                                     │
                                 equipments ──< assignments >── members / teams
                                     │
                    manifests(1) ──< manifest_lines
                       │  └──< manifest_exclusions
                       │  └──(1) departures ──< receptions ──< reception_lines
                       │                                      │
                     movements                              component_resolutions
                                                             │
   returns ──< return_lines ──< component_resolutions         │
     │                            └── disputes ──< dispute_events
     └── assignments
```

---

## 5. Ce que le schéma rend **impossible** (et ce qu'il ne rend pas impossible)

| Règle | Mécanisme | Niveau |
|---|---|---|
| Un équipement dans deux kits | index unique partiel `ux_kit_equipments_active` | **Garanti** |
| Composition théorique confondue avec un kit réel | FK de `kit_model_lines` vers `categories`, jamais vers `equipments` | **Garanti** |
| Affectation à deux bénéficiaires | `CHECK` XOR | **Garanti** |
| Deux affectations actives du même objet | index unique partiel | **Garanti** |
| Un manifeste avec deux départs | `UNIQUE(manifest_id)` | **Garanti** |
| Constat sur objet exclu | **trigger** T-06 (pas exprimable en CHECK) | Protégé |
| Modification d'un manifeste scellé | **trigger** T-04/T-05 | Protégé |
| Deux résolutions terminales | index unique partiel | **Garanti** |
| Deux litiges ouverts sur le même objet | index unique partiel | **Garanti** |
| Litige clos sans décision | `CHECK` | **Garanti** |
| Retour clos avec composant non résolu | **trigger** T-13 | Protégé |
| Dernier admin désactivé | **trigger** T-11 + service | Protégé (avec réserve de concurrence) |
| `PERDU` + `DISPONIBLE` | **trigger** T-01 | Protégé (règle métier, pas structurelle) |
| Accès non autorisé à une API | **aucun** — SQLite n'a pas de RLS | Hors base, côté serveur |

---

## 6. Choix à valider (renvoi)

Les points suivants bloquent la rédaction définitive du DDL : `RETIRE`/`REFORME`, affectation d'un kit à une personne, exclusion après scellement, unicité des résolutions, retour partiel, sémantique `A_CONFIRMER`, permissions par rôle, format des références. Voir `POINTS_METIER_A_ARBITRER.md`, sections 1 à 8.

Le DDL complet, **documentaire et non exécuté**, est fourni dans `schema.cible.proposition.sql`.
