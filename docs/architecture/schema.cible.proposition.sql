-- ============================================================================
--  ATOS INVENTORY — SCHÉMA CIBLE (PROPOSITION DOCUMENTAIRE)
-- ============================================================================
--  ⚠️  CE FICHIER N'EST PAS EXÉCUTÉ ET NE REMPLACE PAS db/schema.sql.
--  ⚠️  Il n'a été appliqué ni à .data/inventaire.db ni à aucune base.
--  ⚠️  Aucune migration ne doit être lancée avant validation du schéma cible
--      et des points listés dans POINTS_METIER_A_ARBITRER.md.
--
--  Cible : SQLite (Node.js, node:sqlite). Aucun PostgreSQL / Supabase / D1.
--  Conventions : cf. SCHEMA_CIBLE_PROPOSITION.md §1.1.
--  Les triggers sont spécifiés dans CATALOGUE_TRIGGERS_VUES_PROPOSE.md.
--  Les vues sont fournies en fin de fichier (section 14).
--
--  Contenu : 38 tables proposées + 4 tables existantes conservées
--  (`items`, `kit_components`, `movements`, `operators`) = 42 objets au total.
--  La table cible des mouvements est nommée `asset_movements` pour éviter
--  toute collision avec la table `movements` existante (cf. MATRICE_MIGRATION.md).
--
--  Ordre de création : référentiels → comptes → parc → flux → qualité →
--  stock → inventaires → gouvernance → reprises de l'existant.
-- ============================================================================

PRAGMA foreign_keys = ON;      -- à exécuter à CHAQUE connexion (déjà présent dans src/db.mjs)
PRAGMA journal_mode = WAL;     -- déjà le cas
PRAGMA busy_timeout = 5000;    -- recommandé pour les écritures concurrentes

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. RÉFÉRENTIELS
-- ---------------------------------------------------------------------------

CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL UNIQUE,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

CREATE TABLE locations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL UNIQUE,
  city       TEXT    NOT NULL DEFAULT '',
  kind       TEXT    NOT NULL DEFAULT 'STOCK'
             CHECK (kind IN ('STOCK','SITE','ATELIER','PRESTATAIRE')),
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

CREATE TABLE teams (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT    NOT NULL UNIQUE,
  name             TEXT    NOT NULL UNIQUE,
  site_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  lead_member_id   INTEGER REFERENCES members(id)  ON DELETE SET NULL,
  status           TEXT    NOT NULL DEFAULT 'ACTIVE'
                   CHECK (status IN ('ACTIVE','SUSPENDUE')),
  created_at       TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL
);

CREATE TABLE members (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL UNIQUE,
  first_name TEXT    NOT NULL,
  last_name  TEXT    NOT NULL,
  function   TEXT    NOT NULL DEFAULT '',
  email      TEXT,
  phone      TEXT    NOT NULL DEFAULT '',
  team_id    INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  status     TEXT    NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF','INACTIF')),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL,
  CHECK (email IS NULL OR (email LIKE '%_@_%.__%' AND length(email) <= 254))
);

CREATE INDEX ix_members_team ON members(team_id);
CREATE INDEX ix_members_status ON members(status);

CREATE TABLE roles (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  code  TEXT    NOT NULL UNIQUE
        CHECK (code IN ('ADMINISTRATEUR','GESTIONNAIRE','MAGASINIER','TECHNICIEN','LECTEUR')),
  label TEXT    NOT NULL,
  rank  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE role_permissions (
  role_id   INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module    TEXT    NOT NULL,
  can_read  INTEGER NOT NULL DEFAULT 0 CHECK (can_read  IN (0,1)),
  can_write INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0,1)),
  PRIMARY KEY (role_id, module),
  CHECK (can_write = 0 OR can_read = 1)
);

-- ---------------------------------------------------------------------------
-- 2. COMPTES ET SESSIONS
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT    NOT NULL DEFAULT '',
  password_hash TEXT    NOT NULL,
  role_id       INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  member_id     INTEGER REFERENCES members(id) ON DELETE SET NULL,
  status        TEXT    NOT NULL DEFAULT 'ACTIF' CHECK (status IN ('ACTIF','INACTIF')),
  last_login_at TEXT,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);

CREATE INDEX ix_users_role ON users(role_id);
CREATE INDEX ix_users_status ON users(status);

CREATE TABLE sessions (
  id         TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL,
  expires_at TEXT    NOT NULL,
  revoked_at TEXT,
  ip         TEXT    NOT NULL DEFAULT '',
  user_agent TEXT    NOT NULL DEFAULT ''
);

CREATE INDEX ix_sessions_user ON sessions(user_id);
CREATE INDEX ix_sessions_expiry ON sessions(expires_at);

-- ---------------------------------------------------------------------------
-- 3. PARC : ÉQUIPEMENTS, MODÈLES, KITS
-- ---------------------------------------------------------------------------

CREATE TABLE equipments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reference      TEXT    NOT NULL UNIQUE,
  name           TEXT    NOT NULL,
  category_id    INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  brand          TEXT    NOT NULL DEFAULT '',
  model          TEXT    NOT NULL DEFAULT '',
  serial         TEXT,
  location_id    INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  etat_physique  TEXT    NOT NULL DEFAULT 'BON'
                 CHECK (etat_physique IN ('NEUF','BON','USAGE','A_REPARER','HORS_SERVICE')),
  presence       TEXT    NOT NULL DEFAULT 'PRESENT'
                 CHECK (presence IN ('PRESENT','NON_LOCALISE','PERDU','VOLE')),
  statut_gestion TEXT    NOT NULL DEFAULT 'DISPONIBLE'
                 CHECK (statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT',
                                           'EN_TRANSIT','EN_MAINTENANCE','RETIRE')),
  current_kit_id INTEGER REFERENCES kits(id) ON DELETE SET NULL,
  cpu            TEXT    NOT NULL DEFAULT '',
  ram            TEXT    NOT NULL DEFAULT '',
  storage        TEXT    NOT NULL DEFAULT '',
  usb_ports      INTEGER NOT NULL DEFAULT 0 CHECK (usb_ports >= 0),
  notes          TEXT    NOT NULL DEFAULT '',
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);

CREATE UNIQUE INDEX ux_equipments_serial
  ON equipments(serial) WHERE serial IS NOT NULL AND serial <> '';
CREATE INDEX ix_equipments_statut   ON equipments(statut_gestion);
CREATE INDEX ix_equipments_presence ON equipments(presence);
CREATE INDEX ix_equipments_etat     ON equipments(etat_physique);
CREATE INDEX ix_equipments_category ON equipments(category_id);
CREATE INDEX ix_equipments_location ON equipments(location_id);
CREATE INDEX ix_equipments_kit      ON equipments(current_kit_id);

CREATE TABLE kit_models (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  status     TEXT    NOT NULL DEFAULT 'BROUILLON'
             CHECK (status IN ('BROUILLON','ACTIF','ARCHIVE')),
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL,
  UNIQUE (code, version)
);

