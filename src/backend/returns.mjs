import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const RETURN_STATUSES = ["RETOUR_EN_COURS", "RETOUR_PARTIEL", "CLOTURE"];
const RETURN_CONSTATS = ["PRESENT", "ABSENT", "REFUSE"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Composant déjà en retour ou hors affectation.");
  if (/composant déjà en retour|hors affectation/i.test(msg)) throw Errors.ruleViolation("RETURN_LINE_CONFLICT", "Composant déjà en retour ouvert ou hors affectation.");
  if (/composant non résolu/i.test(msg)) throw Errors.ruleViolation("RETURN_CLOSE_BLOCKED", "Clôture impossible : composant non résolu.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

function recomputeReturnStatus(returnId) {
  const total = getDb().prepare("select count(*) as n from return_lines where return_id = ?").get(returnId).n;
  const present = getDb().prepare("select count(*) as n from return_lines where return_id = ? and constat = 'PRESENT'").get(returnId).n;
  const status = total > 0 && present < total ? "RETOUR_PARTIEL" : "RETOUR_EN_COURS";
  getDb().prepare("update returns set status = ? where id = ? and status <> 'CLOTURE'").run(status, returnId);
  return status;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

export function listReturns({ status, assignmentId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (status) { where.push("status = ?"); params.push(V.enum(status, RETURN_STATUSES, { label: "status" })); }
  if (assignmentId !== undefined && assignmentId !== null && assignmentId !== "") {
    where.push("assignment_id = ?"); params.push(V.int(assignmentId, { min: 1, label: "affectation" }));
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from returns ${w} order by id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from returns ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getReturn(id) {
  const row = getDb().prepare("select * from returns where id = ?").get(id);
  if (!row) throw Errors.notFound("Retour introuvable.");
  const lines = getDb().prepare("select * from return_lines where return_id = ? order by id asc").all(id);
  return { ...row, lines };
}

export function createReturn(input, actorId) {
  const assignmentId = V.int(input?.assignment_id ?? input?.assignmentId, { min: 1, label: "affectation" });
  const assignment = getDb().prepare("select * from assignments where id = ?").get(assignmentId);
  if (!assignment) throw Errors.notFound("Affectation introuvable.");
  if (assignment.status === "CLOTUREE") throw Errors.ruleViolation("ASSIGNMENT_CLOSED", "Affectation déjà clôturée.");
  const returnedAt = input?.returned_at ?? input?.returnedAt ?? nowIso();
  const locationId = input?.location_id ?? input?.locationId;
  const loc = locationId !== undefined && locationId !== null && locationId !== "" ? V.int(locationId, { min: 1, label: "emplacement" }) : null;
  if (loc !== null) requireExists("locations", loc, "Emplacement");
  if (input?.status !== undefined && input?.status !== null && input?.status !== "") {
    throw Errors.validation("Le statut de retour est calculé par le serveur.");
  }
  const note = input?.note !== undefined ? V.string(input.note, { max: 400, label: "note" }) : "";
  const reference = nextReference("RETURN");
  const mvRef = nextReference("MOVEMENT");
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      const current = getDb().prepare("select status from assignments where id = ?").get(assignmentId);
      if (!current || current.status === "CLOTUREE") throw Errors.ruleViolation("ASSIGNMENT_CLOSED", "Affectation déjà clôturée.");
      getDb().prepare(`insert into returns (reference, assignment_id, equipment_id, kit_id, returned_at, location_id, status, note, created_by)
        values (?, ?, ?, ?, ?, ?, 'RETOUR_EN_COURS', ?, ?)`).run(
        reference, assignmentId, assignment.equipment_id, assignment.kit_id, returnedAt, loc, note, actorId ?? null
      );
      getDb().prepare("update assignments set status = 'RETOUR_EN_COURS' where id = ? and status = 'ACTIVE'").run(assignmentId);
      getDb().prepare(`insert into asset_movements (reference, type, equipment_id, kit_id, from_location_id, to_location_id, status, occurred_at, recorded_at, recorded_by, notes)
        values (?, 'RETOUR_AFFECTATION', ?, ?, NULL, ?, 'TERMINE', ?, ?, ?, ?)`).run(
        mvRef, assignment.equipment_id, assignment.kit_id, loc, returnedAt, now, actorId ?? null, note || "Retour affectation"
      );
      const row = getDb().prepare("select * from returns where reference = ?").get(reference);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "returns", action: "create", entityType: "return", entityId: row.id, entityRef: row.reference, after: { assignmentId, returnedAt } });
      return getReturn(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function addReturnLine(returnId, input, actorId) {
  const r = getDb().prepare("select * from returns where id = ?").get(returnId);
  if (!r) throw Errors.notFound("Retour introuvable.");
  if (r.status === "CLOTURE") throw Errors.ruleViolation("RETURN_CLOSED", "Retour clôturé.");
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  const constat = V.enum(input?.constat ?? input?.status, RETURN_CONSTATS, { label: "constat" });
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const now = nowIso();
  try {
    transaction(() => {
      const current = getDb().prepare("select status from returns where id = ?").get(returnId);
      if (!current || current.status === "CLOTURE") throw Errors.ruleViolation("RETURN_CLOSED", "Retour clôturé.");
      getDb().prepare("insert into return_lines (return_id, equipment_id, constat, comment) values (?, ?, ?, ?)").run(returnId, equipmentId, constat, comment);
      recomputeReturnStatus(returnId);
      // mirror constat on equipment presence
      if (constat === "ABSENT") {
        getDb().prepare("update equipments set presence = 'NON_LOCALISE', updated_at = ? where id = ?").run(now, equipmentId);
      } else if (constat === "PRESENT") {
        getDb().prepare("update equipments set presence = 'PRESENT', updated_at = ? where id = ?").run(now, equipmentId);
      } else if (constat === "REFUSE") {
        getDb().prepare("update equipments set presence = 'PRESENT', updated_at = ? where id = ?").run(now, equipmentId);
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "returns", action: "add_line", entityType: "return_line", entityId: equipmentId, entityRef: String(returnId), after: { returnId, equipmentId, constat } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getReturn(returnId);
}

export function closeReturn(returnId, actorId) {
  const r = getDb().prepare("select * from returns where id = ?").get(returnId);
  if (!r) throw Errors.notFound("Retour introuvable.");
  if (r.status === "CLOTURE") throw Errors.conflict("Retour déjà clôturé.");
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update returns set status = 'CLOTURE', closed_at = ? where id = ? and status <> 'CLOTURE'").run(now, returnId).changes;
      if (changed !== 1) throw Errors.conflict("Retour déjà clôturé.");
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "returns", action: "close", entityType: "return", entityId: returnId, entityRef: r.reference, before: { status: r.status }, after: { status: "CLOTURE" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getReturn(returnId);
}

export function returnProgress(returnId) {
  const r = getReturn(returnId);
  const total = r.lines.length;
  const present = r.lines.filter((l) => l.constat === "PRESENT").length;
  const nonPresentLines = r.lines.filter((l) => l.constat !== "PRESENT");
  let resolved = 0;
  for (const line of nonPresentLines) {
    const n = getDb().prepare("select count(*) as n from component_resolutions where retour_composant_origine_id = ? and status = 'RESOLU'").get(line.id).n;
    if (n > 0) resolved += 1;
  }
  const nonPresent = nonPresentLines.length;
  return {
    returnId,
    total,
    present,
    nonPresent,
    resolved,
    unresolved: nonPresent - resolved,
    status: r.status,
    partial: total > 0 && present < total,
  };
}