/**
 * Inventaire Atos Africa — authentification locale.
 *
 * Aucune dépendance : scrypt (node:crypto), sessions en base, cookie HttpOnly.
 * Le mot de passe n'est jamais stocké en clair ; le hash contient son sel.
 */

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import { get, nowIso, run } from "./db.mjs";

export const SESSION_COOKIE = "inv_session";
export const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

/** scrypt$<sel hex>$<hash hex> */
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

export function countUsers() {
  return get("select count(*) as n from users").n;
}

export function findUserByUsername(username) {
  return get("select * from users where lower(username) = lower(?)", String(username ?? "").trim());
}

export function createUser({ username, password, displayName = "" }) {
  const name = String(username ?? "").trim();
  const hash = hashPassword(password);
  run(
    "insert into users (username, display_name, password_hash, role, created_at) values (?, ?, ?, 'admin', ?)",
    name,
    String(displayName ?? "").trim().slice(0, 80) || name,
    hash,
    nowIso(),
  );
  return findUserByUsername(name);
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name || user.username,
    role: user.role,
  };
}

export function createSession(userId) {
  const id = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  run(
    "insert into sessions (id, user_id, created_at, expires_at) values (?, ?, ?, ?)",
    id,
    userId,
    nowIso(),
    expires,
  );
  return id;
}

export function sessionUser(token) {
  if (!token) return null;
  return (
    get(
      `select u.*, s.expires_at
       from sessions s join users u on u.id = s.user_id
       where s.id = ? and s.expires_at > ?`,
      String(token),
      nowIso(),
    ) ?? null
  );
}

export function deleteSession(token) {
  if (!token) return;
  run("delete from sessions where id = ?", String(token));
}

/** Supprime les sessions expirées (appelé au démarrage). */
export function pruneSessions() {
  run("delete from sessions where expires_at <= ?", nowIso());
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    const value = part.slice(index + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value; // cookie malformé : on garde la valeur brute, sans 500.
    }
  }
  return out;
}

function cookieSecureFlag() {
  // En local (HTTP loopback) l'attribut Secure empêcherait le cookie d'être posé.
  // On l'active quand l'application est explicitement servie en HTTPS.
  return process.env.APP_HTTPS === "1" || process.env.NODE_ENV === "production" ? "; Secure" : "";
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict${cookieSecureFlag()}; Max-Age=${Math.floor(SESSION_MS / 1000)}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict${cookieSecureFlag()}; Max-Age=0`;
}