CREATE TABLE kit_model_lines (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_model_id      INTEGER NOT NULL REFERENCES kit_models(id) ON DELETE CASCADE,
  category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  label             TEXT    NOT NULL,
  required_quantity INTEGER NOT NULL DEFAULT 1 CHECK (required_quantity > 0),
  UNIQUE (kit_model_id, category_id)
);

CREATE INDEX ix_kit_model_lines_model ON kit_model_lines(kit_model_id);

CREATE TABLE kits (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reference      TEXT    NOT NULL UNIQUE,
  name           TEXT    NOT NULL,
  kit_model_id   INTEGER NOT NULL REFERENCES kit_models(id) ON DELETE RESTRICT,
  location_id    INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  statut_gestion TEXT    NOT NULL DEFAULT 'DISPONIBLE'
                 CHECK (statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT',
                                           'EN_TRANSIT','EN_MAINTENANCE','RETIRE')),
  presence       TEXT    NOT NULL DEFAULT 'PRESENT'
                 CHECK (presence IN ('PRESENT','NON_LOCALISE','PERDU','VOLE')),
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);

CREATE INDEX ix_kits_model ON kits(kit_model_id);
CREATE INDEX ix_kits_location ON kits(location_id);
CREATE INDEX ix_kits_statut ON kits(statut_gestion);

CREATE TABLE kit_equipments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_id       INTEGER NOT NULL REFERENCES kits(id)       ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  attached_at  TEXT    NOT NULL,
  detached_at  TEXT,
  CHECK (detached_at IS NULL OR detached_at >= attached_at)
);

CREATE UNIQUE INDEX ux_kit_equipments_active
  ON kit_equipments(equipment_id) WHERE detached_at IS NULL;
CREATE UNIQUE INDEX ux_kit_equipments_pair
  ON kit_equipments(kit_id, equipment_id) WHERE detached_at IS NULL;
CREATE INDEX ix_kit_equipments_kit ON kit_equipments(kit_id);

-- ---------------------------------------------------------------------------
-- 4. AFFECTATIONS ET MOUVEMENTS
-- ---------------------------------------------------------------------------

CREATE TABLE assignments (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  reference             TEXT    NOT NULL UNIQUE,
  equipment_id          INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id                INTEGER REFERENCES kits(id)       ON DELETE RESTRICT,
  beneficiary_member_id INTEGER REFERENCES members(id)    ON DELETE RESTRICT,
  beneficiary_team_id   INTEGER REFERENCES teams(id)      ON DELETE RESTRICT,
  status                TEXT    NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE','RETOUR_EN_COURS','CLOTUREE')),
  assigned_at           TEXT    NOT NULL,
  closed_at             TEXT,
  note                  TEXT    NOT NULL DEFAULT '',
  created_by            INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  CHECK ((beneficiary_member_id IS NOT NULL) <> (beneficiary_team_id IS NOT NULL)),
  CHECK ((status = 'CLOTUREE') = (closed_at IS NOT NULL))
);

CREATE UNIQUE INDEX ux_assignments_equipment_active
  ON assignments(equipment_id)
  WHERE equipment_id IS NOT NULL AND status <> 'CLOTUREE';
CREATE UNIQUE INDEX ux_assignments_kit_active
  ON assignments(kit_id)
  WHERE kit_id IS NOT NULL AND status <> 'CLOTUREE';
CREATE INDEX ix_assignments_status ON assignments(status);

-- ---------------------------------------------------------------------------
-- 5. MANIFESTES, EXCLUSIONS, DÉPARTS
-- ---------------------------------------------------------------------------

CREATE TABLE manifests (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  number                  TEXT    NOT NULL UNIQUE,
  equipment_id            INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id                  INTEGER REFERENCES kits(id)       ON DELETE RESTRICT,
  origin_location_id      INTEGER REFERENCES locations(id)  ON DELETE RESTRICT,
  destination_location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  status                  TEXT    NOT NULL DEFAULT 'BROUILLON'
                          CHECK (status IN ('BROUILLON','SCELLE','EN_TRANSIT','RECEPTIONNE','ANNULE')),
  seal_number             TEXT    UNIQUE,
  sealed_at               TEXT,
  sealed_by               INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  created_at              TEXT    NOT NULL,
  created_by              INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  CHECK ((status IN ('SCELLE','EN_TRANSIT','RECEPTIONNE')) = (sealed_at IS NOT NULL))
);

CREATE INDEX ix_manifests_status ON manifests(status);
CREATE INDEX ix_manifests_destination ON manifests(destination_location_id);

CREATE TABLE manifest_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id)  ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  included     INTEGER NOT NULL DEFAULT 1 CHECK (included IN (0,1)),
  UNIQUE (manifest_id, equipment_id)
);

CREATE INDEX ix_manifest_lines_manifest ON manifest_lines(manifest_id);
CREATE INDEX ix_manifest_lines_equipment ON manifest_lines(equipment_id);

CREATE TABLE manifest_exclusions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT    NOT NULL UNIQUE,
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id)  ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  reason       TEXT    NOT NULL CHECK (length(trim(reason)) > 0),
  status       TEXT    NOT NULL DEFAULT 'EN_ATTENTE'
               CHECK (status IN ('EN_ATTENTE','VALIDEE','REJETEE')),
  decided_by   INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_at   TEXT    NOT NULL,
  validated_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  validated_at TEXT,
  UNIQUE (manifest_id, equipment_id),
  CHECK ((status = 'EN_ATTENTE') = (validated_at IS NULL))
);

CREATE TABLE departures (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reference   TEXT    NOT NULL UNIQUE,
  manifest_id INTEGER NOT NULL UNIQUE REFERENCES manifests(id) ON DELETE RESTRICT,
  departed_at TEXT    NOT NULL,
  declared_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  seal_number TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'PLANIFIE'
              CHECK (status IN ('PLANIFIE','A_DEPART','ANNULE')),
  created_at  TEXT    NOT NULL
);

-- ---------------------------------------------------------------------------
-- 6. RÉCEPTIONS
-- ---------------------------------------------------------------------------

CREATE TABLE receptions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT    NOT NULL UNIQUE,
  manifest_id  INTEGER NOT NULL REFERENCES manifests(id)  ON DELETE RESTRICT,
  departure_id INTEGER NOT NULL REFERENCES departures(id) ON DELETE RESTRICT,
  type         TEXT    NOT NULL
               CHECK (type IN ('RECU','RECU_AVEC_RESERVE','REFUSE','A_CONFIRMER')),
  received_at  TEXT    NOT NULL,
  location_id  INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  agent_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  comment      TEXT    NOT NULL DEFAULT '',
  created_at   TEXT    NOT NULL,
  -- Décision 3 : la confirmation d'un constat A_CONFIRMER produit un NOUVEL
  -- événement qui référence l'événement d'origine. Aucune mise à jour en place.
  parent_reception_id INTEGER REFERENCES receptions(id) ON DELETE RESTRICT
);

