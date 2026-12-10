import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";
import { hasPermission } from "./roles.mjs";

const nowIso = () => new Date().toISOString();
const RESOLUTION_TYPES = ["RETOUR_PHYSIQUE", "REGULARISATION", "REFORME"];
const RESOLUTION_STATUSES = ["EN_COURS", "RESOLU"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Résolution terminale déjà existante pour ce constat.");
  if (/résolution non conforme/i.test(msg)) throw Errors.ruleViolation("RESOLUTION_INVALID", "Résolution non conforme aux règles métier.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

export function listResolutions({ equipmentId, status, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (equipmentId !== undefined && equipmentId !== null && equipmentId !== "") {
    where.push("equipment_id = ?"); params.push(V.int(equipmentId, { min: 1, label: "équipement" }));
  }
  if (status) { where.push("status = ?"); params.push(V.enum(status, RESOLUTION_STATUSES, { label: "status" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from component_resolutions ${w} order by id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from component_resolutions ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getResolution(id) {
  const row = getDb().prepare("select * from component_resolutions where id = ?").get(id);
  if (!row) throw Errors.notFound("Résolution introuvable.");
  return row;
}

export function createResolution(input, actorId) {
  const returnType = input?.retour_composant_origine_id ?? input?.returnLineId ?? input?.return_line_id;
  const receptionType = input?.reception_composant_origine_id ?? input?.receptionLineId ?? input?.reception_line_id;
  const hasReturn = returnType !== undefined && returnType !== null && returnType !== "";
  const hasReception = receptionType !== undefined && receptionType !== null && receptionType !== "";
  if (hasReturn === hasReception) throw Errors.validation("Origine du constat : retour XOR réception requis.");
  const returnLineId = hasReturn ? V.int(returnType, { min: 1, label: "ligne de retour" }) : null;
  const receptionLineId = hasReception ? V.int(receptionType, { min: 1, label: "ligne de réception" }) : null;
  if (returnLineId !== null) requireExists("return_lines", returnLineId, "Ligne de retour");
  if (receptionLineId !== null) requireExists("reception_lines", receptionLineId, "Ligne de réception");

  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  requireExists("equipments", equipmentId, "Équipement");
  if (returnLineId !== null) {
    const origin = getDb().prepare("select equipment_id from return_lines where id = ?").get(returnLineId);
    if (origin.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de retour.");
  }
  if (receptionLineId !== null) {
    const origin = getDb().prepare("select equipment_id from reception_lines where id = ?").get(receptionLineId);
    if (origin.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de réception.");
  }
  const resolutionType = V.enum(input?.resolution_type ?? input?.resolutionType ?? input?.type, RESOLUTION_TYPES, { label: "type de résolution" });
  if (resolutionType === "REFORME" && !hasPermission(actorId, "resolutions", "reform_decision")) {
    throw Errors.forbidden("Décision de réforme réservée à GESTIONNAIRE ou ADMINISTRATEUR.");
  }
  const justification = input?.justification !== undefined ? V.string(input.justification, { max: 2000, label: "justification" }) : "";
  if ((resolutionType === "REGULARISATION" || resolutionType === "REFORME") && justification.trim().length < 10) {
    throw Errors.validation("Justification requise (min 10 caractères).");
  }
  // RETOUR_PHYSIQUE requires proof of physical reception
  if (resolutionType === "RETOUR_PHYSIQUE") {
    if (returnLineId !== null) {
      const rl = getDb().prepare("select * from return_lines where id = ?").get(returnLineId);
      if (!rl || rl.constat !== "PRESENT") throw Errors.ruleViolation("NO_PHYSICAL_PROOF", "Preuve de réception physique requise (constat PRESENT).");
      if (rl.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de retour.");
    } else {
      const rl = getDb().prepare("select * from reception_lines where id = ?").get(receptionLineId);
      if (!rl || rl.constat !== "RECU") throw Errors.ruleViolation("NO_PHYSICAL_PROOF", "Preuve de réception physique requise (constat RECU).");
      if (rl.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de réception.");
    }
  }
  // REFORME: block if equipment still attached to a kit (unless detached)
  if (resolutionType === "REFORME") {
    const attached = getDb().prepare("select count(*) as n from kit_equipments where equipment_id = ? and detached_at is null").get(equipmentId).n;
    if (attached > 0) throw Errors.ruleViolation("EQUIPMENT_ATTACHED_TO_KIT", "Détachement explicite du kit requis avant réforme.");
  }

  const documentId = input?.document_id ?? input?.documentId;
  const doc = (documentId !== undefined && documentId !== null && documentId !== "") ? V.int(documentId, { min: 1, label: "document" }) : null;
  if (doc !== null) requireExists("documents", doc, "Document");

  const requestedStatus = input?.status ? V.enum(input.status, RESOLUTION_STATUSES, { label: "status" }) : "EN_COURS";
  const now = nowIso();
  const reference = nextReference("RESOLUTION");
  const decidedBy = actorId ?? null;
  if (decidedBy === null) throw Errors.unauthenticated();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into component_resolutions (reference, retour_composant_origine_id, reception_composant_origine_id, equipment_id, resolution_type, justification, document_id, status, decided_by, decided_at, closed_at)
        values (?, ?, ?, ?, ?, ?, ?, 'EN_COURS', ?, ?, NULL)`).run(
        reference, returnLineId, receptionLineId, equipmentId, resolutionType, justification, doc, decidedBy, now
      );
      if (requestedStatus === "RESOLU") {
        getDb().prepare("update component_resolutions set status = 'RESOLU', closed_at = ? where reference = ?").run(now, reference);
      }
      const row = getDb().prepare("select * from component_resolutions where reference = ?").get(reference);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "resolutions", action: "create", entityType: "resolution", entityId: row.id, entityRef: row.reference, after: { equipmentId, resolutionType, status: row.status } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function resolveResolution(id, input, actorId) {
  const r = getResolution(id);
  if (r.status === "RESOLU") throw Errors.conflict("Résolution déjà résolue.");
  if (r.resolution_type === "REFORME" && !hasPermission(actorId, "resolutions", "reform_decision")) {
    throw Errors.forbidden("Décision de réforme réservée à GESTIONNAIRE ou ADMINISTRATEUR.");
  }
  const justification = input?.justification !== undefined ? V.string(input.justification, { max: 2000, label: "justification" }) : r.justification;
  if ((r.resolution_type === "REGULARISATION" || r.resolution_type === "REFORME") && justification.trim().length < 10) {
    throw Errors.validation("Justification requise (min 10 caractères).");
  }
  // REFORME kit guard
  if (r.resolution_type === "REFORME") {
    const attached = getDb().prepare("select count(*) as n from kit_equipments where equipment_id = ? and detached_at is null").get(r.equipment_id).n;
    if (attached > 0) throw Errors.ruleViolation("EQUIPMENT_ATTACHED_TO_KIT", "Détachement explicite du kit requis avant réforme.");
  }
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update component_resolutions set status = 'RESOLU', justification = ?, closed_at = ? where id = ? and status = 'EN_COURS'").run(justification, now, id).changes;
      if (changed !== 1) throw Errors.conflict("Résolution déjà résolue.");
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "resolutions", action: "resolve", entityType: "resolution", entityId: id, entityRef: r.reference, before: { status: "EN_COURS" }, after: { status: "RESOLU" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getResolution(id);
}
