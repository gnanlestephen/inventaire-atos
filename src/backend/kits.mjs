import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const KIT_MODEL_STATUSES = ["BROUILLON", "ACTIF", "ARCHIVE"];
const KIT_STATUSES = ["DISPONIBLE", "AFFECTE", "DANS_KIT", "EN_TRANSIT", "EN_MAINTENANCE", "RETIRE"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Doublon détecté.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  if (/modèle utilisé/i.test(msg)) throw Errors.ruleViolation("MODEL_IN_USE", msg);
  if (/kit et statut/i.test(msg)) throw Errors.ruleViolation("KIT_STATUS_INCOHERENT", msg);
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

// ---------- Modèles de kits ----------

export function listKitModels({ q = "", status, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (q) { const l = `%${String(q).toLowerCase()}%`; where.push("(lower(code) like ? or lower(name) like ?)"); params.push(l, l); }
  if (status) { where.push("status = ?"); params.push(V.enum(status, KIT_MODEL_STATUSES, { label: "status" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from kit_models ${w} order by code asc, version desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from kit_models ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getKitModel(id) {
  const row = getDb().prepare("select * from kit_models where id = ?").get(id);
  if (!row) throw Errors.notFound("Modèle de kit introuvable.");
  const lines = getDb().prepare(`select kml.*, c.name as category_name
    from kit_model_lines kml left join categories c on c.id = kml.category_id
    where kml.kit_model_id = ? order by kml.id asc`).all(id);
  return { ...row, lines };
}

export function createKitModel(input, actorId) {
  const code = V.string(input?.code, { min: 1, max: 40, label: "code" });
  const name = V.string(input?.name, { min: 1, max: 120, label: "nom" });
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into kit_models (code, name, version, status, created_at, updated_at) values (?, ?, 1, 'BROUILLON', ?, ?)").run(code, name, now, now);
      const row = getDb().prepare("select * from kit_models where code = ? and version = 1").get(code);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "create", entityType: "kit_model", entityId: row.id, entityRef: row.code, after: { code, name, version: 1, status: "BROUILLON" } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateKitModel(id, input, actorId) {
  const existing = getDb().prepare("select * from kit_models where id = ?").get(id);
  if (!existing) throw Errors.notFound("Modèle de kit introuvable.");
  const before = { code: existing.code, name: existing.name, status: existing.status, version: existing.version };
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 120, label: "nom" }) : existing.name;
  const status = input?.status !== undefined ? V.enum(input.status, KIT_MODEL_STATUSES, { label: "status" }) : existing.status;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update kit_models set name = ?, status = ?, updated_at = ? where id = ?").run(name, status, now, id);
      const row = getDb().prepare("select * from kit_models where id = ?").get(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "update", entityType: "kit_model", entityId: id, entityRef: row.code, before, after: { code: row.code, name: row.name, status: row.status, version: row.version } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function createKitModelVersion(id, actorId) {
  const existing = getDb().prepare("select * from kit_models where id = ?").get(id);
  if (!existing) throw Errors.notFound("Modèle de kit introuvable.");
  const nextVersion = existing.version + 1;
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into kit_models (code, name, version, status, created_at, updated_at) values (?, ?, ?, 'BROUILLON', ?, ?)").run(existing.code, existing.name, nextVersion, now, now);
      const row = getDb().prepare("select * from kit_models where code = ? and version = ?").get(existing.code, nextVersion);
      // duplicate lines
      const lines = getDb().prepare("select * from kit_model_lines where kit_model_id = ?").all(id);
      for (const ln of lines) {
        getDb().prepare("insert into kit_model_lines (kit_model_id, category_id, label, required_quantity) values (?, ?, ?, ?)").run(row.id, ln.category_id, ln.label, ln.required_quantity);
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "version", entityType: "kit_model", entityId: row.id, entityRef: row.code, after: { version: nextVersion } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function addKitModelLine(modelId, input, actorId) {
  const model = getDb().prepare("select * from kit_models where id = ?").get(modelId);
  if (!model) throw Errors.notFound("Modèle de kit introuvable.");
  const categoryId = V.int(input?.category_id ?? input?.categoryId, { min: 1, label: "catégorie" });
  requireExists("categories", categoryId, "Catégorie");
  const label = V.string(input?.label, { min: 1, max: 120, label: "libellé" });
  const qty = input?.required_quantity !== undefined ? V.int(input.required_quantity, { min: 1, label: "quantité" }) : 1;
  const now = nowIso();
  let line;
  try {
    line = transaction(() => {
      getDb().prepare("insert into kit_model_lines (kit_model_id, category_id, label, required_quantity) values (?, ?, ?, ?)").run(modelId, categoryId, label, qty);
      const row = getDb().prepare("select * from kit_model_lines where kit_model_id = ? and category_id = ?").get(modelId, categoryId);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "add_line", entityType: "kit_model_line", entityId: row.id, entityRef: String(row.id), after: { modelId, categoryId, label, qty } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return line;
}

export function updateKitModelLine(modelId, lineId, input, actorId) {
  const line = getDb().prepare("select * from kit_model_lines where id = ? and kit_model_id = ?").get(lineId, modelId);
  if (!line) throw Errors.notFound("Ligne de modèle introuvable.");
  const label = input?.label !== undefined ? V.string(input.label, { min: 1, max: 120, label: "libellé" }) : line.label;
  const qty = input?.required_quantity !== undefined ? V.int(input.required_quantity, { min: 1, label: "quantité" }) : line.required_quantity;
  const categoryId = input?.category_id !== undefined ? V.int(input.category_id, { min: 1, label: "catégorie" }) : line.category_id;
  if (input?.category_id !== undefined) requireExists("categories", categoryId, "Catégorie");
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update kit_model_lines set category_id = ?, label = ?, required_quantity = ? where id = ?").run(categoryId, label, qty, lineId);
      const row = getDb().prepare("select * from kit_model_lines where id = ?").get(lineId);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "update_line", entityType: "kit_model_line", entityId: lineId, entityRef: String(lineId), before: { categoryId: line.category_id, label: line.label, qty: line.required_quantity }, after: { categoryId, label, qty } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function deleteKitModelLine(modelId, lineId, actorId) {
  const line = getDb().prepare("select * from kit_model_lines where id = ? and kit_model_id = ?").get(lineId, modelId);
  if (!line) throw Errors.notFound("Ligne de modèle introuvable.");
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare("delete from kit_model_lines where id = ?").run(lineId);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kit_models", action: "delete_line", entityType: "kit_model_line", entityId: lineId, entityRef: String(lineId), before: { categoryId: line.category_id, label: line.label, qty: line.required_quantity } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return { ok: true };
}

// ---------- Kits réels ----------

export function listKits({ q = "", status, modelId, locationId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (q) { const l = `%${String(q).toLowerCase()}%`; where.push("(lower(reference) like ? or lower(name) like ?)"); params.push(l, l); }
  if (status) { where.push("statut_gestion = ?"); params.push(V.enum(status, KIT_STATUSES, { label: "statut" })); }
  if (modelId) { where.push("kit_model_id = ?"); params.push(V.int(modelId, { min: 1, label: "kit_model_id" })); }
  if (locationId) { where.push("location_id = ?"); params.push(V.int(locationId, { min: 1, label: "location_id" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select k.*, km.code as model_code, km.name as model_name, l.name as location_name
    from kits k left join kit_models km on km.id = k.kit_model_id left join locations l on l.id = k.location_id
    ${w} order by k.id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from kits k ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getKit(id) {
  const row = getDb().prepare(`select k.*, km.code as model_code, km.name as model_name, km.status as model_status, l.name as location_name
    from kits k left join kit_models km on km.id = k.kit_model_id left join locations l on l.id = k.location_id
    where k.id = ?`).get(id);
  if (!row) throw Errors.notFound("Kit introuvable.");
  return row;
}

export function createKit(input, actorId) {
  const name = V.string(input?.name, { min: 1, max: 120, label: "nom" });
  const modelId = V.int(input?.kit_model_id ?? input?.kitModelId, { min: 1, label: "modèle" });
  const model = getDb().prepare("select * from kit_models where id = ?").get(modelId);
  if (!model) throw Errors.validation("Modèle de kit inconnu.");
  if (model.status !== "ACTIF") throw Errors.ruleViolation("MODEL_NOT_ACTIVE", "Le modèle doit être ACTIF.");
  const locationId = input?.location_id ?? input?.locationId;
  const loc = locationId !== undefined && locationId !== null && locationId !== "" ? V.int(locationId, { min: 1, label: "emplacement" }) : null;
  if (loc !== null) requireExists("locations", loc, "Emplacement");
  const reference = nextReference("KIT");
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into kits (reference, name, kit_model_id, location_id, statut_gestion, presence, created_at, updated_at) values (?, ?, ?, ?, 'DISPONIBLE', 'PRESENT', ?, ?)").run(reference, name, modelId, loc, now, now);
      const row = getDb().prepare("select * from kits where reference = ?").get(reference);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kits", action: "create", entityType: "kit", entityId: row.id, entityRef: row.reference, after: { reference, name, modelId, locationId: loc } });
      return getKit(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateKit(id, input, actorId) {
  const existing = getKit(id);
  const before = { name: existing.name, location_id: existing.location_id, statut_gestion: existing.statut_gestion, presence: existing.presence };
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 120, label: "nom" }) : existing.name;
  const locationId = (input?.location_id !== undefined || input?.locationId !== undefined)
    ? ( (input.location_id ?? input.locationId) === null || (input.location_id ?? input.locationId) === "" ? null : V.int(input.location_id ?? input.locationId, { min: 1, label: "emplacement" }) )
    : existing.location_id;
  if (locationId !== null) requireExists("locations", locationId, "Emplacement");
  const statut = input?.statut_gestion !== undefined ? V.enum(input.statut_gestion, KIT_STATUSES, { label: "statut_gestion" }) : existing.statut_gestion;
  if (input?.statut_gestion !== undefined) throw Errors.validation("Le statut de gestion d'un kit n'est pas modifiable directement.");
  const presence = input?.presence !== undefined ? V.enum(input.presence, ["PRESENT","NON_LOCALISE","PERDU","VOLE"], { label: "presence" }) : existing.presence;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update kits set name = ?, location_id = ?, presence = ?, updated_at = ? where id = ?").run(name, locationId, presence, now, id);
      const row = getKit(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kits", action: "update", entityType: "kit", entityId: id, entityRef: row.reference, before, after: { name: row.name, location_id: row.location_id, presence: row.presence } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function kitComposition(id) {
  getKit(id);
  const rows = getDb().prepare(`select ke.*, e.reference as equipment_reference, e.name as equipment_name, e.category_id, c.name as category_name, e.statut_gestion, e.presence
    from kit_equipments ke join equipments e on e.id = ke.equipment_id left join categories c on c.id = e.category_id
    where ke.kit_id = ? order by ke.id asc`).all(id);
  const active = rows.filter((r) => r.detached_at === null);
  const detached = rows.filter((r) => r.detached_at !== null);
  return { kitId: id, active, detached };
}

export function kitCompleteness(id) {
  const kit = getKit(id);
  const model = getDb().prepare("select * from kit_models where id = ?").get(kit.kit_model_id);
  const lines = getDb().prepare("select * from kit_model_lines where kit_model_id = ?").all(kit.kit_model_id);
  const comp = kitComposition(id).active;
  // count real equipment by category
  const counts = {};
  for (const c of comp) counts[c.category_id] = (counts[c.category_id] || 0) + 1;
  const comparison = lines.map((ln) => ({
    categoryId: ln.category_id,
    label: ln.label,
    required: ln.required_quantity,
    actual: counts[ln.category_id] || 0,
    ok: (counts[ln.category_id] || 0) >= ln.required_quantity,
  }));
  return { kitId: id, modelId: kit.kit_model_id, modelStatus: model.status, comparison, complete: comparison.every((x) => x.ok) };
}

export function attachEquipment(kitId, equipmentId, actorId) {
  const kit = getKit(kitId);
  if (kit.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("KIT_NOT_AVAILABLE", "Kit non disponible : composition impossible.");
  const eq = getDb().prepare("select * from equipments where id = ?").get(equipmentId);
  if (!eq) throw Errors.notFound("Équipement introuvable.");
  if (eq.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("EQUIPMENT_NOT_AVAILABLE", "Équipement non disponible.");
  if (eq.current_kit_id !== null) throw Errors.conflict("Équipement déjà dans un kit.");
  const now = nowIso();
  let attached;
  try {
    attached = transaction(() => {
      getDb().prepare("insert into kit_equipments (kit_id, equipment_id, attached_at) values (?, ?, ?)").run(kitId, equipmentId, now);
      // trigger syncs equipment; but ensure updated_at
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kits", action: "attach", entityType: "kit_equipment", entityId: equipmentId, entityRef: String(equipmentId), after: { kitId, equipmentId } });
      return kitComposition(kitId);
    });
  } catch (e) { mapDbError(e); throw e; }
  return attached;
}

export function detachEquipment(kitId, equipmentId, actorId) {
  const kit = getKit(kitId);
  if (kit.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("KIT_NOT_AVAILABLE", "Kit non disponible : modification de composition impossible.");
  const ke = getDb().prepare("select * from kit_equipments where kit_id = ? and equipment_id = ? and detached_at is null").get(kitId, equipmentId);
  if (!ke) throw Errors.notFound("Composition introuvable.");
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare("update kit_equipments set detached_at = ? where id = ?").run(now, ke.id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kits", action: "detach", entityType: "kit_equipment", entityId: ke.id, entityRef: String(ke.id), before: { kitId, equipmentId }, after: { detached_at: now } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return kitComposition(kitId);
}

export function deleteKit(id, actorId) {
  const existing = getKit(id);
  const inUse = getDb().prepare("select count(*) as n from kit_equipments where kit_id = ? and detached_at is null").get(id).n;
  if (inUse > 0) throw Errors.conflict("Kit composé : suppression impossible.");
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from kits where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "kits", action: "delete", entityType: "kit", entityId: id, entityRef: existing.reference, before: { reference: existing.reference, name: existing.name } });
  });
  return { ok: true };
}