CREATE INDEX ix_receptions_manifest ON receptions(manifest_id);
CREATE INDEX ix_receptions_date ON receptions(received_at);

CREATE TABLE reception_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reception_id INTEGER NOT NULL REFERENCES receptions(id) ON DELETE RESTRICT,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  constat      TEXT    NOT NULL CHECK (constat IN ('RECU','ABSENT','REFUSE','A_CONFIRMER')),
  comment      TEXT    NOT NULL DEFAULT '',
  UNIQUE (reception_id, equipment_id)
);

CREATE INDEX ix_reception_lines_reception ON reception_lines(reception_id);

-- ---------------------------------------------------------------------------
-- 7. RETOURS ET RÉSOLUTIONS
-- ---------------------------------------------------------------------------

CREATE TABLE returns (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reference     TEXT    NOT NULL UNIQUE,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE RESTRICT,
  equipment_id  INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id        INTEGER REFERENCES kits(id)       ON DELETE RESTRICT,
  returned_at   TEXT    NOT NULL,
  location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  status        TEXT    NOT NULL DEFAULT 'RETOUR_EN_COURS'
                CHECK (status IN ('RETOUR_EN_COURS','RETOUR_PARTIEL','CLOTURE')),
  note          TEXT    NOT NULL DEFAULT '',
  created_by    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at     TEXT,
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL))
);

CREATE INDEX ix_returns_assignment ON returns(assignment_id);
CREATE INDEX ix_returns_status ON returns(status);

CREATE TABLE return_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id    INTEGER NOT NULL REFERENCES returns(id)     ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipments(id)  ON DELETE RESTRICT,
  constat      TEXT    NOT NULL CHECK (constat IN ('PRESENT','ABSENT','REFUSE')),
  comment      TEXT    NOT NULL DEFAULT '',
  UNIQUE (return_id, equipment_id)
);

CREATE INDEX ix_return_lines_equipment ON return_lines(equipment_id);

CREATE TABLE component_resolutions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  reference         TEXT    NOT NULL UNIQUE,
  retour_composant_origine_id    INTEGER REFERENCES return_lines(id)    ON DELETE RESTRICT,
  reception_composant_origine_id INTEGER REFERENCES reception_lines(id) ON DELETE RESTRICT,
  equipment_id      INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  resolution_type   TEXT    NOT NULL
                    CHECK (resolution_type IN ('RETOUR_PHYSIQUE','REGULARISATION','REFORME')),
  justification     TEXT    NOT NULL DEFAULT '',
  document_id       INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  status            TEXT    NOT NULL DEFAULT 'EN_COURS'
                    CHECK (status IN ('EN_COURS','RESOLU')),
  decided_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_at        TEXT    NOT NULL,
  closed_at         TEXT,
  CHECK ((retour_composant_origine_id IS NOT NULL) <> (reception_composant_origine_id IS NOT NULL)),
  CHECK ((status = 'RESOLU') = (closed_at IS NOT NULL)),
  -- Décision 1 : REFORME est une régularisation terminale, pas un statut.
  -- Décision 5 : une régularisation ou une réforme exige une justification écrite.
  CHECK (resolution_type NOT IN ('REGULARISATION','REFORME') OR length(trim(justification)) >= 10)
);

CREATE UNIQUE INDEX ux_resolution_retour_terminal
  ON component_resolutions(retour_composant_origine_id)
  WHERE status = 'RESOLU' AND retour_composant_origine_id IS NOT NULL;
CREATE UNIQUE INDEX ux_resolution_reception_terminal
  ON component_resolutions(reception_composant_origine_id)
  WHERE status = 'RESOLU' AND reception_composant_origine_id IS NOT NULL;
CREATE INDEX ix_resolutions_equipment ON component_resolutions(equipment_id);

-- ---------------------------------------------------------------------------
-- 8. LITIGES ET PREUVES
-- ---------------------------------------------------------------------------

CREATE TABLE disputes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  reference         TEXT    NOT NULL UNIQUE,
  equipment_id      INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  retour_composant_origine_id    INTEGER REFERENCES return_lines(id)    ON DELETE RESTRICT,
  reception_composant_origine_id INTEGER REFERENCES reception_lines(id) ON DELETE RESTRICT,
  constat           TEXT    NOT NULL CHECK (constat IN ('ABSENT','REFUSE')),
  priority          TEXT    NOT NULL DEFAULT 'MOYENNE'
                    CHECK (priority IN ('HAUTE','MOYENNE','BASSE')),
  status            TEXT    NOT NULL DEFAULT 'OUVERT'
                    CHECK (status IN ('OUVERT','EN_COURS','CLOTURE')),
  opened_at         TEXT    NOT NULL,
  opened_by         INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at         TEXT,
  closed_by         INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  decision          TEXT,
  comment           TEXT    NOT NULL DEFAULT '',
  CHECK (retour_composant_origine_id IS NOT NULL OR reception_composant_origine_id IS NOT NULL),
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL)),
  CHECK (status <> 'CLOTURE' OR length(trim(coalesce(decision,''))) > 0)
);

CREATE UNIQUE INDEX ux_disputes_open_equipment
  ON disputes(equipment_id) WHERE status <> 'CLOTURE';
CREATE INDEX ix_disputes_status ON disputes(status);

CREATE TABLE dispute_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dispute_id  INTEGER NOT NULL REFERENCES disputes(id) ON DELETE RESTRICT,
  action      TEXT    NOT NULL,
  comment     TEXT    NOT NULL DEFAULT '',
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  actor_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at  TEXT    NOT NULL
);

CREATE INDEX ix_dispute_events_dispute ON dispute_events(dispute_id);

CREATE TABLE documents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reference   TEXT    NOT NULL UNIQUE,
  entity_type TEXT    NOT NULL,
  entity_id   INTEGER,
  filename    TEXT    NOT NULL,
  mime_type   TEXT    NOT NULL DEFAULT '',
  byte_size   INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
  sha256      TEXT,
  uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_at TEXT    NOT NULL
);

