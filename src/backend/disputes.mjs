import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const DISPUTE_STATUSES = ["OUVERT", "EN_COURS", "CLOTURE"];
const DISPUTE_CONSTATS = ["ABSENT", "REFUSE"];
const DISPUTE_PRIORITIES = ["HAUTE", "MOYENNE", "BASSE"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Litige déjà ouvert pour cet équipement.");
  if (/clôture de litige incomplète/i.test(msg)) throw Errors.ruleViolation("DISPUTE_CLOSE_INCOMPLETE", "Clôture de litige incomplète.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

export function listDisputes({ status, equipmentId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (status) { where.push("status = ?"); params.push(V.enum(status, DISPUTE_STATUSES, { label: "status" })); }
  if (equipmentId !== undefined && equipmentId !== null && equipmentId !== "") {
    where.push("equipment_id = ?"); params.push(V.int(equipmentId, { min: 1, label: "équipement" }));
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from disputes ${w} order by id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from disputes ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getDispute(id) {
  const row = getDb().prepare("select * from disputes where id = ?").get(id);
  if (!row) throw Errors.notFound("Litige introuvable.");
  const events = getDb().prepare("select * from dispute_events where dispute_id = ? order by id asc").all(id);
  let origin = null;
  if (row.reception_composant_origine_id) {
    origin = getDb().prepare(`select 'RECEPTION' as origin_type, rl.id as line_id, rl.constat, rl.comment,
        r.id as reception_id, r.reference as reception_reference, r.received_at,
        m.id as manifest_id, m.number as manifest_number,
        e.reference as equipment_reference, e.name as equipment_name
      from reception_lines rl join receptions r on r.id = rl.reception_id
      join manifests m on m.id = r.manifest_id join equipments e on e.id = rl.equipment_id
      where rl.id = ?`).get(row.reception_composant_origine_id) || null;
  } else if (row.retour_composant_origine_id) {
    origin = getDb().prepare(`select 'RETOUR' as origin_type, rl.id as line_id, rl.constat, rl.comment,
        r.id as return_id, r.reference as return_reference, r.returned_at,
        e.reference as equipment_reference, e.name as equipment_name
      from return_lines rl join returns r on r.id = rl.return_id join equipments e on e.id = rl.equipment_id
      where rl.id = ?`).get(row.retour_composant_origine_id) || null;
  }
  return { ...row, events, origin };
}

export function createDispute(input, actorId) {
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  if (!getDb().prepare("select id from equipments where id = ?").get(equipmentId)) throw Errors.validation("Équipement inconnu.");
  const requestedConstat = input?.constat !== undefined && input?.constat !== null && input?.constat !== ""
    ? V.enum(input.constat, DISPUTE_CONSTATS, { label: "constat" }) : null;
  const priority = input?.priority ? V.enum(input.priority, DISPUTE_PRIORITIES, { label: "priorité" }) : "MOYENNE";
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const retLine = input?.retour_composant_origine_id ?? input?.returnLineId ?? input?.return_line_id;
  const recLine = input?.reception_composant_origine_id ?? input?.receptionLineId ?? input?.reception_line_id;
  const hasRet = retLine !== undefined && retLine !== null && retLine !== "";
  const hasRec = recLine !== undefined && recLine !== null && recLine !== "";
  if (!hasRet && !hasRec) throw Errors.validation("Origine du constat requise (retour ou réception).");
  const returnLineId = hasRet ? V.int(retLine, { min: 1, label: "ligne de retour" }) : null;
  const receptionLineId = hasRec ? V.int(recLine, { min: 1, label: "ligne de réception" }) : null;
  let originConstat = null;
  if (returnLineId !== null) {
    const line = getDb().prepare("select equipment_id, constat from return_lines where id = ?").get(returnLineId);
    if (!line) throw Errors.validation("Ligne de retour inconnue.");
    if (line.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de retour.");
    if (!DISPUTE_CONSTATS.includes(line.constat)) throw Errors.ruleViolation("ORIGIN_NOT_DISPUTABLE", "Le constat d'origine n'ouvre pas de litige.");
    originConstat = line.constat;
  }
  if (receptionLineId !== null) {
    const line = getDb().prepare("select equipment_id, constat from reception_lines where id = ?").get(receptionLineId);
    if (!line) throw Errors.validation("Ligne de réception inconnue.");
    if (line.equipment_id !== equipmentId) throw Errors.validation("Équipement incohérent avec la ligne de réception.");
    if (!DISPUTE_CONSTATS.includes(line.constat)) throw Errors.ruleViolation("ORIGIN_NOT_DISPUTABLE", "Le constat d'origine n'ouvre pas de litige.");
    originConstat = line.constat;
  }
  // Le constat du litige doit être celui de la ligne d'origine, jamais un choix libre.
  const constat = originConstat;
  if (requestedConstat !== null && requestedConstat !== originConstat) {
    throw Errors.validation("Constat incohérent avec le constat d'origine.");
  }
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();

  const now = nowIso();
  const reference = nextReference("DISPUTE");
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into disputes (reference, equipment_id, retour_composant_origine_id, reception_composant_origine_id, constat, priority, status, opened_at, opened_by, comment)
        values (?, ?, ?, ?, ?, ?, 'OUVERT', ?, ?, ?)`).run(
        reference, equipmentId, returnLineId, receptionLineId, constat, priority, now, actorId ?? null, comment
      );
      const row = getDb().prepare("select * from disputes where reference = ?").get(reference);
      getDb().prepare("insert into dispute_events (dispute_id, action, comment, actor_id, created_at) values (?, 'OPEN', ?, ?, ?)").run(row.id, comment, actorId ?? null, now);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "disputes", action: "open", entityType: "dispute", entityId: row.id, entityRef: row.reference, after: { equipmentId, constat, priority } });
      return getDispute(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function addDisputeEvent(disputeId, input, actorId) {
  const d = getDb().prepare("select * from disputes where id = ?").get(disputeId);
  if (!d) throw Errors.notFound("Litige introuvable.");
  if (d.status === "CLOTURE") throw Errors.conflict("Litige clôturé : ajout d'événement interdit.");
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const action = V.string(input?.action, { min: 1, max: 80, label: "action" });
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const now = nowIso();
  transaction(() => {
    const current = getDb().prepare("select status from disputes where id = ?").get(disputeId);
    if (!current || current.status === "CLOTURE") throw Errors.conflict("Litige clôturé : ajout d'événement interdit.");
    getDb().prepare("insert into dispute_events (dispute_id, action, comment, actor_id, created_at) values (?, ?, ?, ?, ?)").run(disputeId, action, comment, actorId ?? null, now);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "disputes", action: "event", entityType: "dispute", entityId: disputeId, entityRef: d.reference, after: { action } });
  });
  return getDispute(disputeId);
}

export function closeDispute(disputeId, input, actorId) {
  const d = getDb().prepare("select * from disputes where id = ?").get(disputeId);
  if (!d) throw Errors.notFound("Litige introuvable.");
  if (d.status === "CLOTURE") throw Errors.conflict("Litige déjà clôturé.");
  if (actorId === null || actorId === undefined) throw Errors.unauthenticated();
  const decision = V.string(input?.decision, { min: 1, max: 2000, label: "décision" });
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : d.comment;
  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update disputes set status = 'CLOTURE', closed_at = ?, closed_by = ?, decision = ?, comment = ? where id = ? and status <> 'CLOTURE'").run(now, actorId ?? null, decision, comment, disputeId).changes;
      if (changed !== 1) throw Errors.conflict("Litige déjà clôturé.");
      getDb().prepare("insert into dispute_events (dispute_id, action, comment, actor_id, created_at) values (?, 'CLOSE', ?, ?, ?)").run(disputeId, decision, actorId ?? null, now);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "disputes", action: "close", entityType: "dispute", entityId: disputeId, entityRef: d.reference, before: { status: d.status }, after: { status: "CLOTURE", decision } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getDispute(disputeId);
}
