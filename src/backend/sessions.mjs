/**
 * B3.1 - Sessions et comptes (schéma cible).
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getDb } from "./db.mjs";
import { Errors } from "./errors.mjs";
import { transaction } from "./tx.mjs";
import { writeAudit } from "./audit.mjs";

const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, "hex");
  const candidate = scryptSync(String(password), salt, expected.length || 64);
  return expected.length > 0 && candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function createSession(userId, { ip = "", userAgent = "" } = {}) {
  const id = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  const now = new Date().toISOString();
  transaction(() => {
    getDb().prepare("insert into sessions (id, user_id, created_at, expires_at, ip, user_agent) values (?, ?, ?, ?, ?, ?)")
      .run(id, userId, now, expires, ip, userAgent);
  });
  return id;
}

export function sessionUser(token) {
  if (!token) return null;
  const now = new Date().toISOString();
  const row = getDb().prepare(
    `select u.*, s.expires_at, s.revoked_at
     from sessions s join users u on u.id = s.user_id
     where s.id = ?`,
  ).get(String(token));
  if (!row) return null;
  if (row.revoked_at) return null;
  if (row.expires_at <= now) return null;
  if (row.status !== "ACTIF") return null;
  return row;
}

export function deleteSession(token) {
  if (!token) return;
  const now = new Date().toISOString();
  getDb().prepare("update sessions set revoked_at = ? where id = ?").run(now, String(token));
}

export function pruneSessions() {
  const now = new Date().toISOString();
  getDb().prepare("delete from sessions where expires_at <= ? and revoked_at is null").run(now);
}

export function createUser({ username, password, displayName = "", roleId }) {
  const name = String(username ?? "").trim();
  if (!name) throw Errors.validation("username requis.");
  if (!roleId) throw Errors.validation("roleId requis.");
  const hash = hashPassword(password);
  const now = new Date().toISOString();
  transaction(() => {
    getDb().prepare(
      "insert into users (username, display_name, password_hash, role_id, status, created_at, updated_at) values (?, ?, ?, ?, 'ACTIF', ?, ?)",
    ).run(name, String(displayName ?? "").trim().slice(0, 80) || name, hash, roleId, now, now);
  });
  const user = getDb().prepare("select * from users where username = ?").get(name);
  writeAudit({ occurredAt: now, actorId: user.id, module: "users", action: "create", entityType: "user", entityId: user.id, entityRef: name, after: { username: name, roleId } });
  return user;
}

export function countUsers() {
  return getDb().prepare("select count(*) as n from users").get().n;
}

export function findUserByUsername(username) {
  return getDb().prepare("select * from users where lower(username) = lower(?)").get(String(username ?? "").trim());
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name || user.username,
    roleId: user.role_id,
  };
}

/**
 * Modification de rôle/statut d'un utilisateur avec protection du dernier admin (service).
 */
export function updateUserRoleStatus(userId, { roleId, status }, actorId) {
  const db = getDb();
  const user = db.prepare("select * from users where id = ?").get(userId);
  if (!user) throw Errors.notFound("Utilisateur introuvable.");
  const newRoleId = roleId ?? user.role_id;
  const newStatus = status ?? user.status;
  // last admin protection
  const oldIsAdmin = isUserAdmin(user);
  const becomingNonAdmin = oldIsAdmin && (newRoleId !== user.role_id || newStatus !== user.status) && (!isAdminRole(newRoleId) || newStatus !== "ACTIF");
  if (becomingNonAdmin) {
    const others = db.prepare(
      `select count(*) as n from users u join roles r on r.id = u.role_id
       where r.code = 'ADMINISTRATEUR' and u.status = 'ACTIF' and u.id <> ?`,
    ).get(userId).n;
    if (others === 0) throw Errors.ruleViolation("LAST_ADMIN", "Dernier administrateur actif : opération interdite.");
  }
  const now = new Date().toISOString();
  transaction(() => {
    db.prepare("update users set role_id = ?, status = ?, updated_at = ? where id = ?").run(newRoleId, newStatus, now, userId);
  });
  writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "users", action: "update", entityType: "user", entityId: userId, entityRef: user.username, before: { roleId: user.role_id, status: user.status }, after: { roleId: newRoleId, status: newStatus } });
  return db.prepare("select * from users where id = ?").get(userId);
}

function isUserAdmin(user) {
  const role = getDb().prepare("select code from roles where id = ?").get(user.role_id);
  return role && role.code === "ADMINISTRATEUR" && user.status === "ACTIF";
}

function isAdminRole(roleId) {
  const role = getDb().prepare("select code from roles where id = ?").get(roleId);
  return role && role.code === "ADMINISTRATEUR";
}