CREATE INDEX ix_documents_entity ON documents(entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- 9. MAINTENANCE
-- ---------------------------------------------------------------------------

CREATE TABLE maintenance_orders (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  reference         TEXT    NOT NULL UNIQUE,
  equipment_id      INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  intervention_type TEXT    NOT NULL,
  provider          TEXT    NOT NULL DEFAULT '',
  status            TEXT    NOT NULL DEFAULT 'OUVERT'
                    CHECK (status IN ('OUVERT','EN_COURS','CLOTURE','ANNULE')),
  opened_at         TEXT    NOT NULL,
  closed_at         TEXT,
  movement_id       INTEGER REFERENCES asset_movements(id) ON DELETE SET NULL,
  diagnosis         TEXT    NOT NULL DEFAULT '',
  returned_at       TEXT,
  verified_at       TEXT,
  verified_by       INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  verified_etat_physique TEXT,
  verification_note TEXT    NOT NULL DEFAULT '',
  created_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  CHECK ((status IN ('CLOTURE','ANNULE')) = (closed_at IS NOT NULL)),
  CHECK (verified_at IS NULL OR verified_by IS NOT NULL)
);

CREATE INDEX ix_maintenance_equipment ON maintenance_orders(equipment_id);
CREATE INDEX ix_maintenance_status ON maintenance_orders(status);

-- ---------------------------------------------------------------------------
-- 10. MOUVEMENTS (physique)
-- ---------------------------------------------------------------------------

-- Nommée `asset_movements` et non `movements` : la table `movements` existe
-- déjà dans le schéma actuel (journal des mises à jour, utilisé par le bot).
-- Un changement de nom de l'existant serait une opération lourde ; on évite la
-- collision par un nom distinct, sans toucher aux données existantes.
CREATE TABLE asset_movements (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  reference        TEXT    NOT NULL UNIQUE,
  type             TEXT    NOT NULL CHECK (type IN (
                     'ENTREE','SORTIE','TRANSFERT','AFFECTATION','RETOUR_AFFECTATION',
                     'TRANSFERT_MAINTENANCE','RETOUR_MAINTENANCE','RECEPTION')),
  equipment_id     INTEGER REFERENCES equipments(id) ON DELETE RESTRICT,
  kit_id           INTEGER REFERENCES kits(id)       ON DELETE RESTRICT,
  from_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  to_location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  manifest_id      INTEGER REFERENCES manifests(id)  ON DELETE SET NULL,
  departure_id     INTEGER REFERENCES departures(id) ON DELETE SET NULL,
  maintenance_id   INTEGER REFERENCES maintenance_orders(id) ON DELETE SET NULL,
  status           TEXT    NOT NULL DEFAULT 'TERMINE'
                   CHECK (status IN ('EN_TRANSIT','TERMINE','RETOUR_EN_COURS','ANNULE')),
  occurred_at      TEXT    NOT NULL,
  recorded_at      TEXT    NOT NULL,
  recorded_by      INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes            TEXT    NOT NULL DEFAULT '',
  CHECK ((equipment_id IS NOT NULL) <> (kit_id IS NOT NULL))
);

CREATE INDEX ix_asset_movements_equipment ON asset_movements(equipment_id, occurred_at DESC);
CREATE INDEX ix_asset_movements_kit ON asset_movements(kit_id, occurred_at DESC);
CREATE INDEX ix_asset_movements_date ON asset_movements(occurred_at DESC);
CREATE INDEX ix_asset_movements_manifest ON asset_movements(manifest_id);

-- ---------------------------------------------------------------------------
-- 11. CONSOMMABLES
-- ---------------------------------------------------------------------------

CREATE TABLE consumables (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reference    TEXT    NOT NULL UNIQUE,
  name         TEXT    NOT NULL,
  category     TEXT    NOT NULL DEFAULT '',
  unit         TEXT    NOT NULL DEFAULT 'unité',
  quantity     INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_quantity INTEGER NOT NULL DEFAULT 0 CHECK (min_quantity >= 0),
  location_id  INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);

CREATE TABLE consumable_movements (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  consumable_id  INTEGER NOT NULL REFERENCES consumables(id) ON DELETE RESTRICT,
  type           TEXT    NOT NULL CHECK (type IN ('ENTREE','SORTIE','AJUSTEMENT')),
  quantity_delta INTEGER NOT NULL,
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  reason         TEXT    NOT NULL DEFAULT '',
  operator_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TEXT    NOT NULL
);

CREATE INDEX ix_consumable_movements_consumable
  ON consumable_movements(consumable_id, created_at DESC);

CREATE TABLE kit_consumable_links (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kit_model_id  INTEGER REFERENCES kit_models(id)  ON DELETE CASCADE,
  kit_id        INTEGER REFERENCES kits(id)        ON DELETE CASCADE,
  consumable_id INTEGER NOT NULL REFERENCES consumables(id) ON DELETE RESTRICT,
  quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  CHECK ((kit_model_id IS NOT NULL) <> (kit_id IS NOT NULL)),
  UNIQUE (kit_model_id, consumable_id),
  UNIQUE (kit_id, consumable_id)
);

-- ---------------------------------------------------------------------------
-- 12. INVENTAIRES
-- ---------------------------------------------------------------------------

CREATE TABLE inventories (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  reference             TEXT    NOT NULL UNIQUE,
  perimeter_location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  status                TEXT    NOT NULL DEFAULT 'EN_COURS'
                        CHECK (status IN ('EN_COURS','CLOTURE')),
  started_at            TEXT    NOT NULL,
  closed_at             TEXT,
  responsible_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at            TEXT    NOT NULL,
  CHECK ((status = 'CLOTURE') = (closed_at IS NOT NULL))
);

CREATE TABLE inventory_lines (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_id         INTEGER NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
  equipment_id         INTEGER NOT NULL REFERENCES equipments(id) ON DELETE RESTRICT,
  expected_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  observed_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  constat              TEXT    NOT NULL
                       CHECK (constat IN ('TROUVE','NON_TROUVE','ECART_LOCALISATION')),
  observed_at          TEXT    NOT NULL,
  comment              TEXT    NOT NULL DEFAULT '',
  UNIQUE (inventory_id, equipment_id),
  CHECK (constat <> 'ECART_LOCALISATION' OR observed_location_id IS NOT NULL)
);

CREATE INDEX ix_inventory_lines_inventory ON inventory_lines(inventory_id);

-- ---------------------------------------------------------------------------
-- 13. GOUVERNANCE ET REPRISES DE L'EXISTANT
-- ---------------------------------------------------------------------------

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT    NOT NULL,
  actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  module      TEXT    NOT NULL,
  action      TEXT    NOT NULL,
  entity_type TEXT    NOT NULL,
  entity_id   INTEGER,
  entity_ref  TEXT    NOT NULL DEFAULT '',
  before_json TEXT,
  after_json  TEXT,
  ip          TEXT    NOT NULL DEFAULT '',
  request_id  TEXT    NOT NULL DEFAULT ''
);

CREATE INDEX ix_audit_time   ON audit_log(occurred_at DESC);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX ix_audit_actor  ON audit_log(actor_id);

CREATE TABLE reference_counters (
  scope      TEXT    NOT NULL,
  year       INTEGER NOT NULL DEFAULT 0,
  last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  PRIMARY KEY (scope, year)
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT
);

