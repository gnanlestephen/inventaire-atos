import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const ASSIGNMENT_STATUSES = ["ACTIVE", "RETOUR_EN_COURS", "CLOTUREE"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Affectation incompatible ou déjà existante.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

export function listAssignments({ status, objectType, beneficiaryType, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (status) { where.push("status = ?"); params.push(V.enum(status, ASSIGNMENT_STATUSES, { label: "status" })); }
  if (objectType === "equipment") { where.push("equipment_id is not null"); }
  if (objectType === "kit") { where.push("kit_id is not null"); }
  if (beneficiaryType === "member") { where.push("beneficiary_member_id is not null"); }
  if (beneficiaryType === "team") { where.push("beneficiary_team_id is not null"); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select a.*, e.reference as equipment_reference, k.reference as kit_reference, m.first_name, m.last_name, t.name as team_name
    from assignments a
    left join equipments e on e.id = a.equipment_id
    left join kits k on k.id = a.kit_id
    left join members m on m.id = a.beneficiary_member_id
    left join teams t on t.id = a.beneficiary_team_id
    ${w} order by a.id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from assignments a ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getAssignment(id) {
  const row = getDb().prepare(`select a.*, e.reference as equipment_reference, k.reference as kit_reference, m.first_name, m.last_name, t.name as team_name
    from assignments a
    left join equipments e on e.id = a.equipment_id
    left join kits k on k.id = a.kit_id
    left join members m on m.id = a.beneficiary_member_id
    left join teams t on t.id = a.beneficiary_team_id
    where a.id = ?`).get(id);
  if (!row) throw Errors.notFound("Affectation introuvable.");
  return row;
}

export function createAssignment(input, actorId) {
  const eqRaw = input?.equipment_id ?? input?.equipmentId;
  const kitRaw = input?.kit_id ?? input?.kitId;
  const hasEq = eqRaw !== undefined && eqRaw !== null && eqRaw !== "";
  const hasKit = kitRaw !== undefined && kitRaw !== null && kitRaw !== "";
  if (hasEq === hasKit) throw Errors.validation("Objet affecté : équipement XOR kit requis.");
  const memRaw = input?.beneficiary_member_id ?? input?.beneficiaryMemberId;
  const teamRaw = input?.beneficiary_team_id ?? input?.beneficiaryTeamId;
  const hasMem = memRaw !== undefined && memRaw !== null && memRaw !== "";
  const hasTeam = teamRaw !== undefined && teamRaw !== null && teamRaw !== "";
  if (hasMem === hasTeam) throw Errors.validation("Bénéficiaire : membre XOR équipe requis.");

  const equipmentId = hasEq ? V.int(eqRaw, { min: 1, label: "équipement" }) : null;
  const kitId = hasKit ? V.int(kitRaw, { min: 1, label: "kit" }) : null;
  const memberId = hasMem ? V.int(memRaw, { min: 1, label: "membre" }) : null;
  const teamId = hasTeam ? V.int(teamRaw, { min: 1, label: "équipe" }) : null;
  if (equipmentId !== null) requireExists("equipments", equipmentId, "Équipement");
  if (kitId !== null) requireExists("kits", kitId, "Kit");
  if (memberId !== null) requireExists("members", memberId, "Membre");
  if (teamId !== null) requireExists("teams", teamId, "Équipe");

  // availability checks
  if (equipmentId !== null) {
    const eq = getDb().prepare("select * from equipments where id = ?").get(equipmentId);
    if (eq.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("EQUIPMENT_NOT_AVAILABLE", "Équipement non disponible.");
    if (["PERDU", "VOLE"].includes(eq.presence)) throw Errors.ruleViolation("EQUIPMENT_LOST", "Équipement perdu/volé : affectation impossible.");
  }
  if (kitId !== null) {
    const kit = getDb().prepare("select * from kits where id = ?").get(kitId);
    if (kit.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("KIT_NOT_AVAILABLE", "Kit non disponible.");
  }

  const note = input?.note !== undefined ? V.string(input.note, { max: 400, label: "note" }) : "";
  const reference = nextReference("ASSIGNMENT");
  const mvRef = equipmentId !== null ? nextReference("MOVEMENT") : null;
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into assignments (reference, equipment_id, kit_id, beneficiary_member_id, beneficiary_team_id, status, assigned_at, note, created_by)
        values (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`).run(reference, equipmentId, kitId, memberId, teamId, now, note, actorId ?? null);
      const row = getDb().prepare("select * from assignments where reference = ?").get(reference);
      if (equipmentId !== null) {
        getDb().prepare("update equipments set statut_gestion = 'AFFECTE', updated_at = ? where id = ?").run(now, equipmentId);
        getDb().prepare(`insert into asset_movements (reference, type, equipment_id, status, occurred_at, recorded_at, recorded_by, notes)
          values (?, 'AFFECTATION', ?, 'TERMINE', ?, ?, ?, ?)`).run(mvRef, equipmentId, now, now, actorId ?? null, "Affectation");
      }
      if (kitId !== null) {
        getDb().prepare("update kits set statut_gestion = 'AFFECTE', updated_at = ? where id = ?").run(now, kitId);
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "assignments", action: "create", entityType: "assignment", entityId: row.id, entityRef: row.reference, after: { reference, equipmentId, kitId, memberId, teamId } });
      return getAssignment(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}
export function closeAssignment(assignmentId, input, actorId) {
  const a = getDb().prepare("select * from assignments where id = ?").get(assignmentId);
  if (!a) throw Errors.notFound("Affectation introuvable.");
  if (a.status === "CLOTUREE") throw Errors.conflict("Affectation déjà clôturée.");
  if (a.status !== "ACTIVE" && a.status !== "RETOUR_EN_COURS") throw Errors.ruleViolation("ASSIGNMENT_NOT_CLOSABLE", "Affectation non clôturable.");

  const openReturns = getDb().prepare("select count(*) as n from returns where assignment_id = ? and status <> 'CLOTURE'").get(a.id).n;
  if (openReturns > 0) {
    throw Errors.ruleViolation("ASSIGNMENT_RETURN_OPEN", "Clôture impossible : un retour est encore ouvert.");
  }

  const componentIds = [];
  if (a.equipment_id !== null) componentIds.push(a.equipment_id);
  if (a.kit_id !== null) {
    const comps = getDb().prepare("select equipment_id from kit_equipments where kit_id = ? and detached_at is null").all(a.kit_id);
    for (const c of comps) componentIds.push(c.equipment_id);
  }

  const notClosed = [];
  for (const eid of componentIds) {
    const physicallyReturned = getDb().prepare(`select count(*) as n from return_lines rl join returns r on r.id = rl.return_id
      where r.assignment_id = ? and r.status = 'CLOTURE' and rl.equipment_id = ? and rl.constat = 'PRESENT'`).get(a.id, eid).n > 0;
    // The exact origin is the latest non-PRESENT return line for this
    // component in this assignment. A resolution for an older constat of the
    // same equipment does not close the current one.
    const latest = getDb().prepare(`select rl.id from return_lines rl
      join returns r on r.id = rl.return_id
      where r.assignment_id = ? and rl.equipment_id = ? and rl.constat <> 'PRESENT'
        and r.status = 'CLOTURE'
      order by rl.id desc limit 1`).get(a.id, eid);
    const terminallyResolved = latest ? getDb().prepare(`select count(*) as n from component_resolutions cr
      where cr.status = 'RESOLU' and cr.retour_composant_origine_id = ? and cr.equipment_id = ?`).get(latest.id, eid).n > 0 : false;
    if (!physicallyReturned && !terminallyResolved) notClosed.push(eid);
  }
  if (notClosed.length) {
    throw Errors.ruleViolation("ASSIGNMENT_CLOSE_BLOCKED", "Clôture impossible : composants non retournés ou sans résolution terminale du constat exact.", { componentIds: notClosed });
  }

  const now = nowIso();
  try {
    transaction(() => {
      const changed = getDb().prepare("update assignments set status = 'CLOTUREE', closed_at = ? where id = ? and status <> 'CLOTUREE'").run(now, assignmentId).changes;
      if (changed !== 1) throw Errors.conflict("Affectation déjà clôturée.");
      if (a.equipment_id !== null) {
        const physicallyReturned = getDb().prepare(`select count(*) as n from return_lines rl join returns r on r.id = rl.return_id
          where r.assignment_id = ? and r.status = 'CLOTURE' and rl.equipment_id = ? and rl.constat = 'PRESENT'`).get(a.id, a.equipment_id).n > 0;
        if (physicallyReturned) {
          getDb().prepare("update equipments set statut_gestion = ?, updated_at = ? where id = ?").run("DISPONIBLE", now, a.equipment_id);
        }
      }
      if (a.kit_id !== null) {
        const comps = getDb().prepare("select equipment_id from kit_equipments where kit_id = ? and detached_at is null").all(a.kit_id);
        let allPresent = comps.length > 0;
        for (const c of comps) {
          const pr = getDb().prepare(`select count(*) as n from return_lines rl join returns r on r.id = rl.return_id
            where r.assignment_id = ? and r.status = 'CLOTURE' and rl.equipment_id = ? and rl.constat = 'PRESENT'`).get(a.id, c.equipment_id).n > 0;
          if (!pr) { allPresent = false; break; }
        }
        if (allPresent) {
          getDb().prepare("update kits set statut_gestion = ?, updated_at = ? where id = ?").run("DISPONIBLE", now, a.kit_id);
        }
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "assignments", action: "close", entityType: "assignment", entityId: assignmentId, entityRef: a.reference, before: { status: a.status }, after: { status: "CLOTUREE" } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getAssignment(assignmentId);
}
