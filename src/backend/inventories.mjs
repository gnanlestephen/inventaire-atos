import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const INVENTORY_STATUSES = ["EN_COURS", "CLOTURE"];
const INVENTORY_CONSTATS = ["TROUVE", "NON_TROUVE", "ECART_LOCALISATION"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Ligne d'inventaire déjà existante.");
  if (/campagne clôturée|relevés figés/i.test(msg)) throw Errors.ruleViolation("INVENTORY_CLOSED", "Campagne clôturée : relevés figés.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

export function listInventories({ status, locationId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (status) { where.push("status = ?"); params.push(V.enum(status, INVENTORY_STATUSES, { label: "status" })); }
  if (locationId !== undefined && locationId !== null && locationId !== "") {
    where.push("perimeter_location_id = ?"); params.push(V.int(locationId, { min: 1, label: "emplacement" }));
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from inventories ${w} order by id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from inventories ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getInventory(id) {
  const row = getDb().prepare("select * from inventories where id = ?").get(id);
  if (!row) throw Errors.notFound("Inventaire introuvable.");
  const lines = getDb().prepare("select * from inventory_lines where inventory_id = ? order by id asc").all(id);
  return { ...row, lines };
}

export function createInventory(input, actorId) {
  const locationId = V.int(input?.perimeter_location_id ?? input?.locationId ?? input?.location_id, { min: 1, label: "emplacement" });
  if (!getDb().prepare("select id from locations where id = ?").get(locationId)) throw Errors.validation("Emplacement inconnu.");
  const responsibleId = input?.responsible_id ?? input?.responsibleId ?? input?.responsible_id;
  const rid = responsibleId !== undefined && responsibleId !== null && responsibleId !== "" ? V.int(responsibleId, { min: 1, label: "responsable" }) : (actorId ?? null);
  if (rid === null) throw Errors.validation("Responsable requis.");
  if (!getDb().prepare("select id from users where id = ?").get(rid)) throw Errors.validation("Responsable inconnu.");
  const now = nowIso();
  const startedAt = input?.started_at ?? input?.startedAt ?? now;
  const reference = nextReference("INVENTORY");
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into inventories (reference, perimeter_location_id, status, started_at, responsible_id, created_at)
        values (?, ?, 'EN_COURS', ?, ?, ?)`).run(reference, locationId, startedAt, rid, now);
      const row = getDb().prepare("select * from inventories where reference = ?").get(reference);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "inventories", action: "create", entityType: "inventory", entityId: row.id, entityRef: row.reference, after: { locationId, responsibleId: rid } });
      return getInventory(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function addInventoryLine(inventoryId, input, actorId) {
  const inv = getDb().prepare("select * from inventories where id = ?").get(inventoryId);
  if (!inv) throw Errors.notFound("Inventaire introuvable.");
  if (inv.status === "CLOTURE") throw Errors.ruleViolation("INVENTORY_CLOSED", "Campagne clôturée : relevés figés.");
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  if (!getDb().prepare("select id from equipments where id = ?").get(equipmentId)) throw Errors.validation("Équipement inconnu.");
  const constat = V.enum(input?.constat, INVENTORY_CONSTATS, { label: "constat" });
  const expectedLocationId = input?.expected_location_id ?? input?.expectedLocationId;
  const observedLocationId = input?.observed_location_id ?? input?.observedLocationId;
  const exp = (expectedLocationId !== undefined && expectedLocationId !== null && expectedLocationId !== "") ? V.int(expectedLocationId, { min: 1, label: "emplacement attendu" }) : null;
  let obs = null;
  if (constat === "ECART_LOCALISATION") {
    if (observedLocationId === undefined || observedLocationId === null || observedLocationId === "") throw Errors.validation("Emplacement observé requis pour un écart.");
    obs = V.int(observedLocationId, { min: 1, label: "emplacement observé" });
  } else if (observedLocationId !== undefined && observedLocationId !== null && observedLocationId !== "") {
    obs = V.int(observedLocationId, { min: 1, label: "emplacement observé" });
  }
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const now = nowIso();
  const observedAt = input?.observed_at ?? input?.observedAt ?? now;
  try {
    transaction(() => {
      getDb().prepare(`insert into inventory_lines (inventory_id, equipment_id, expected_location_id, observed_location_id, constat, observed_at, comment)
        values (?, ?, ?, ?, ?, ?, ?)`).run(inventoryId, equipmentId, exp, obs, constat, observedAt, comment);
      // NON_TROUVE => presence NON_LOCALISE (anomaly), never PERDU
      if (constat === "NON_TROUVE") {
        getDb().prepare("update equipments set presence = 'NON_LOCALISE', updated_at = ? where id = ?").run(now, equipmentId);
      }
      // ECART_LOCALISATION: no automatic location change (requires exam)
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "inventories", action: "add_line", entityType: "inventory_line", entityId: equipmentId, entityRef: String(inventoryId), after: { inventoryId, equipmentId, constat } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getInventory(inventoryId);
}

export function updateInventoryLine(inventoryId, lineId, input, actorId) {
  const inv = getDb().prepare("select * from inventories where id = ?").get(inventoryId);
  if (!inv) throw Errors.notFound("Inventaire introuvable.");
  if (inv.status === "CLOTURE") throw Errors.ruleViolation("INVENTORY_CLOSED", "Campagne clôturée : relevés figés.");
  const line = getDb().prepare("select * from inventory_lines where id = ? and inventory_id = ?").get(lineId, inventoryId);
  if (!line) throw Errors.notFound("Ligne d'inventaire introuvable.");
  const constat = input?.constat !== undefined ? V.enum(input.constat, INVENTORY_CONSTATS, { label: "constat" }) : line.constat;
  const observedRaw = input?.observed_location_id ?? input?.observedLocationId;
  let obs = line.observed_location_id;
  if (observedRaw !== undefined && observedRaw !== null && observedRaw !== "") obs = V.int(observedRaw, { min: 1, label: "emplacement observé" });
  if (constat === "ECART_LOCALISATION" && (obs === null || obs === undefined)) throw Errors.validation("Emplacement observé requis pour un écart.");
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : line.comment;
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare(`update inventory_lines set constat = ?, observed_location_id = ?, comment = ?
        where id = ? and inventory_id = ? and (select status from inventories where id = ?) = 'EN_COURS'`).run(constat, obs, comment, lineId, inventoryId, inventoryId).changes;
      if (changed !== 1) throw Errors.ruleViolation("INVENTORY_CLOSED", "Campagne clôturée : relevés figés.");
      if (constat === "NON_TROUVE") {
        getDb().prepare("update equipments set presence = 'NON_LOCALISE', updated_at = ? where id = ?").run(now, line.equipment_id);
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "inventories", action: "update_line", entityType: "inventory_line", entityId: lineId, entityRef: String(inventoryId), before: { constat: line.constat, observedLocationId: line.observed_location_id }, after: { constat, observedLocationId: obs } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getInventory(inventoryId);
}

export function closeInventory(inventoryId, input, actorId) {
  const inv = getDb().prepare("select * from inventories where id = ?").get(inventoryId);
  if (!inv) throw Errors.notFound("Inventaire introuvable.");
  if (inv.status === "CLOTURE") throw Errors.conflict("Inventaire déjà clôturé.");
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update inventories set status = 'CLOTURE', closed_at = ? where id = ? and status = 'EN_COURS'").run(now, inventoryId).changes;
      if (changed !== 1) throw Errors.conflict("Inventaire déjà clôturé.");
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "inventories", action: "close", entityType: "inventory", entityId: inventoryId, entityRef: inv.reference, before: { status: "EN_COURS" }, after: { status: "CLOTURE" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getInventory(inventoryId);
}

export function inventoryAnomalies(inventoryId) {
  const inv = getDb().prepare("select * from inventories where id = ?").get(inventoryId);
  if (!inv) throw Errors.notFound("Inventaire introuvable.");
  const lines = getDb().prepare("select * from inventory_lines where inventory_id = ? and constat <> 'TROUVE'").all(inventoryId);
  return { inventoryId, anomalies: lines };
}