-- Conservées telles quelles : le bot et l'API actuelle en dépendent.
-- NOTE : ces deux tables référencent `items`, qui appartient au schéma actuel
-- et reste en place (déprécié mais non supprimé). Voir MATRICE_MIGRATION.md.
CREATE TABLE recaps (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  scope        TEXT NOT NULL CHECK (scope IN ('ITEM','PERIOD','GLOBAL')),
  item_id      INTEGER REFERENCES items(id) ON DELETE CASCADE,
  period_start TEXT,
  period_end   TEXT,
  body         TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE bot_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  role       TEXT NOT NULL CHECK (role IN ('USER','BOT')),
  body       TEXT NOT NULL,
  intent     TEXT NOT NULL DEFAULT '',
  item_id    INTEGER REFERENCES items(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

COMMIT;

-- ============================================================================
-- 14. VUES PROPOSÉES (spécifications détaillées : CATALOGUE_TRIGGERS_VUES_PROPOSE.md)
-- ============================================================================

CREATE VIEW v_equipment_overview AS
SELECT
  e.id, e.reference, e.name, e.brand, e.model, e.serial,
  c.name AS category, l.name AS location,
  e.etat_physique, e.presence, e.statut_gestion,
  k.reference AS kit_reference,
  (SELECT a.reference FROM assignments a
    WHERE a.equipment_id = e.id AND a.status <> 'CLOTUREE' LIMIT 1) AS assignment_reference,
  (SELECT m.reference FROM maintenance_orders m
    WHERE m.equipment_id = e.id AND m.status IN ('OUVERT','EN_COURS') LIMIT 1) AS maintenance_reference,
  (SELECT COUNT(*) FROM disputes d
    WHERE d.equipment_id = e.id AND d.status <> 'CLOTURE') AS open_disputes
FROM equipments e
LEFT JOIN categories c ON c.id = e.category_id
LEFT JOIN locations  l ON l.id = e.location_id
LEFT JOIN kits       k ON k.id = e.current_kit_id;

CREATE VIEW v_kit_composition AS
SELECT
  k.id AS kit_id, k.reference AS kit_reference,
  e.id AS equipment_id, e.reference AS equipment_reference, e.name AS equipment_name,
  c.name AS category, ke.attached_at, ke.detached_at
FROM kits k
JOIN kit_equipments ke ON ke.kit_id = k.id
JOIN equipments e      ON e.id = ke.equipment_id
LEFT JOIN categories c ON c.id = e.category_id;

CREATE VIEW v_kit_completeness AS
SELECT
  k.id AS kit_id, k.reference, k.name,
  km.code AS model_code,
  (SELECT COALESCE(SUM(l.required_quantity),0)
     FROM kit_model_lines l WHERE l.kit_model_id = km.id) AS expected_quantity,
  (SELECT COUNT(*) FROM kit_equipments ke
     WHERE ke.kit_id = k.id AND ke.detached_at IS NULL) AS present_quantity,
  (SELECT COALESCE(SUM(l.required_quantity),0)
     FROM kit_model_lines l WHERE l.kit_model_id = km.id)
  - (SELECT COUNT(*) FROM kit_equipments ke
       WHERE ke.kit_id = k.id AND ke.detached_at IS NULL) AS missing_quantity
FROM kits k
JOIN kit_models km ON km.id = k.kit_model_id;

CREATE VIEW v_active_assignments AS
SELECT a.id, a.reference, a.status, a.assigned_at, a.closed_at,
       COALESCE(e.reference, k.reference) AS object_reference,
       CASE WHEN a.equipment_id IS NOT NULL THEN 'EQUIPEMENT' ELSE 'KIT' END AS object_type,
       COALESCE(m.first_name || ' ' || m.last_name, t.name) AS beneficiary,
       CASE WHEN a.beneficiary_member_id IS NOT NULL THEN 'PERSONNE' ELSE 'EQUIPE' END AS beneficiary_type
FROM assignments a
LEFT JOIN equipments e ON e.id = a.equipment_id
LEFT JOIN kits       k ON k.id = a.kit_id
LEFT JOIN members    m ON m.id = a.beneficiary_member_id
LEFT JOIN teams      t ON t.id = a.beneficiary_team_id
WHERE a.status <> 'CLOTUREE';

CREATE VIEW v_manifest_summary AS
SELECT
  m.id, m.number, m.status, m.seal_number, m.sealed_at, m.created_at,
  COALESCE(e.reference, k.reference) AS object_reference,
  lo.name AS origin, ld.name AS destination,
  (SELECT COUNT(*) FROM manifest_lines ml WHERE ml.manifest_id = m.id AND ml.included = 1) AS included_lines,
  (SELECT COUNT(*) FROM manifest_exclusions x
     WHERE x.manifest_id = m.id AND x.status <> 'REJETEE') AS exclusions,
  d.reference AS departure_reference, d.status AS departure_status,
  r.reference AS reception_reference, r.type AS reception_type
FROM manifests m
LEFT JOIN equipments e ON e.id = m.equipment_id
LEFT JOIN kits       k ON k.id = m.kit_id
LEFT JOIN locations lo ON lo.id = m.origin_location_id
LEFT JOIN locations ld ON ld.id = m.destination_location_id
LEFT JOIN departures d ON d.manifest_id = m.id
LEFT JOIN receptions r ON r.manifest_id = m.id;

CREATE VIEW v_reception_summary AS
SELECT r.id, r.reference, r.type, r.received_at, m.number AS manifest_number,
       COUNT(rl.id) AS lines_total,
       SUM(CASE WHEN rl.constat = 'RECU' THEN 1 ELSE 0 END) AS lines_received,
       SUM(CASE WHEN rl.constat = 'ABSENT' THEN 1 ELSE 0 END) AS lines_absent,
       SUM(CASE WHEN rl.constat = 'REFUSE' THEN 1 ELSE 0 END) AS lines_refused,
       SUM(CASE WHEN rl.constat = 'A_CONFIRMER' THEN 1 ELSE 0 END) AS lines_pending
FROM receptions r
LEFT JOIN reception_lines rl ON rl.reception_id = r.id
LEFT JOIN manifests m ON m.id = r.manifest_id
GROUP BY r.id;

CREATE VIEW v_return_progress AS
SELECT ret.id, ret.reference, ret.status, ret.returned_at, ret.closed_at,
       a.reference AS assignment_reference,
       COALESCE(e.reference, k.reference) AS object_reference,
       COUNT(rl.id) AS lines_total,
       SUM(CASE WHEN rl.constat = 'PRESENT' THEN 1 ELSE 0 END) AS lines_present,
       SUM(CASE WHEN rl.constat <> 'PRESENT' THEN 1 ELSE 0 END) AS lines_irregular,
       SUM(CASE WHEN rl.constat <> 'PRESENT'
                 AND NOT EXISTS (SELECT 1 FROM component_resolutions cr
                                  WHERE cr.retour_composant_origine_id = rl.id AND cr.status = 'RESOLU')
                THEN 1 ELSE 0 END) AS lines_unresolved
FROM returns ret
JOIN assignments a ON a.id = ret.assignment_id
LEFT JOIN equipments e ON e.id = ret.equipment_id
LEFT JOIN kits       k ON k.id = ret.kit_id
LEFT JOIN return_lines rl ON rl.return_id = ret.id
GROUP BY ret.id;

CREATE VIEW v_open_disputes AS
SELECT d.id, d.reference, e.reference AS equipment_reference, e.name AS equipment_name,
       d.constat, d.priority, d.status, d.opened_at, d.comment
FROM disputes d
JOIN equipments e ON e.id = d.equipment_id
WHERE d.status <> 'CLOTURE';

CREATE VIEW v_stock_alerts AS
SELECT c.id, c.reference, c.name, c.quantity, c.min_quantity, l.name AS location,
       (c.min_quantity - c.quantity) AS shortage
FROM consumables c
LEFT JOIN locations l ON l.id = c.location_id
WHERE c.quantity <= c.min_quantity;

CREATE VIEW v_inventory_summary AS
SELECT i.id, i.reference, i.status, i.started_at, i.closed_at, l.name AS perimeter,
       COUNT(il.id) AS lines_total,
       SUM(CASE WHEN il.constat = 'TROUVE' THEN 1 ELSE 0 END) AS found,
       SUM(CASE WHEN il.constat <> 'TROUVE' THEN 1 ELSE 0 END) AS gaps
FROM inventories i
LEFT JOIN inventory_lines il ON il.inventory_id = i.id
LEFT JOIN locations l ON l.id = i.perimeter_location_id
GROUP BY i.id;

CREATE VIEW v_maintenance_open AS
SELECT m.id, m.reference, e.reference AS equipment_reference, e.name AS equipment_name,
       m.intervention_type, m.provider, m.status, m.opened_at
FROM maintenance_orders m
JOIN equipments e ON e.id = m.equipment_id
WHERE m.status IN ('OUVERT','EN_COURS');

CREATE VIEW v_dashboard_kpis AS
SELECT
  (SELECT COUNT(*) FROM equipments) AS equipments_total,
  (SELECT COUNT(*) FROM equipments WHERE statut_gestion = 'DISPONIBLE') AS equipments_available,
  (SELECT COUNT(*) FROM equipments WHERE statut_gestion = 'DANS_KIT')   AS equipments_in_kit,
  (SELECT COUNT(*) FROM equipments WHERE statut_gestion = 'EN_TRANSIT') AS equipments_in_transit,
  (SELECT COUNT(*) FROM equipments WHERE statut_gestion = 'EN_MAINTENANCE') AS equipments_in_maintenance,
  (SELECT COUNT(*) FROM v_kit_completeness WHERE missing_quantity > 0) AS kits_incomplete,
  (SELECT COUNT(*) FROM disputes WHERE status <> 'CLOTURE') AS open_disputes,
  (SELECT COUNT(*) FROM consumables WHERE quantity <= min_quantity) AS stock_alerts,
  (SELECT COUNT(*) FROM returns WHERE status <> 'CLOTURE') AS open_returns,
  (SELECT COUNT(*) FROM inventories WHERE status = 'EN_COURS') AS inventories_open;

CREATE VIEW v_audit_recent AS
SELECT a.id, a.occurred_at, u.username AS actor, a.module, a.action,
       a.entity_type, a.entity_ref, a.ip
FROM audit_log a
LEFT JOIN users u ON u.id = a.actor_id
ORDER BY a.occurred_at DESC
LIMIT 200;

CREATE VIEW v_equipment_history AS
SELECT m.id, m.reference AS movement_reference, e.reference AS equipment_reference,
       m.type, m.occurred_at, lo.name AS origin, ld.name AS destination, m.status
FROM asset_movements m
JOIN equipments e     ON e.id  = m.equipment_id
LEFT JOIN locations lo ON lo.id = m.from_location_id
LEFT JOIN locations ld ON ld.id = m.to_location_id
ORDER BY m.occurred_at DESC;

CREATE VIEW v_reception_line_detail AS
SELECT rl.id, r.reference AS reception_reference, mf.number AS manifest_number,
       e.reference AS equipment_reference, e.name AS equipment_name,
       rl.constat, rl.comment, rl.reception_id
FROM reception_lines rl
JOIN receptions r  ON r.id  = rl.reception_id
JOIN manifests  mf ON mf.id = r.manifest_id
JOIN equipments e  ON e.id  = rl.equipment_id;

CREATE VIEW v_resolution_pending AS
SELECT 'RETOUR' AS source, rl.id AS source_line_id, rl.return_id AS parent_id,
       rl.equipment_id, e.reference AS equipment_reference, rl.constat
FROM return_lines rl
JOIN equipments e ON e.id = rl.equipment_id
WHERE rl.constat <> 'PRESENT'
  AND NOT EXISTS (SELECT 1 FROM component_resolutions cr
                   WHERE cr.retour_composant_origine_id = rl.id AND cr.status = 'RESOLU')
UNION ALL
SELECT 'RECEPTION' AS source, rcl.id AS source_line_id, rcl.reception_id AS parent_id,
       rcl.equipment_id, e.reference AS equipment_reference, rcl.constat
FROM reception_lines rcl
JOIN equipments e ON e.id = rcl.equipment_id
WHERE rcl.constat IN ('ABSENT','REFUSE')
  AND NOT EXISTS (SELECT 1 FROM component_resolutions cr
                   WHERE cr.reception_composant_origine_id = rcl.id AND cr.status = 'RESOLU');

-- ============================================================================
-- 15. TRIGGERS (T-01 … T-22) — cf. CATALOGUE_TRIGGERS_VUES_PROPOSE.md
-- ============================================================================

-- T-01
CREATE TRIGGER trg_equipments_axes_coherence
BEFORE UPDATE OF presence, statut_gestion, current_kit_id ON equipments
WHEN (NEW.presence IN ('PERDU','VOLE') AND NEW.statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT'))
   OR (NEW.presence IN ('PERDU','VOLE') AND NEW.current_kit_id IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'présence incompatible avec le statut de gestion');
END;

-- T-02
CREATE TRIGGER trg_equipments_kit_consistency
BEFORE UPDATE OF current_kit_id, statut_gestion ON equipments
WHEN (NEW.current_kit_id IS NOT NULL AND NEW.statut_gestion <> 'DANS_KIT')
   OR (NEW.current_kit_id IS NULL AND NEW.statut_gestion = 'DANS_KIT')
BEGIN
  SELECT RAISE(ABORT, 'kit et statut de gestion incohérents');
END;

-- T-03
CREATE TRIGGER trg_kit_equipments_sync_insert
AFTER INSERT ON kit_equipments
WHEN NEW.detached_at IS NULL
BEGIN
  UPDATE equipments SET current_kit_id = NEW.kit_id, statut_gestion = 'DANS_KIT', updated_at = NEW.attached_at
  WHERE id = NEW.equipment_id;
END;

CREATE TRIGGER trg_kit_equipments_sync_detach
AFTER UPDATE OF detached_at ON kit_equipments
WHEN NEW.detached_at IS NOT NULL AND OLD.detached_at IS NULL
BEGIN
  UPDATE equipments SET current_kit_id = NULL, statut_gestion = 'DISPONIBLE', updated_at = NEW.detached_at
  WHERE id = NEW.equipment_id AND statut_gestion = 'DANS_KIT' AND current_kit_id = NEW.kit_id;
END;

-- T-04
CREATE TRIGGER trg_manifest_lines_immutable_insert
BEFORE INSERT ON manifest_lines
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : contenu figé');
END;

CREATE TRIGGER trg_manifest_lines_immutable_update
BEFORE UPDATE ON manifest_lines
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : contenu figé');
END;

CREATE TRIGGER trg_manifest_lines_immutable_delete
BEFORE DELETE ON manifest_lines
WHEN (SELECT status FROM manifests WHERE id = OLD.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : contenu figé');
END;

-- T-05
CREATE TRIGGER trg_manifest_seal_guard
BEFORE UPDATE OF status ON manifests
WHEN NEW.status = 'SCELLE' AND (
  NEW.seal_number IS NULL OR
  NOT EXISTS (SELECT 1 FROM manifest_lines WHERE manifest_id = NEW.id AND included = 1) OR
  EXISTS (SELECT 1 FROM manifest_exclusions WHERE manifest_id = NEW.id AND status = 'EN_ATTENTE')
)
BEGIN
  SELECT RAISE(ABORT, 'scellement impossible');
END;

-- T-06
CREATE TRIGGER trg_manifest_exclusion_rules_insert
BEFORE INSERT ON manifest_exclusions
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'BROUILLON'
   OR NOT EXISTS (SELECT 1 FROM manifest_lines WHERE manifest_id = NEW.manifest_id AND equipment_id = NEW.equipment_id)
BEGIN
  SELECT RAISE(ABORT, 'exclusion non autorisée');
END;

CREATE TRIGGER trg_manifest_exclusion_rules_update_status
BEFORE UPDATE OF status ON manifest_exclusions
WHEN (NEW.status <> 'EN_ATTENTE' AND (NEW.validated_by IS NULL OR NEW.validated_at IS NULL))
   OR (OLD.status <> 'EN_ATTENTE' AND NEW.status = 'EN_ATTENTE')
BEGIN
  SELECT RAISE(ABORT, 'transition d''exclusion non conforme');
END;

CREATE TRIGGER trg_manifest_exclusion_rules_after_validate
AFTER UPDATE OF status ON manifest_exclusions
WHEN NEW.status = 'VALIDEE'
BEGIN
  UPDATE manifest_lines SET included = 0 WHERE manifest_id = NEW.manifest_id AND equipment_id = NEW.equipment_id;
END;

-- T-07
CREATE TRIGGER trg_departure_guard_insert
BEFORE INSERT ON departures
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'SCELLE'
   OR (SELECT seal_number FROM manifests WHERE id = NEW.manifest_id) <> NEW.seal_number
   OR (SELECT sealed_at FROM manifests WHERE id = NEW.manifest_id) > NEW.departed_at
BEGIN
  SELECT RAISE(ABORT, 'départ incompatible avec le scellement');
END;

CREATE TRIGGER trg_departure_guard_after_insert
AFTER INSERT ON departures
BEGIN
  UPDATE manifests SET status = 'EN_TRANSIT' WHERE id = NEW.manifest_id;
END;

-- T-08
CREATE TRIGGER trg_receptions_immutable_update
BEFORE UPDATE ON receptions
BEGIN
  SELECT RAISE(ABORT, 'événement de réception immuable');
END;

CREATE TRIGGER trg_receptions_immutable_delete
BEFORE DELETE ON receptions
BEGIN
  SELECT RAISE(ABORT, 'événement de réception immuable');
END;

CREATE TRIGGER trg_reception_lines_immutable_update
BEFORE UPDATE ON reception_lines
BEGIN
  SELECT RAISE(ABORT, 'événement de réception immuable');
END;

CREATE TRIGGER trg_reception_lines_immutable_delete
BEFORE DELETE ON reception_lines
BEGIN
  SELECT RAISE(ABORT, 'événement de réception immuable');
END;

-- T-09
CREATE TRIGGER trg_reception_guard
BEFORE INSERT ON receptions
WHEN NOT EXISTS (SELECT 1 FROM departures WHERE id = NEW.departure_id)
   OR (SELECT manifest_id FROM departures WHERE id = NEW.departure_id) <> NEW.manifest_id
   OR (SELECT status FROM manifests WHERE id = NEW.manifest_id) NOT IN ('SCELLE','EN_TRANSIT')
   OR (SELECT departed_at FROM departures WHERE id = NEW.departure_id) > NEW.received_at
BEGIN
  SELECT RAISE(ABORT, 'réception sans départ valide');
END;

-- T-10
CREATE TRIGGER trg_reception_lines_guard
BEFORE INSERT ON reception_lines
WHEN NOT EXISTS (
      SELECT 1 FROM manifest_lines ml
      WHERE ml.manifest_id = (SELECT manifest_id FROM receptions WHERE id = NEW.reception_id)
        AND ml.equipment_id = NEW.equipment_id AND ml.included = 1
    )
   OR EXISTS (
      SELECT 1 FROM reception_lines rl
      WHERE rl.reception_id = NEW.reception_id AND rl.equipment_id = NEW.equipment_id
    )
BEGIN
  SELECT RAISE(ABORT, 'constat sur objet non expédié ou exclu');
END;

-- T-11
CREATE TRIGGER trg_last_admin_guard_update
BEFORE UPDATE OF status, role_id ON users
WHEN OLD.status = 'ACTIF'
  AND EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id AND code = 'ADMINISTRATEUR')
  AND (NEW.status <> 'ACTIF' OR NEW.role_id <> OLD.role_id)
  AND (SELECT COUNT(*) FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.code = 'ADMINISTRATEUR' AND u.status = 'ACTIF' AND u.id <> OLD.id) = 0
BEGIN
  SELECT RAISE(ABORT, 'dernier administrateur actif : opération interdite');
END;

CREATE TRIGGER trg_last_admin_guard_delete
BEFORE DELETE ON users
WHEN OLD.status = 'ACTIF'
  AND EXISTS (SELECT 1 FROM roles WHERE id = OLD.role_id AND code = 'ADMINISTRATEUR')
  AND (SELECT COUNT(*) FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.code = 'ADMINISTRATEUR' AND u.status = 'ACTIF' AND u.id <> OLD.id) = 0
BEGIN
  SELECT RAISE(ABORT, 'dernier administrateur actif : opération interdite');
END;

-- T-12
CREATE TRIGGER trg_team_lead_membership_insert
AFTER INSERT ON teams
WHEN NEW.lead_member_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM members WHERE id = NEW.lead_member_id AND team_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'le responsable doit être membre de l''équipe');
END;

CREATE TRIGGER trg_team_lead_membership_update
BEFORE UPDATE OF lead_member_id ON teams
WHEN NEW.lead_member_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM members WHERE id = NEW.lead_member_id AND team_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'le responsable doit être membre de l''équipe');
END;

-- T-13
CREATE TRIGGER trg_return_close_requires_resolutions
BEFORE UPDATE OF status ON returns
WHEN NEW.status = 'CLOTURE' AND EXISTS (
  SELECT 1 FROM return_lines rl
  WHERE rl.return_id = NEW.id AND rl.constat <> 'PRESENT'
    AND NOT EXISTS (SELECT 1 FROM component_resolutions cr
                    WHERE cr.retour_composant_origine_id = rl.id AND cr.status = 'RESOLU')
)
BEGIN
  SELECT RAISE(ABORT, 'composant non résolu : clôture impossible');
END;

-- T-14
CREATE TRIGGER trg_return_line_guard
BEFORE INSERT ON return_lines
WHEN EXISTS (
      SELECT 1 FROM return_lines rl JOIN returns r ON r.id = rl.return_id
      WHERE rl.equipment_id = NEW.equipment_id AND r.status <> 'CLOTURE' AND rl.return_id <> NEW.return_id
    )
   OR NOT EXISTS (
      SELECT 1 FROM returns r JOIN assignments a ON a.id = r.assignment_id
      WHERE r.id = NEW.return_id AND (
        (a.equipment_id IS NOT NULL AND a.equipment_id = NEW.equipment_id)
        OR (a.kit_id IS NOT NULL AND NEW.equipment_id IN (
              SELECT ke.equipment_id FROM kit_equipments ke
              WHERE ke.kit_id = a.kit_id AND ke.detached_at IS NULL
            ))
      )
    )
BEGIN
  SELECT RAISE(ABORT, 'composant déjà en retour ou hors affectation');
END;

-- T-15
CREATE TRIGGER trg_resolution_guard_insert
BEFORE INSERT ON component_resolutions
WHEN (NEW.resolution_type IN ('REGULARISATION','REFORME') AND length(trim(NEW.justification)) < 10)
   OR (NEW.status = 'RESOLU' AND NEW.closed_at IS NULL)
   OR (NEW.status = 'RESOLU' AND NEW.retour_composant_origine_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM component_resolutions cr
        WHERE cr.retour_composant_origine_id = NEW.retour_composant_origine_id AND cr.status = 'RESOLU'
      ))
   OR (NEW.status = 'RESOLU' AND NEW.reception_composant_origine_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM component_resolutions cr
        WHERE cr.reception_composant_origine_id = NEW.reception_composant_origine_id AND cr.status = 'RESOLU'
      ))
