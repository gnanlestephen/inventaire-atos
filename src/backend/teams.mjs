import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const TEAM_STATUSES = ["ACTIVE", "SUSPENDUE"];
const MEMBER_STATUSES = ["ACTIF", "INACTIF"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Doublon détecté.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  if (/responsable doit être membre/i.test(msg)) throw Errors.ruleViolation("LEAD_NOT_MEMBER", msg);
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

export function listTeams({ q = "", status, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (q) { const l = `%${String(q).toLowerCase()}%`; where.push("(lower(code) like ? or lower(name) like ?)"); params.push(l, l); }
  if (status) { where.push("status = ?"); params.push(V.enum(status, TEAM_STATUSES, { label: "status" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select t.*, l.name as site_location_name from teams t left join locations l on l.id = t.site_location_id ${w} order by t.name asc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from teams ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getTeam(id) {
  const row = getDb().prepare(`select t.*, l.name as site_location_name from teams t left join locations l on l.id = t.site_location_id where t.id = ?`).get(id);
  if (!row) throw Errors.notFound("Équipe introuvable.");
  return row;
}

export function createTeam(input, actorId) {
  const code = V.string(input?.code, { min: 1, max: 40, label: "code" });
  const name = V.string(input?.name, { min: 1, max: 120, label: "nom" });
  const siteLocationId = input?.site_location_id ?? input?.siteLocationId;
  const loc = siteLocationId !== undefined && siteLocationId !== null && siteLocationId !== "" ? V.int(siteLocationId, { min: 1, label: "emplacement" }) : null;
  if (loc !== null) requireExists("locations", loc, "Emplacement");
  // lead optional; if provided must be member of team (impossible before creation) -> require null on create
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into teams (code, name, site_location_id, lead_member_id, status, created_at, updated_at) values (?, ?, ?, null, 'ACTIVE', ?, ?)").run(code, name, loc, now, now);
      const row = getDb().prepare("select * from teams where code = ?").get(code);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "teams", action: "create", entityType: "team", entityId: row.id, entityRef: row.code, after: { code, name, siteLocationId: loc } });
      return getTeam(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateTeam(id, input, actorId) {
  const existing = getTeam(id);
  const before = { code: existing.code, name: existing.name, site_location_id: existing.site_location_id, lead_member_id: existing.lead_member_id, status: existing.status };
  const code = input?.code !== undefined ? V.string(input.code, { min: 1, max: 40, label: "code" }) : existing.code;
  const name = input?.name !== undefined ? V.string(input.name, { min: 1, max: 120, label: "nom" }) : existing.name;
  const siteLocationId = (input?.site_location_id !== undefined || input?.siteLocationId !== undefined)
    ? ( (input.site_location_id ?? input.siteLocationId) === null || (input.site_location_id ?? input.siteLocationId) === "" ? null : V.int(input.site_location_id ?? input.siteLocationId, { min: 1, label: "emplacement" }) )
    : existing.site_location_id;
  if (siteLocationId !== null) requireExists("locations", siteLocationId, "Emplacement");
  const status = input?.status !== undefined ? V.enum(input.status, TEAM_STATUSES, { label: "status" }) : existing.status;
  const leadMemberId = (input?.lead_member_id !== undefined || input?.leadMemberId !== undefined)
    ? ( (input.lead_member_id ?? input.leadMemberId) === null || (input.lead_member_id ?? input.leadMemberId) === "" ? null : V.int(input.lead_member_id ?? input.leadMemberId, { min: 1, label: "responsable" }) )
    : existing.lead_member_id;
  if (leadMemberId !== null) requireExists("members", leadMemberId, "Membre");
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update teams set code = ?, name = ?, site_location_id = ?, lead_member_id = ?, status = ?, updated_at = ? where id = ?").run(code, name, siteLocationId, leadMemberId, status, now, id);
      const row = getTeam(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "teams", action: "update", entityType: "team", entityId: id, entityRef: row.code, before, after: { code: row.code, name: row.name, site_location_id: row.site_location_id, lead_member_id: row.lead_member_id, status: row.status } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function deleteTeam(id, actorId) {
  const existing = getTeam(id);
  const memberCount = getDb().prepare("select count(*) as n from members where team_id = ?").get(id).n;
  if (memberCount > 0) throw Errors.conflict("Équipe avec membres : suppression impossible (désactivez plutôt).");
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from teams where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "teams", action: "delete", entityType: "team", entityId: id, entityRef: existing.code, before: { code: existing.code, name: existing.name } });
  });
  return { ok: true };
}

// ---------- Membres ----------

export function listMembers({ teamId, q = "", status, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (teamId) { where.push("team_id = ?"); params.push(V.int(teamId, { min: 1, label: "team_id" })); }
  if (q) { const l = `%${String(q).toLowerCase()}%`; where.push("(lower(first_name) like ? or lower(last_name) like ? or lower(email) like ?)"); params.push(l, l, l); }
  if (status) { where.push("status = ?"); params.push(V.enum(status, MEMBER_STATUSES, { label: "status" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select * from members ${w} order by last_name asc, first_name asc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from members ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getMember(id) {
  const row = getDb().prepare("select * from members where id = ?").get(id);
  if (!row) throw Errors.notFound("Membre introuvable.");
  return row;
}

export function createMember(input, actorId) {
  const firstName = V.string(input?.first_name ?? input?.firstName, { min: 1, max: 80, label: "prénom" });
  const lastName = V.string(input?.last_name ?? input?.lastName, { min: 1, max: 80, label: "nom" });
  const fn = input?.function ?? input?.fonction;
  const fonction = fn !== undefined ? V.string(fn, { max: 80, label: "fonction" }) : "";
  const email = input?.email ? V.email(input.email) : null;
  const phone = input?.phone !== undefined ? V.string(input.phone, { max: 40, label: "téléphone" }) : "";
  const teamId = input?.team_id ?? input?.teamId;
  const team = teamId !== undefined && teamId !== null && teamId !== "" ? V.int(teamId, { min: 1, label: "équipe" }) : null;
  if (team !== null) requireExists("teams", team, "Équipe");
  const code = nextReference("MEMBER");
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare("insert into members (code, first_name, last_name, function, email, phone, team_id, status, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, 'ACTIF', ?, ?)").run(
        code,
        firstName, lastName, fonction, email, phone, team, now, now,
      );
      const row = getDb().prepare("select * from members where first_name = ? and last_name = ? and created_at = ?").get(firstName, lastName, now);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "members", action: "create", entityType: "member", entityId: row.id, entityRef: row.code, after: { firstName, lastName, teamId: team } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function updateMember(id, input, actorId) {
  const existing = getMember(id);
  const before = { first_name: existing.first_name, last_name: existing.last_name, function: existing.function, email: existing.email, phone: existing.phone, team_id: existing.team_id, status: existing.status };
  const firstName = input?.first_name !== undefined || input?.firstName !== undefined ? V.string(input.first_name ?? input.firstName, { min: 1, max: 80, label: "prénom" }) : existing.first_name;
  const lastName = input?.last_name !== undefined || input?.lastName !== undefined ? V.string(input.last_name ?? input.lastName, { min: 1, max: 80, label: "nom" }) : existing.last_name;
  const fonction = input?.function !== undefined || input?.fonction !== undefined ? V.string(input.function ?? input.fonction, { max: 80, label: "fonction" }) : existing.function;
  const email = input?.email !== undefined ? (input.email === null || input.email === "" ? null : V.email(input.email)) : existing.email;
  const phone = input?.phone !== undefined ? V.string(input.phone, { max: 40, label: "téléphone" }) : existing.phone;
  const teamId = (input?.team_id !== undefined || input?.teamId !== undefined)
    ? ( (input.team_id ?? input.teamId) === null || (input.team_id ?? input.teamId) === "" ? null : V.int(input.team_id ?? input.teamId, { min: 1, label: "équipe" }) )
    : existing.team_id;
  if (teamId !== null) requireExists("teams", teamId, "Équipe");
  const status = input?.status !== undefined ? V.enum(input.status, MEMBER_STATUSES, { label: "status" }) : existing.status;
  const now = nowIso();
  let updated;
  try {
    updated = transaction(() => {
      getDb().prepare("update members set first_name = ?, last_name = ?, function = ?, email = ?, phone = ?, team_id = ?, status = ?, updated_at = ? where id = ?").run(firstName, lastName, fonction, email, phone, teamId, status, now, id);
      const row = getMember(id);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "members", action: "update", entityType: "member", entityId: id, entityRef: row.code, before, after: { first_name: row.first_name, last_name: row.last_name, function: row.function, email: row.email, phone: row.phone, team_id: row.team_id, status: row.status } });
      return row;
    });
  } catch (e) { mapDbError(e); throw e; }
  return updated;
}

export function deleteMember(id, actorId) {
  const existing = getMember(id);
  // references: team lead
  const asLead = getDb().prepare("select count(*) as n from teams where lead_member_id = ?").get(id).n;
  if (asLead > 0) throw Errors.conflict("Membre responsable d'une équipe : suppression impossible.");
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from members where id = ?").run(id);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "members", action: "delete", entityType: "member", entityId: id, entityRef: existing.code, before: { first_name: existing.first_name, last_name: existing.last_name } });
  });
  return { ok: true };
}

export function teamMembers(teamId) {
  getTeam(teamId);
  return getDb().prepare("select * from members where team_id = ? order by last_name, first_name").all(teamId);
}