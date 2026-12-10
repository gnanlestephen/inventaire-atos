import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const MAINT_STATUSES = ["OUVERT", "EN_COURS", "CLOTURE", "ANNULE"];
const ETATS_PHYSIQUES = ["NEUF", "BON", "USAGE", "A_REPARER", "HORS_SERVICE"];
const ETATS_CONFORMES = ["NEUF", "BON", "USAGE"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Ordre de maintenance déjà existant.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

export function listMaintenanceOrders({ status, equipmentId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (status) { where.push("status = ?"); params.push(V.enum(status, MAINT_STATUSES, { label: "status" })); }
  if (equipmentId !== undefined && equipmentId !== null && equipmentId !== "") {
    where.push("equipment_id = ?"); params.push(V.int(equipmentId, { min: 1, label: "équipement" }));
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from maintenance_orders ${w} order by id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from maintenance_orders ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getMaintenanceOrder(id) {
  const row = getDb().prepare("select * from maintenance_orders where id = ?").get(id);
  if (!row) throw Errors.notFound("Ordre de maintenance introuvable.");
  const movements = getDb().prepare("select * from asset_movements where maintenance_id = ? order by id asc").all(id);
  return { ...row, movements };
}

export function createMaintenanceOrder(input, actorId) {
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  const eq = getDb().prepare("select * from equipments where id = ?").get(equipmentId);
  if (!eq) throw Errors.validation("Équipement inconnu.");
  if (eq.statut_gestion === "RETIRE") throw Errors.ruleViolation("EQUIPMENT_RETIRED", "Équipement retiré : maintenance impossible.");
  if (["PERDU", "VOLE"].includes(eq.presence)) throw Errors.ruleViolation("EQUIPMENT_LOST", "Équipement perdu/volé : maintenance impossible.");
  const open = getDb().prepare("select count(*) as n from maintenance_orders where equipment_id = ? and status in ('OUVERT','EN_COURS')").get(equipmentId).n;
  if (open > 0) throw Errors.conflict("Un ordre de maintenance est déjà ouvert pour cet équipement.");
  const interventionType = V.string(input?.intervention_type ?? input?.interventionType ?? input?.type, { min: 1, max: 120, label: "type d'intervention" });
  const provider = input?.provider !== undefined ? V.string(input.provider, { max: 120, label: "prestataire" }) : "";
  const diagnosis = input?.diagnosis !== undefined ? V.string(input.diagnosis, { max: 1000, label: "diagnostic" }) : "";
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const now = nowIso();
  const reference = nextReference("MAINTENANCE");
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into maintenance_orders (reference, equipment_id, intervention_type, provider, status, opened_at, diagnosis, created_by)
        values (?, ?, ?, ?, 'OUVERT', ?, ?, ?)`).run(reference, equipmentId, interventionType, provider, now, diagnosis, actorId);
      const row = getDb().prepare("select * from maintenance_orders where reference = ?").get(reference);
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "create", entityType: "maintenance_order", entityId: row.id, entityRef: row.reference, after: { equipmentId, interventionType } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(created.id);
}

export function startMaintenance(orderId, actorId) {
  const o = getMaintenanceOrder(orderId);
  if (o.status !== "OUVERT") throw Errors.ruleViolation("MAINTENANCE_NOT_OPEN", "Ordre non ouvrable.");
  const eq = getDb().prepare("select * from equipments where id = ?").get(o.equipment_id);
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const now = nowIso();
  const mvRef = nextReference("MOVEMENT");
  try {
    transaction(() => {
      const changed = getDb().prepare("update maintenance_orders set status = 'EN_COURS' where id = ? and status = 'OUVERT'").run(orderId).changes;
      if (changed !== 1) throw Errors.conflict("Ordre déjà démarré.");
      getDb().prepare("update equipments set statut_gestion = 'EN_MAINTENANCE', updated_at = ? where id = ?").run(now, o.equipment_id);
      getDb().prepare(`insert into asset_movements (reference, type, equipment_id, from_location_id, to_location_id, maintenance_id, status, occurred_at, recorded_at, recorded_by, notes)
        values (?, 'TRANSFERT_MAINTENANCE', ?, ?, NULL, ?, 'TERMINE', ?, ?, ?, ?)`).run(mvRef, o.equipment_id, eq.location_id, orderId, now, now, actorId, "Transfert maintenance");
      const mv = getDb().prepare("select id from asset_movements where reference = ?").get(mvRef);
      getDb().prepare("update maintenance_orders set movement_id = ? where id = ?").run(mv.id, orderId);
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "start", entityType: "maintenance_order", entityId: orderId, entityRef: o.reference, before: { status: "OUVERT" }, after: { status: "EN_COURS" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(orderId);
}

export function returnMaintenance(orderId, actorId) {
  const o = getMaintenanceOrder(orderId);
  if (o.status !== "EN_COURS") throw Errors.ruleViolation("MAINTENANCE_NOT_IN_PROGRESS", "Ordre non en cours.");
  if (o.returned_at) throw Errors.conflict("Retour de maintenance déjà enregistré.");
  const eq = getDb().prepare("select * from equipments where id = ?").get(o.equipment_id);
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const now = nowIso();
  const mvRef = nextReference("MOVEMENT");
  try {
    transaction(() => {
      const changed = getDb().prepare("update maintenance_orders set returned_at = ? where id = ? and status = 'EN_COURS' and returned_at is null").run(now, orderId).changes;
      if (changed !== 1) throw Errors.conflict("Retour de maintenance déjà enregistré.");
      getDb().prepare(`insert into asset_movements (reference, type, equipment_id, from_location_id, to_location_id, maintenance_id, status, occurred_at, recorded_at, recorded_by, notes)
        values (?, 'RETOUR_MAINTENANCE', ?, NULL, ?, ?, 'TERMINE', ?, ?, ?, ?)`).run(mvRef, o.equipment_id, eq.location_id, orderId, now, now, actorId, "Retour maintenance");
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "return", entityType: "maintenance_order", entityId: orderId, entityRef: o.reference, after: { returned: true, returnedAt: now } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(orderId);
}

export function verifyMaintenance(orderId, input, actorId) {
  const o = getMaintenanceOrder(orderId);
  if (o.status !== "EN_COURS") throw Errors.ruleViolation("MAINTENANCE_NOT_IN_PROGRESS", "Ordre non en cours.");
  if (!o.returned_at) throw Errors.ruleViolation("MAINTENANCE_NOT_RETURNED", "Retour de maintenance non enregistré : vérification impossible.");
  if (o.verified_at) throw Errors.conflict("Vérification déjà enregistrée.");
  const etat = V.enum(input?.etat_physique ?? input?.condition, ETATS_PHYSIQUES, { label: "état physique" });
  if (!ETATS_CONFORMES.includes(etat)) {
    throw Errors.ruleViolation("MAINTENANCE_NOT_CONFORM", "État physique non conforme : remise en disponibilité impossible.");
  }
  const note = input?.note !== undefined ? V.string(input.note, { max: 1000, label: "note de vérification" }) : "";
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare(`update maintenance_orders
        set verified_at = ?, verified_by = ?, verified_etat_physique = ?, verification_note = ?
        where id = ? and status = 'EN_COURS' and returned_at is not null and verified_at is null`).run(now, actorId, etat, note, orderId).changes;
      if (changed !== 1) throw Errors.conflict("Vérification déjà enregistrée ou ordre non vérifiable.");
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "verify", entityType: "maintenance_order", entityId: orderId, entityRef: o.reference, after: { verifiedAt: now, verifiedBy: actorId, etatPhysique: etat } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(orderId);
}

export function closeMaintenance(orderId, input, actorId) {
  const o = getMaintenanceOrder(orderId);
  if (o.status !== "EN_COURS") throw Errors.ruleViolation("MAINTENANCE_NOT_IN_PROGRESS", "Ordre non en cours.");
  if (!o.returned_at) throw Errors.ruleViolation("MAINTENANCE_NOT_RETURNED", "Retour de maintenance non enregistré : clôture impossible.");
  if (!o.verified_at || !o.verified_by) throw Errors.ruleViolation("RETURN_NOT_VERIFIED", "Vérification serveur absente : clôture impossible.");
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const diagnosis = input?.diagnosis !== undefined ? V.string(input.diagnosis, { max: 1000, label: "diagnostic" }) : o.diagnosis;
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update maintenance_orders set status = 'CLOTURE', closed_at = ?, diagnosis = ? where id = ? and status = 'EN_COURS' and verified_at is not null").run(now, diagnosis, orderId).changes;
      if (changed !== 1) throw Errors.conflict("Ordre déjà clôturé ou non vérifié.");
      const eq = getDb().prepare("select * from equipments where id = ?").get(o.equipment_id);
      const otherOpen = getDb().prepare("select count(*) as n from maintenance_orders where equipment_id = ? and id <> ? and status in ('OUVERT','EN_COURS')").get(o.equipment_id, orderId).n;
      const nextStatus = otherOpen > 0 ? "EN_MAINTENANCE" : (eq.current_kit_id !== null ? "DANS_KIT" : "DISPONIBLE");
      getDb().prepare("update equipments set etat_physique = ?, statut_gestion = ?, updated_at = ? where id = ?").run(o.verified_etat_physique, nextStatus, now, o.equipment_id);
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "close", entityType: "maintenance_order", entityId: orderId, entityRef: o.reference, before: { status: "EN_COURS" }, after: { status: "CLOTURE", verifiedBy: o.verified_by, etatPhysique: o.verified_etat_physique } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(orderId);
}

export function cancelMaintenance(orderId, input, actorId) {
  const o = getMaintenanceOrder(orderId);
  if (o.status !== "OUVERT" && o.status !== "EN_COURS") throw Errors.ruleViolation("MAINTENANCE_NOT_CANCELLABLE", "Ordre non annulable.");
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update maintenance_orders set status = 'ANNULE', closed_at = ? where id = ? and status in ('OUVERT','EN_COURS')").run(now, orderId).changes;
      if (changed !== 1) throw Errors.conflict("Ordre déjà annulé ou clôturé.");
      if (o.status === "EN_COURS") {
        const eq = getDb().prepare("select * from equipments where id = ?").get(o.equipment_id);
        const otherOpen = getDb().prepare("select count(*) as n from maintenance_orders where equipment_id = ? and id <> ? and status in ('OUVERT','EN_COURS')").get(o.equipment_id, orderId).n;
        if (otherOpen === 0) {
          getDb().prepare("update equipments set statut_gestion = ?, updated_at = ? where id = ?").run(eq.current_kit_id !== null ? "DANS_KIT" : "DISPONIBLE", now, o.equipment_id);
        }
      }
      writeAudit({ occurredAt: now, actorId, module: "maintenance", action: "cancel", entityType: "maintenance_order", entityId: orderId, entityRef: o.reference, before: { status: o.status }, after: { status: "ANNULE" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getMaintenanceOrder(orderId);
}