BEGIN
  SELECT RAISE(ABORT, 'résolution non conforme');
END;

CREATE TRIGGER trg_resolution_guard_update
BEFORE UPDATE ON component_resolutions
WHEN (NEW.resolution_type IN ('REGULARISATION','REFORME') AND length(trim(NEW.justification)) < 10)
   OR (NEW.status = 'RESOLU' AND NEW.closed_at IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'résolution non conforme');
END;

-- T-16
CREATE TRIGGER trg_dispute_closure
BEFORE UPDATE OF status ON disputes
WHEN (NEW.status = 'CLOTURE' AND (NEW.decision IS NULL OR length(trim(NEW.decision)) = 0 OR NEW.closed_at IS NULL OR NEW.closed_by IS NULL))
   OR (OLD.status = 'CLOTURE' AND NEW.status <> 'CLOTURE')
BEGIN
  SELECT RAISE(ABORT, 'clôture de litige incomplète');
END;

-- T-17
CREATE TRIGGER trg_consumable_movement_consistency
AFTER INSERT ON consumable_movements
BEGIN
  SELECT CASE WHEN NEW.quantity_after <> (SELECT quantity FROM consumables WHERE id = NEW.consumable_id) + NEW.quantity_delta
         THEN RAISE(ABORT, 'quantité après mouvement incohérente') END;
  UPDATE consumables SET quantity = NEW.quantity_after, updated_at = NEW.created_at
  WHERE id = NEW.consumable_id;
