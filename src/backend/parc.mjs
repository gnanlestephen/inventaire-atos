/**
 * B3.2 — Services métier du parc informatique (catégories, emplacements, équipements).
 * Utilise le schéma cible (src/backend/db.mjs) et les fondations B3.1.
 */
import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";
import { requirePermission } from "./roles.mjs";

const nowIso = () => new Date().toISOString();

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) {
    if (/equipments\.serial/i.test(msg)) throw Errors.conflict("Numéro de série déjà utilisé.");
    if (/equipments\.reference/i.test(msg)) throw Errors.conflict("Référence déjà utilisée.");
    if (/categories\.code/i.test(msg)) throw Errors.conflict("Code de catégorie déjà utilisé.");
    if (/categories\.name/i.test(msg)) throw Errors.conflict("Nom de catégorie déjà utilisé.");
    if (/locations\.code/i.test(msg)) throw Errors.conflict("Code d’emplacement déjà utilisé.");
    if (/locations\.name/i.test(msg)) throw Errors.conflict("Nom d’emplacement déjà utilisé.");
    throw Errors.conflict("Doublon détecté.");
  }
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  if (/présence incompatible|kit et statut|axes/i.test(msg)) throw Errors.ruleViolation("AXES_INCOHERENTS", msg);
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  const row = getDb().prepare(`select id from ${table} where id = ?`).get(id);
  if (!row) throw Errors.validation(`${label} inconnu.`);
}

function ensureCategory(id) { requireExists("categories", id, "Catégorie"); }
function ensureLocation(id) { requireExists("locations", id, "Emplacement"); }

function snapshotCategory(row) {
  return { code: row.code, name: row.name, is_active: row.is_active };
}
function snapshotLocation(row) {
  return { code: row.code, name: row.name, city: row.city, kind: row.kind, is_active: row.is_active };
}
function snapshotEquipment(row) {
  return {
    reference: row.reference, name: row.name, category_id: row.category_id, brand: row.brand,
    model: row.model, serial: row.serial, location_id: row.location_id, etat_physique: row.etat_physique,
    cpu: row.cpu, ram: row.ram, storage: row.storage, usb_ports: row.usb_ports,
    presence: row.presence, statut_gestion: row.statut_gestion, current_kit_id: row.current_kit_id, notes: row.notes,
  };
}

// ---------- Catégories ----------

function deriveCategoryCode(name) {
  let base = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8);
  if (!base) base = "CAT";
  let code = base;
  let i = 2;
  while (getDb().prepare("select 1 as x from categories where code = ?").get(code)) {
    code = `${base}${i}`;
    i += 1;
  }
  return code;
}

