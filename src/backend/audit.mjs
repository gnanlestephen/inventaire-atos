/**
 * B3.1 - Audit append-only.
 */
import { getDb } from "./db.mjs";
import { Errors } from "./errors.mjs";

export function writeAudit({
  occurredAt,
  actorId = null,
  module,
  action,
  entityType,
  entityId = null,
  entityRef = "",
  before = null,
  after = null,
  ip = "",
  requestId = "",
}) {
  if (!module || !action || !entityType) throw Errors.validation("Audit incomplet.");
  const at = occurredAt ?? new Date().toISOString();
  getDb()
    .prepare(
      `insert into audit_log (occurred_at, actor_id, module, action, entity_type, entity_id, entity_ref, before_json, after_json, ip, request_id)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      at,
      actorId,
      module,
      action,
      entityType,
      entityId,
      entityRef,
      before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after),
      ip,
      requestId,
    );
  return true;
}

export function listAudit({ limit = 50, offset = 0 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = Math.max(0, offset);
  return getDb()
    .prepare("select * from audit_log order by occurred_at desc, id desc limit ? offset ?")
    .all(lim, off);
}

export function auditCount() {
  return getDb().prepare("select count(*) as n from audit_log").get().n;
}