END;

-- T-18
CREATE TRIGGER trg_audit_append_only_update
BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'journal d''audit en ajout seul');
END;

CREATE TRIGGER trg_audit_append_only_delete
BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'journal d''audit en ajout seul');
END;

-- T-19
CREATE TRIGGER trg_inventory_lines_frozen_insert
BEFORE INSERT ON inventory_lines
WHEN (SELECT status FROM inventories WHERE id = NEW.inventory_id) = 'CLOTURE'
BEGIN
  SELECT RAISE(ABORT, 'campagne clôturée : relevés figés');
END;

CREATE TRIGGER trg_inventory_lines_frozen_update
BEFORE UPDATE ON inventory_lines
WHEN (SELECT status FROM inventories WHERE id = NEW.inventory_id) = 'CLOTURE'
BEGIN
  SELECT RAISE(ABORT, 'campagne clôturée : relevés figés');
END;

CREATE TRIGGER trg_inventory_lines_frozen_delete
BEFORE DELETE ON inventory_lines
WHEN (SELECT status FROM inventories WHERE id = OLD.inventory_id) = 'CLOTURE'
BEGIN
  SELECT RAISE(ABORT, 'campagne clôturée : relevés figés');
END;

-- T-20
CREATE TRIGGER trg_kit_model_versioning_update
BEFORE UPDATE ON kit_model_lines
WHEN EXISTS (SELECT 1 FROM kit_models km WHERE km.id = OLD.kit_model_id AND km.status = 'ACTIF')
  AND EXISTS (SELECT 1 FROM kits k WHERE k.kit_model_id = OLD.kit_model_id)