export function listCategories({ q = "", active, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = [];
  const params = [];
  if (q) { where.push("(lower(name) like ? or lower(code) like ?)"); params.push(`%${String(q).toLowerCase()}%`, `%${String(q).toLowerCase()}%`); }
  if (active !== undefined && active !== null && active !== "") {
    where.push("is_active = ?"); params.push(Number(active) ? 1 : 0);
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from categories ${w} order by name asc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from categories ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getCategory(id) {
  const row = getDb().prepare("select * from categories where id = ?").get(id);
  if (!row) throw Errors.notFound("Catégorie introuvable.");
  return row;
}

export function categoryUsage(id) {
  getCategory(id);
  const equipments = getDb().prepare("select count(*) as n from equipments where category_id = ?").get(id).n;
  const modelLines = getDb().prepare("select count(*) as n from kit_model_lines where category_id = ?").get(id).n;
  return { categoryId: id, equipments, modelLines };
}

export function createCategory(input, actorId) {
  const name = V.string(input?.name, { min: 1, max: 80, label: "nom" });
  const code = input?.code ? V.string(input.code, { min: 1, max: 40, label: "code" }) : deriveCategoryCode(name);
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into categories (code, name, is_active, created_at, updated_at) values (?, ?, 1, ?, ?)").run(code, name, now, now);
      const row = getDb().prepare("select * from categories where code = ?").get(code);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "categories", action: "create", entityType: "category", entityId: row.id, entityRef: row.code, after: snapshotCategory(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateCategory(id, input, actorId) {
  const existing = getCategory(id);
  const before = snapshotCategory(existing);
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 80, label: "nom" }) : existing.name;
  const code = input?.code !== undefined ? V.string(input.code, { min: 1, max: 40, label: "code" }) : existing.code;
  const isActive = input?.is_active !== undefined ? (input.is_active ? 1 : 0) : existing.is_active;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update categories set code = ?, name = ?, is_active = ?, updated_at = ? where id = ?").run(code, name, isActive, now, id);
      const row = getDb().prepare("select * from categories where id = ?").get(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "categories", action: "update", entityType: "category", entityId: id, entityRef: row.code, before, after: snapshotCategory(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function deleteCategory(id, actorId) {
  const existing = getCategory(id);
  const usage = categoryUsage(id);
  if (usage.equipments > 0 || usage.modelLines > 0) {
    throw Errors.conflict("Suppression impossible : catégorie référencée.");
  }
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from categories where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "categories", action: "delete", entityType: "category", entityId: id, entityRef: existing.code, before: snapshotCategory(existing) });
  });
  return { ok: true };
}

// ---------- Emplacements ----------

const LOCATION_KINDS = ["STOCK", "SITE", "ATELIER", "PRESTATAIRE"];

function deriveLocationCode(name) {
  let base = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8);
  if (!base) base = "LOC";
  let code = base;
  let i = 2;
  while (getDb().prepare("select 1 as x from locations where code = ?").get(code)) {
    code = `${base}${i}`;
    i += 1;
  }
  return code;
}

export function listLocations({ q = "", kind, active, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = [];
  const params = [];
  if (q) { where.push("(lower(name) like ? or lower(code) like ? or lower(city) like ?)"); const l = `%${String(q).toLowerCase()}%`; params.push(l, l, l); }
  if (kind) { where.push("kind = ?"); params.push(V.enum(kind, LOCATION_KINDS, { label: "kind" })); }
  if (active !== undefined && active !== null && active !== "") { where.push("is_active = ?"); params.push(Number(active) ? 1 : 0); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from locations ${w} order by name asc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from locations ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getLocation(id) {
  const row = getDb().prepare("select * from locations where id = ?").get(id);
  if (!row) throw Errors.notFound("Emplacement introuvable.");
  return row;
}

export function locationUsage(id) {
  getLocation(id);
  const equipments = getDb().prepare("select count(*) as n from equipments where location_id = ?").get(id).n;
  const kits = getDb().prepare("select count(*) as n from kits where location_id = ?").get(id).n;
  const consumables = getDb().prepare("select count(*) as n from consumables where location_id = ?").get(id).n;
  const teams = getDb().prepare("select count(*) as n from teams where site_location_id = ?").get(id).n;
  return { locationId: id, equipments, kits, consumables, teams };
}

export function createLocation(input, actorId) {
  const name = V.string(input?.name, { min: 1, max: 80, label: "nom" });
  const code = input?.code ? V.string(input.code, { min: 1, max: 40, label: "code" }) : deriveLocationCode(name);
  const city = input?.city !== undefined ? V.string(input.city, { max: 60, label: "ville" }) : "";
  const kind = input?.kind ? V.enum(input.kind, LOCATION_KINDS, { label: "type" }) : "STOCK";
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values (?, ?, ?, ?, 1, ?, ?)").run(code, name, city, kind, now, now);
      const row = getDb().prepare("select * from locations where code = ?").get(code);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "locations", action: "create", entityType: "location", entityId: row.id, entityRef: row.code, after: snapshotLocation(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateLocation(id, input, actorId) {
  const existing = getLocation(id);
  const before = snapshotLocation(existing);
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 80, label: "nom" }) : existing.name;
  const code = input?.code !== undefined ? V.string(input.code, { min: 1, max: 40, label: "code" }) : existing.code;
  const city = input?.city !== undefined ? V.string(input.city, { max: 60, label: "ville" }) : existing.city;
  const kind = input?.kind !== undefined ? V.enum(input.kind, LOCATION_KINDS, { label: "type" }) : existing.kind;
  const isActive = input?.is_active !== undefined ? (input.is_active ? 1 : 0) : existing.is_active;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update locations set code = ?, name = ?, city = ?, kind = ?, is_active = ?, updated_at = ? where id = ?").run(code, name, city, kind, isActive, now, id);
      const row = getDb().prepare("select * from locations where id = ?").get(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "locations", action: "update", entityType: "location", entityId: id, entityRef: row.code, before, after: snapshotLocation(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function deleteLocation(id, actorId) {
  const existing = getLocation(id);
  const usage = locationUsage(id);
  if (usage.equipments > 0 || usage.kits > 0 || usage.consumables > 0 || usage.teams > 0) {
    throw Errors.conflict("Suppression impossible : emplacement référencé.");
  }
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from locations where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "locations", action: "delete", entityType: "location", entityId: id, entityRef: existing.code, before: snapshotLocation(existing) });
  });
  return { ok: true };
}

// ---------- Équipements ----------

const ETATS = ["NEUF", "BON", "USAGE", "A_REPARER", "HORS_SERVICE"];
const PRESENCES = ["PRESENT", "NON_LOCALISE", "PERDU", "VOLE"];
const STATUTS = ["DISPONIBLE", "AFFECTE", "DANS_KIT", "EN_TRANSIT", "EN_MAINTENANCE", "RETIRE"];

export function listEquipments({ q = "", statut_gestion, presence, etat_physique, defectueux, category_id, location_id, kit_id, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = [];
  const params = [];
  if (q) {
    const l = `%${String(q).toLowerCase()}%`;
    where.push("(lower(e.reference) like ? or lower(e.name) like ? or lower(e.brand) like ? or lower(e.model) like ? or lower(e.serial) like ?)");
    params.push(l, l, l, l, l);
  }
  if (statut_gestion) { where.push("e.statut_gestion = ?"); params.push(V.enum(statut_gestion, STATUTS, { label: "statut_gestion" })); }
  if (presence) { where.push("e.presence = ?"); params.push(V.enum(presence, PRESENCES, { label: "presence" })); }
  if (etat_physique) { where.push("e.etat_physique = ?"); params.push(V.enum(etat_physique, ETATS, { label: "etat_physique" })); }
  if (defectueux === "1" || defectueux === "true" || defectueux === 1) { where.push("e.etat_physique in ('A_REPARER','HORS_SERVICE')"); }
  if (category_id) { where.push("e.category_id = ?"); params.push(V.int(category_id, { min: 1, label: "category_id" })); }
  if (location_id) { where.push("e.location_id = ?"); params.push(V.int(location_id, { min: 1, label: "location_id" })); }
  if (kit_id) { where.push("e.current_kit_id = ?"); params.push(V.int(kit_id, { min: 1, label: "kit_id" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const sql = `select e.*, c.name as category_name, l.name as location_name
               from equipments e
               left join categories c on c.id = e.category_id
               left join locations l on l.id = e.location_id
               ${w} order by e.id desc limit ? offset ?`;
  const items = getDb().prepare(sql).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from equipments e ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getEquipment(id) {
  const row = getDb().prepare(
    `select e.*, c.name as category_name, l.name as location_name
     from equipments e
     left join categories c on c.id = e.category_id
     left join locations l on l.id = e.location_id
     where e.id = ?`,
  ).get(id);
  if (!row) throw Errors.notFound("Équipement introuvable.");
  return row;
}

export function createEquipment(input, actorId) {
  const name = V.string(input?.name, { min: 1, max: 160, label: "nom" });
  const categoryId = V.int(input?.category_id ?? input?.categoryId, { min: 1, label: "catégorie" });
  ensureCategory(categoryId);
  const brand = input?.brand !== undefined ? V.string(input.brand, { max: 80, label: "marque" }) : "";
  const model = input?.model !== undefined ? V.string(input.model, { max: 80, label: "modèle" }) : "";
  const serial = input?.serial !== undefined && input.serial !== null && input.serial !== "" ? V.string(input.serial, { max: 120, label: "numéro de série" }) : null;
  const cpu = input?.cpu !== undefined ? V.string(input.cpu, { max: 80, label: "processeur" }) : "";
  const ram = input?.ram !== undefined ? V.string(input.ram, { max: 80, label: "mémoire" }) : "";
  const storage = input?.storage !== undefined ? V.string(input.storage, { max: 120, label: "stockage" }) : "";
  const usbPorts = input?.usb_ports !== undefined && input?.usb_ports !== null && input?.usb_ports !== ""
    ? V.int(input.usb_ports, { min: 0, max: 64, label: "ports USB" }) : 0;
  const locationId = input?.location_id ?? input?.locationId;
  const loc = locationId !== undefined && locationId !== null && locationId !== "" ? V.int(locationId, { min: 1, label: "emplacement" }) : null;
  if (loc !== null) ensureLocation(loc);
  const etat = input?.etat_physique ?? input?.etatPhysique ? V.enum(input.etat_physique ?? input.etatPhysique, ETATS, { label: "etat_physique" }) : "BON";
  const presence = input?.presence ? V.enum(input.presence, PRESENCES, { label: "presence" }) : "PRESENT";
  const notes = input?.notes !== undefined ? V.string(input.notes, { max: 2000, label: "notes" }) : "";
  // coherence with initial status DISPONIBLE
  if (["PERDU", "VOLE"].includes(presence)) {
    throw Errors.ruleViolation("PRESENCE_INCOHERENTE", "Présence perdue/volée incompatible avec le statut initial disponible.");
  }
  const reference = nextReference("EQUIPMENT");
  const mvRef = nextReference("MOVEMENT");
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(
        `insert into equipments (reference, name, category_id, brand, model, serial, location_id,
          etat_physique, presence, statut_gestion, current_kit_id, cpu, ram, storage, usb_ports, notes, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DISPONIBLE', null, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(reference, name, categoryId, brand, model, serial, loc, etat, presence, cpu, ram, storage, usbPorts, notes, now, now);
      const row = getDb().prepare("select * from equipments where reference = ?").get(reference);
      // asset movement ENTREE
      getDb().prepare(
        `insert into asset_movements (reference, type, equipment_id, to_location_id, status, occurred_at, recorded_at, recorded_by, notes)
         values (?, 'ENTREE', ?, ?, 'TERMINE', ?, ?, ?, ?)`,
      ).run(mvRef, row.id, loc, now, now, actorId ?? null, "Création de la fiche");
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "equipments", action: "create", entityType: "equipment", entityId: row.id, entityRef: row.reference, after: snapshotEquipment(row) });
      return getEquipment(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateEquipment(id, input, actorId) {
  const existing = getEquipment(id);
  const before = snapshotEquipment(existing);
  if (input?.statut_gestion !== undefined) {
    throw Errors.validation("Le statut de gestion n’est pas modifiable directement.");
  }
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 160, label: "nom" }) : existing.name;
  const categoryId = input?.category_id !== undefined || input?.categoryId !== undefined
    ? V.int(input.category_id ?? input.categoryId, { min: 1, label: "catégorie" }) : existing.category_id;
  ensureCategory(categoryId);
  const brand = input?.brand !== undefined ? V.string(input.brand, { max: 80, label: "marque" }) : existing.brand;
  const model = input?.model !== undefined ? V.string(input.model, { max: 80, label: "modèle" }) : existing.model;
  const serial = input?.serial !== undefined
    ? (input.serial === null || input.serial === "" ? null : V.string(input.serial, { max: 120, label: "numéro de série" }))
    : existing.serial;
  const cpu = input?.cpu !== undefined ? V.string(input.cpu, { max: 80, label: "processeur" }) : existing.cpu;
  const ram = input?.ram !== undefined ? V.string(input.ram, { max: 80, label: "mémoire" }) : existing.ram;
  const storage = input?.storage !== undefined ? V.string(input.storage, { max: 120, label: "stockage" }) : existing.storage;
  const usbPorts = input?.usb_ports !== undefined
    ? V.int(input.usb_ports === null || input.usb_ports === "" ? 0 : input.usb_ports, { min: 0, max: 64, label: "ports USB" })
    : existing.usb_ports;
  const newLocationRaw = input?.location_id ?? input?.locationId;
  const locationId = (input?.location_id !== undefined || input?.locationId !== undefined)
    ? (newLocationRaw === null || newLocationRaw === "" ? null : V.int(newLocationRaw, { min: 1, label: "emplacement" }))
    : existing.location_id;
  if (locationId !== null) ensureLocation(locationId);
  const etat = input?.etat_physique !== undefined || input?.etatPhysique !== undefined
    ? V.enum(input.etat_physique ?? input.etatPhysique, ETATS, { label: "etat_physique" }) : existing.etat_physique;
  const presence = input?.presence !== undefined ? V.enum(input.presence, PRESENCES, { label: "presence" }) : existing.presence;
  const notes = input?.notes !== undefined ? V.string(input.notes, { max: 2000, label: "notes" }) : existing.notes;

  // coherence: if new presence lost/vole, current status must not be available/assigned/in kit
  if (["PERDU", "VOLE"].includes(presence) && ["DISPONIBLE", "AFFECTE", "DANS_KIT"].includes(existing.statut_gestion)) {
    throw Errors.ruleViolation("PRESENCE_INCOHERENTE", "Présence perdue/volée incompatible avec le statut de gestion actuel.");
  }

  const locationChanged = locationId !== existing.location_id;
  const mvRef = locationChanged ? nextReference("MOVEMENT") : null;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare(
        `update equipments set name = ?, category_id = ?, brand = ?, model = ?, serial = ?, location_id = ?,
          etat_physique = ?, presence = ?, cpu = ?, ram = ?, storage = ?, usb_ports = ?, notes = ?, updated_at = ? where id = ?`,
      ).run(name, categoryId, brand, model, serial, locationId, etat, presence, cpu, ram, storage, usbPorts, notes, now, id);
      if (locationChanged) {
        getDb().prepare(
          `insert into asset_movements (reference, type, equipment_id, from_location_id, to_location_id, status, occurred_at, recorded_at, recorded_by, notes)
           values (?, 'TRANSFERT', ?, ?, ?, 'TERMINE', ?, ?, ?, ?)`,
        ).run(mvRef, id, existing.location_id, locationId, now, now, actorId ?? null, "Changement d’emplacement depuis la fiche");
      }
      const row = getEquipment(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "equipments", action: "update", entityType: "equipment", entityId: id, entityRef: row.reference, before, after: snapshotEquipment(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function retireEquipment(id, input, actorId) {
  const existing = getEquipment(id);
  if (existing.current_kit_id !== null) throw Errors.conflict("Équipement dans un kit : retrait impossible.");
  const openAssign = getDb().prepare("select count(*) as n from assignments where equipment_id = ? and status <> 'CLOTUREE'").get(id).n;
  if (openAssign > 0) throw Errors.conflict("Équipement affecté : retrait impossible.");
  const etat = input?.etat_physique ? V.enum(input.etat_physique, ETATS, { label: "etat_physique" }) : existing.etat_physique;
  const reason = input?.reason ? V.string(input.reason, { min: 1, max: 400, label: "motif" }) : "";
  if (!reason) throw Errors.validation("Motif de retrait requis.");
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update equipments set statut_gestion = 'RETIRE', etat_physique = ?, updated_at = ? where id = ?").run(etat, now, id);
      const row = getEquipment(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "equipments", action: "retire", entityType: "equipment", entityId: id, entityRef: row.reference, before: snapshotEquipment(existing), after: snapshotEquipment(row) });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function equipmentHistory(id) {
  getEquipment(id);
  const movements = getDb().prepare("select * from asset_movements where equipment_id = ? order by occurred_at desc, id desc").all(id);
  const audit = getDb().prepare("select * from audit_log where entity_type = 'equipment' and entity_id = ? order by occurred_at desc, id desc").all(id);
  return { equipmentId: id, movements, audit };
}

/** Tables qui ne gardent que la trace de l’équipement : elles partent avec lui. */
const EQUIPMENT_TRACE_TABLES = ["asset_movements", "kit_equipments"];

/** Documents métier qui citent l’équipement : la suppression est refusée. */
const EQUIPMENT_DOC_TABLES = [
  ["assignments", "une affectation"],
  ["manifests", "un manifeste"],
  ["manifest_lines", "un manifeste"],
  ["manifest_exclusions", "un manifeste"],
  ["reception_lines", "une réception"],
  ["returns", "un retour"],
  ["return_lines", "un retour"],
  ["component_resolutions", "une résolution"],
  ["disputes", "un litige"],
  ["maintenance_orders", "une maintenance"],
  ["inventory_lines", "un inventaire"],
];

export function deleteEquipment(id, actorId) {
  const existing = getEquipment(id);
  if (existing.current_kit_id !== null) throw Errors.conflict("Équipement dans un kit : suppression impossible.");
  const openAssign = getDb().prepare("select count(*) as n from assignments where equipment_id = ? and status <> 'CLOTUREE'").get(id).n;
  if (openAssign > 0) throw Errors.conflict("Équipement affecté : suppression impossible.");
  // Une référence encore présente ferait échouer le delete (500). On refuse proprement.
  const linked = [];
  for (const [table, label] of EQUIPMENT_DOC_TABLES) {
    const n = getDb().prepare(`select count(*) as n from ${table} where equipment_id = ?`).get(id).n;
    if (n > 0 && !linked.includes(label)) linked.push(label);
  }
  if (linked.length) {
    throw Errors.conflict(`Suppression impossible : l’équipement figure dans ${linked.join(", ")}. Retirez-le du parc à la place.`);
  }
  const now = nowIso();
  transaction(() => {
    for (const table of EQUIPMENT_TRACE_TABLES) {
      getDb().prepare(`delete from ${table} where equipment_id = ?`).run(id);
    }
    getDb().prepare("delete from equipments where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "equipments", action: "delete", entityType: "equipment", entityId: id, entityRef: existing.reference, before: snapshotEquipment(existing) });
  });
  return { ok: true };
}

export const ETATS_PHYSIQUES = ETATS;
export const PRESENCES_LIST = PRESENCES;
export const STATUTS_GESTION = STATUTS;
export const LOCATION_KINDS_LIST = LOCATION_KINDS;