BEGIN
  SELECT RAISE(ABORT, 'modèle utilisé : créez une nouvelle version');
END;

CREATE TRIGGER trg_kit_model_versioning_delete
BEFORE DELETE ON kit_model_lines
WHEN EXISTS (SELECT 1 FROM kit_models km WHERE km.id = OLD.kit_model_id AND km.status = 'ACTIF')
  AND EXISTS (SELECT 1 FROM kits k WHERE k.kit_model_id = OLD.kit_model_id)
BEGIN
  SELECT RAISE(ABORT, 'modèle utilisé : créez une nouvelle version');
END;

-- T-21
CREATE TRIGGER trg_resolution_reforme_effect
AFTER UPDATE OF status ON component_resolutions
WHEN NEW.status = 'RESOLU' AND NEW.resolution_type = 'REFORME'
BEGIN
  UPDATE equipments SET etat_physique = 'HORS_SERVICE', statut_gestion = 'RETIRE', updated_at = NEW.closed_at
  WHERE id = NEW.equipment_id;
END;

-- T-22
CREATE TRIGGER trg_manifest_exclusions_immutable_insert
BEFORE INSERT ON manifest_exclusions
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : exclusions figées');
END;

CREATE TRIGGER trg_manifest_exclusions_immutable_update
BEFORE UPDATE ON manifest_exclusions
WHEN (SELECT status FROM manifests WHERE id = NEW.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : exclusions figées');
END;

CREATE TRIGGER trg_manifest_exclusions_immutable_delete
BEFORE DELETE ON manifest_exclusions
WHEN (SELECT status FROM manifests WHERE id = OLD.manifest_id) <> 'BROUILLON'
BEGIN
  SELECT RAISE(ABORT, 'manifeste scellé : exclusions figées');
END;

-- ============================================================================
-- FIN — proposition documentaire, non exécutée.
-- 38 tables, 16 vues, 22 triggers (regroupés en plusieurs objets SQL).
-- ============================================================================
