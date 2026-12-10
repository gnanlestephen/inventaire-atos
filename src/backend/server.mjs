/**
 * B3.2 — Serveur HTTP v1 (Node natif, zéro dépendance).
 * Utilise le schéma cible via src/backend/db.mjs et les fondations B3.1.
 */
import { createServer } from "node:http";
import path from "node:path";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import os from "node:os";

import { initDb, getDb, applyTargetSchema, closeDb, dbGet } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors, isAppError } from "./errors.mjs";
import { seedRolesAndPermissions, getRoleId, getRoleCode, hasPermission, listRoles, listPermissions } from "./roles.mjs";
import { createSession, sessionUser, deleteSession, createUser, countUsers, findUserByUsername, publicUser, updateUserRoleStatus, hashPassword, verifyPassword } from "./sessions.mjs";
import { writeAudit, listAudit } from "./audit.mjs";
import * as parc from "./parc.mjs";
import * as kits from "./kits.mjs";
import * as teams from "./teams.mjs";
import * as assignments from "./assignments.mjs";
import * as manifests from "./manifests.mjs";
import * as returns from "./returns.mjs";
import * as resolutions from "./resolutions.mjs";
import * as disputes from "./disputes.mjs";
import * as maintenance from "./maintenance.mjs";
import * as inventories from "./inventories.mjs";
import * as consumables from "./consumables.mjs";
import * as reports from "./reports.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const projectRoot = path.resolve(__dirname, "..", "..");

const PORT_DEFAULT = 3210;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const STATIC_ROOT = path.join(projectRoot, "public");

/** Sert le frontend B4 depuis public/ (aucune traversée de répertoire). */
async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Méthode non autorisée.");
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, "Chemin invalide."); }
  if (rel === "/" || rel === "") rel = "/index.html";
  if (rel === "/login") rel = "/login.html";
  const file = path.normalize(path.join(STATIC_ROOT, rel));
  if (!file.startsWith(STATIC_ROOT + path.sep)) throw new HttpError(404, "Introuvable.");
  let info;
  try { info = await stat(file); } catch { throw new HttpError(404, "Introuvable."); }
  if (!info.isFile()) throw new HttpError(404, "Introuvable.");
  const ext = path.extname(file).toLowerCase();
  const isHtml = ext === ".html";
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": isHtml ? "no-store" : "no-cache",
  });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(file).pipe(res);
}

function csv(res, filename, body) {
  res.writeHead(200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, "Requête trop volumineuse.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new HttpError(400, "JSON invalide."); }
}

const trim = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const asInt = (v, fallback = 0) => { const n = Number.parseInt(String(v ?? ""), 10); return Number.isFinite(n) ? n : fallback; };

function parseCookies(h) {
  const out = {};
  for (const part of String(h || "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k) out[k] = decodeURIComponent(rest.join("="));
  }
  return out;
}

function isHttps(req) {
  if (process.env.COOKIE_SECURE === "1") return true;
  return String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
}
function sessionCookie(token, req) { return `inv_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${isHttps(req) ? "; Secure" : ""}`; }
function clearSessionCookie(req) { return `inv_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${isHttps(req) ? "; Secure" : ""}`; }

function assertSameOrigin(req) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  let host = null;
  let fullOrigin = null;
  if (origin) { try { const u = new URL(origin); host = u.host; fullOrigin = u.origin; } catch { host = null; } }
  else if (referer) { try { const u = new URL(referer); host = u.host; fullOrigin = u.origin; } catch { host = null; } }
  if (!host) throw new HttpError(403, "Origine non autorisée.");
  if (host === req.headers.host) return;
  // Déploiement : un front séparé (Vercel) appelle l'API par un proxy. Liste blanche explicite.
  const trusted = String(process.env.TRUSTED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  if (fullOrigin && trusted.includes(fullOrigin)) return;
  throw new HttpError(403, "Origine non autorisée.");
}

// Colonnes ajoutées après coup : migration additive, sans perte de données.
function ensureEquipmentColumns() {
  const db = getDb();
  const columns = new Set(db.prepare("pragma table_info(equipments)").all().map((c) => c.name));
  const wanted = [
    ["cpu", "TEXT NOT NULL DEFAULT ''"],
    ["ram", "TEXT NOT NULL DEFAULT ''"],
    ["storage", "TEXT NOT NULL DEFAULT ''"],
    ["usb_ports", "INTEGER NOT NULL DEFAULT 0"],
  ];
  for (const [name, ddl] of wanted) {
    if (!columns.has(name)) db.exec(`alter table equipments add column ${name} ${ddl}`);
  }
}

function ensureSchema() {
  const db = getDb();
  const exists = db.prepare("select name from sqlite_master where type='table' and name='categories'").get();
  if (!exists) applyTargetSchema();
  ensureEquipmentColumns();
  const rc = db.prepare("select count(*) as n from roles").get().n;
  if (rc === 0) seedRolesAndPermissions();
}

function actorIdOf(user) { return user ? user.id : null; }

function roleCodeOf(user) {
  if (!user) return null;
  if (user.role_code) return user.role_code;
  return getRoleCode(user.role_id);
}

function requireAuth(user) {
  if (!user) throw Errors.unauthenticated();
}

function requirePerm(user, module, action) {
  requireAuth(user);
  if (!hasPermission(user.id, module, action)) throw Errors.forbidden(`Permission refusée: ${module}:${action}.`);
}

function sendError(res, err) {
  if (isAppError(err)) {
    return json(res, err.status, { error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err instanceof HttpError) {
    return json(res, err.status, { error: { code: "HTTP_ERROR", message: err.message } });
  }
  console.error("[api/v1]", err);
  return json(res, 500, { error: { code: "INTERNAL", message: "Erreur serveur." } });
}

async function handleApi(req, res, url, currentUser) {
  const segments = url.pathname.split("/").filter(Boolean); // api, v1, ...
  const method = req.method ?? "GET";

  if (segments[1] !== "v1") throw new HttpError(404, "Ressource inconnue.");
  const r = segments.slice(2); // resource parts after v1

  // health
  if (r[0] === "health" && method === "GET") return json(res, 200, { ok: true, at: new Date().toISOString() });

  // auth
  if (r[0] === "auth") {
    if (r[1] === "state" && method === "GET") {
      return json(res, 200, { needsSetup: countUsers() === 0, user: publicUser(currentUser) });
    }
    if (r[1] === "setup" && method === "POST") {
      if (countUsers() > 0) throw Errors.conflict("Un compte existe déjà : connectez-vous.");
      const body = await readJson(req);
      const username = trim(body.username, 40);
      const password = String(body.password ?? "");
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) throw Errors.validation("Identifiant invalide.");
      if (password.length < 8) throw Errors.validation("Mot de passe : 8 caractères minimum.");
      const adminRoleId = getRoleId("ADMINISTRATEUR");
      const user = createUser({ username, password, displayName: trim(body.displayName, 80) || username, roleId: adminRoleId });
      const token = createSession(user.id);
      res.setHeader("set-cookie", sessionCookie(token, req));
      return json(res, 201, { user: publicUser(user) });
    }
    if (r[1] === "login" && method === "POST") {
      const body = await readJson(req);
      const user = findUserByUsername(body.username);
      const password = String(body.password ?? "");
      if (!user || !verifyPassword(password, user.password_hash) || user.status !== "ACTIF") {
        throw Errors.unauthenticated("Identifiant ou mot de passe incorrect.");
      }
      const token = createSession(user.id);
      res.setHeader("set-cookie", sessionCookie(token, req));
      return json(res, 200, { user: publicUser(user) });
    }
    if (r[1] === "logout" && method === "POST") {
      const token = parseCookies(req.headers.cookie).inv_session;
      deleteSession(token);
      res.setHeader("set-cookie", clearSessionCookie(req));
      return json(res, 200, { ok: true });
    }
    if (r[1] === "me" && method === "GET") {
      requireAuth(currentUser);
      const rc = roleCodeOf(currentUser);
      const perms = rc ? listPermissions(getRoleId(rc)) : [];
      return json(res, 200, { user: publicUser(currentUser), role: rc, permissions: perms });
    }
    throw new HttpError(404, "Ressource inconnue.");
  }

  // users
  if (r[0] === "users") {
    if (method === "GET") {
      requirePerm(currentUser, "users", "read");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const role = url.searchParams.get("role");
      const status = url.searchParams.get("status");
      let sql = "select u.id, u.username, u.display_name, u.role_id, u.status, u.created_at, r.code as role_code from users u left join roles r on r.id = u.role_id where 1=1";
      const params = [];
      if (q) { sql += " and (lower(u.username) like ? or lower(u.display_name) like ?)"; params.push(`%${q}%`, `%${q}%`); }
      if (role) { sql += " and r.code = ?"; params.push(role); }
      if (status) { sql += " and u.status = ?"; params.push(status); }
      sql += " order by u.id asc";
      const users = getDb().prepare(sql).all(...params);
      return json(res, 200, { users });
    }
    if (method === "POST") {
      requirePerm(currentUser, "users", "write");
      const body = await readJson(req);
      const username = trim(body.username, 40);
      const password = String(body.password ?? "");
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) throw Errors.validation("Identifiant invalide.");
      if (password.length < 8) throw Errors.validation("Mot de passe : 8 caractères minimum.");
      const roleCode = body.role_code ?? body.role ?? "LECTEUR";
      if (!["ADMINISTRATEUR","GESTIONNAIRE","MAGASINIER","TECHNICIEN","LECTEUR"].includes(roleCode)) throw Errors.validation("Rôle invalide.");
      const roleId = getRoleId(roleCode);
      const existing = findUserByUsername(username);
      if (existing) throw Errors.conflict("Identifiant déjà utilisé.");
      const user = createUser({ username, password, displayName: trim(body.displayName ?? body.display_name, 80) || username, roleId });
      writeAudit({ occurredAt: new Date().toISOString(), actorId: actorIdOf(currentUser), module: "users", action: "create", entityType: "user", entityId: user.id, entityRef: username, after: { username, roleCode } });
      return json(res, 201, { user: publicUser(user) });
    }
    if (r[1] && method === "PATCH") {
      requirePerm(currentUser, "users", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const roleId = body.role_code || body.role ? getRoleId(body.role_code ?? body.role) : undefined;
      const status = body.status;
      const updated = updateUserRoleStatus(id, { roleId, status }, actorIdOf(currentUser));
      return json(res, 200, { user: publicUser(updated) });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // roles
  if (r[0] === "roles") {
    if (method === "GET") {
      requirePerm(currentUser, "users", "read");
      const roles = listRoles();
      return json(res, 200, { roles: roles.map((rl) => ({ ...rl, permissions: listPermissions(rl.id) })) });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // categories
  if (r[0] === "categories") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "categories", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const active = url.searchParams.get("active");
      const data = parc.listCategories({ q, active: active === null ? undefined : active, page, limit });
      return json(res, 200, data);
    }
    if (method === "GET" && r[1] && r[2] === "usage") {
      requirePerm(currentUser, "categories", "read");
      const id = asInt(r[1]);
      return json(res, 200, parc.categoryUsage(id));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "categories", "read");
      const id = asInt(r[1]);
      return json(res, 200, { category: parc.getCategory(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "categories", "write");
      const body = await readJson(req);
      const row = parc.createCategory(body, actorIdOf(currentUser));
      return json(res, 201, { category: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "categories", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = parc.updateCategory(id, body, actorIdOf(currentUser));
      return json(res, 200, { category: row });
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "categories", "write");
      const id = asInt(r[1]);
      const out = parc.deleteCategory(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // locations
  if (r[0] === "locations") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "locations", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const kind = url.searchParams.get("kind");
      const active = url.searchParams.get("active");
      const data = parc.listLocations({ q, kind, active: active === null ? undefined : active, page, limit });
      return json(res, 200, data);
    }
    if (method === "GET" && r[1] && r[2] === "usage") {
      requirePerm(currentUser, "locations", "read");
      const id = asInt(r[1]);
      return json(res, 200, parc.locationUsage(id));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "locations", "read");
      const id = asInt(r[1]);
      return json(res, 200, { location: parc.getLocation(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "locations", "write");
      const body = await readJson(req);
      const row = parc.createLocation(body, actorIdOf(currentUser));
      return json(res, 201, { location: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "locations", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = parc.updateLocation(id, body, actorIdOf(currentUser));
      return json(res, 200, { location: row });
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "locations", "write");
      const id = asInt(r[1]);
      const out = parc.deleteLocation(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // equipments
  if (r[0] === "equipments") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "equipments", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const filters = {
        q: url.searchParams.get("q") ?? "",
        statut_gestion: url.searchParams.get("statut_gestion") ?? undefined,
        presence: url.searchParams.get("presence") ?? undefined,
        etat_physique: url.searchParams.get("etat_physique") ?? undefined,
        defectueux: url.searchParams.get("defectueux") ?? undefined,
        category_id: url.searchParams.get("category_id") ?? undefined,
        location_id: url.searchParams.get("location_id") ?? undefined,
        kit_id: url.searchParams.get("kit_id") ?? undefined,
        page, limit,
      };
      const data = parc.listEquipments(filters);
      return json(res, 200, data);
    }
    if (method === "GET" && r[1] && r[2] === "history") {
      requirePerm(currentUser, "equipments", "read");
      const id = asInt(r[1]);
      return json(res, 200, parc.equipmentHistory(id));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "equipments", "read");
      const id = asInt(r[1]);
      return json(res, 200, { equipment: parc.getEquipment(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "equipments", "write");
      const body = await readJson(req);
      const row = parc.createEquipment(body, actorIdOf(currentUser));
      return json(res, 201, { equipment: row });
    }
    if (method === "POST" && r[1] && r[2] === "retire") {
      requirePerm(currentUser, "equipments", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = parc.retireEquipment(id, body, actorIdOf(currentUser));
      return json(res, 200, { equipment: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "equipments", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = parc.updateEquipment(id, body, actorIdOf(currentUser));
      return json(res, 200, { equipment: row });
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "equipments", "write");
      const id = asInt(r[1]);
      const out = parc.deleteEquipment(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // kit models
  if (r[0] === "kit-models") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "kit_models", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const status = url.searchParams.get("status");
      return json(res, 200, kits.listKitModels({ q, status: status ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1] && !r[2]) {
      requirePerm(currentUser, "kit_models", "read");
      const id = asInt(r[1]);
      return json(res, 200, { model: kits.getKitModel(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "kit_models", "write");
      const body = await readJson(req);
      const row = kits.createKitModel(body, actorIdOf(currentUser));
      return json(res, 201, { model: row });
    }
    if (method === "PATCH" && r[1] && !r[2]) {
      requirePerm(currentUser, "kit_models", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = kits.updateKitModel(id, body, actorIdOf(currentUser));
      return json(res, 200, { model: row });
    }
    if (method === "POST" && r[1] && r[2] === "versions") {
      requirePerm(currentUser, "kit_models", "write");
      const id = asInt(r[1]);
      const row = kits.createKitModelVersion(id, actorIdOf(currentUser));
      return json(res, 201, { model: row });
    }
    if (method === "POST" && r[1] && r[2] === "lines") {
      requirePerm(currentUser, "kit_models", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const line = kits.addKitModelLine(id, body, actorIdOf(currentUser));
      return json(res, 201, { line });
    }
    if (method === "PATCH" && r[1] && r[2] === "lines" && r[3]) {
      requirePerm(currentUser, "kit_models", "write");
      const id = asInt(r[1]);
      const lineId = asInt(r[3]);
      const body = await readJson(req);
      const line = kits.updateKitModelLine(id, lineId, body, actorIdOf(currentUser));
      return json(res, 200, { line });
    }
    if (method === "DELETE" && r[1] && r[2] === "lines" && r[3]) {
      requirePerm(currentUser, "kit_models", "write");
      const id = asInt(r[1]);
      const lineId = asInt(r[3]);
      const out = kits.deleteKitModelLine(id, lineId, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // kits
  if (r[0] === "kits") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "kits", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const status = url.searchParams.get("status");
      const modelId = url.searchParams.get("modelId") ?? url.searchParams.get("kit_model_id");
      const locationId = url.searchParams.get("locationId") ?? url.searchParams.get("location_id");
      return json(res, 200, kits.listKits({ q, status: status ?? undefined, modelId: modelId ?? undefined, locationId: locationId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1] && r[2] === "composition") {
      requirePerm(currentUser, "kits", "read");
      const id = asInt(r[1]);
      return json(res, 200, kits.kitComposition(id));
    }
    if (method === "GET" && r[1] && r[2] === "completeness") {
      requirePerm(currentUser, "kits", "read");
      const id = asInt(r[1]);
      return json(res, 200, kits.kitCompleteness(id));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "kits", "read");
      const id = asInt(r[1]);
      return json(res, 200, { kit: kits.getKit(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "kits", "write");
      const body = await readJson(req);
      const row = kits.createKit(body, actorIdOf(currentUser));
      return json(res, 201, { kit: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "kits", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = kits.updateKit(id, body, actorIdOf(currentUser));
      return json(res, 200, { kit: row });
    }
    if (method === "POST" && r[1] && r[2] === "components") {
      requirePerm(currentUser, "kits", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const equipmentId = body.equipment_id ?? body.equipmentId;
      const out = kits.attachEquipment(id, asInt(equipmentId), actorIdOf(currentUser));
      return json(res, 200, out);
    }
    if (method === "DELETE" && r[1] && r[2] === "components" && r[3]) {
      requirePerm(currentUser, "kits", "write");
      const id = asInt(r[1]);
      const equipmentId = asInt(r[3]);
      const out = kits.detachEquipment(id, equipmentId, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "kits", "write");
      const id = asInt(r[1]);
      const out = kits.deleteKit(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // teams
  if (r[0] === "teams") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "teams", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const status = url.searchParams.get("status");
      return json(res, 200, teams.listTeams({ q, status: status ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1] && r[2] === "members") {
      requirePerm(currentUser, "teams", "read");
      const id = asInt(r[1]);
      return json(res, 200, { members: teams.teamMembers(id) });
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "teams", "read");
      const id = asInt(r[1]);
      return json(res, 200, { team: teams.getTeam(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "teams", "write");
      const body = await readJson(req);
      const row = teams.createTeam(body, actorIdOf(currentUser));
      return json(res, 201, { team: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "teams", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = teams.updateTeam(id, body, actorIdOf(currentUser));
      return json(res, 200, { team: row });
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "teams", "write");
      const id = asInt(r[1]);
      const out = teams.deleteTeam(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // members
  if (r[0] === "members") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "teams", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const teamId = url.searchParams.get("teamId") ?? url.searchParams.get("team_id");
      const q = url.searchParams.get("q") ?? "";
      const status = url.searchParams.get("status");
      return json(res, 200, teams.listMembers({ teamId: teamId ?? undefined, q, status: status ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "teams", "read");
      const id = asInt(r[1]);
      return json(res, 200, { member: teams.getMember(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "teams", "write");
      const body = await readJson(req);
      const row = teams.createMember(body, actorIdOf(currentUser));
      return json(res, 201, { member: row });
    }
    if (method === "PATCH" && r[1]) {
      requirePerm(currentUser, "teams", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = teams.updateMember(id, body, actorIdOf(currentUser));
      return json(res, 200, { member: row });
    }
    if (method === "DELETE" && r[1]) {
      requirePerm(currentUser, "teams", "write");
      const id = asInt(r[1]);
      const out = teams.deleteMember(id, actorIdOf(currentUser));
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // assignments
  if (r[0] === "assignments") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "assignments", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const objectType = url.searchParams.get("objectType") ?? url.searchParams.get("object_type");
      const beneficiaryType = url.searchParams.get("beneficiaryType") ?? url.searchParams.get("beneficiary_type");
      return json(res, 200, assignments.listAssignments({ status: status ?? undefined, objectType: objectType ?? undefined, beneficiaryType: beneficiaryType ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "assignments", "read");
      const id = asInt(r[1]);
      return json(res, 200, { assignment: assignments.getAssignment(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "assignments", "write");
      const body = await readJson(req);
      const row = assignments.createAssignment(body, actorIdOf(currentUser));
      return json(res, 201, { assignment: row });
    }
    if (method === "POST" && r[1] && r[2] === "close") {
      requirePerm(currentUser, "assignments", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = assignments.closeAssignment(id, body, actorIdOf(currentUser));
      return json(res, 200, { assignment: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // manifests
  if (r[0] === "manifests") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "manifests", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const q = url.searchParams.get("q") ?? "";
      const status = url.searchParams.get("status");
      return json(res, 200, manifests.listManifests({ q, status: status ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "manifests", "read");
      const id = asInt(r[1]);
      return json(res, 200, { manifest: manifests.getManifest(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "manifests", "write");
      const body = await readJson(req);
      const row = manifests.createManifest(body, actorIdOf(currentUser));
      return json(res, 201, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "lines") {
      requirePerm(currentUser, "manifests", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = manifests.addManifestLine(id, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "DELETE" && r[1] && r[2] === "lines" && r[3]) {
      requirePerm(currentUser, "manifests", "write");
      const id = asInt(r[1]);
      const lineId = asInt(r[3]);
      const row = manifests.removeManifestLine(id, lineId, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "exclusions" && r[3] && r[4] === "validate") {
      requirePerm(currentUser, "manifests", "write");
      const id = asInt(r[1]);
      const excId = asInt(r[3]);
      const body = await readJson(req);
      const row = manifests.validateExclusion(id, excId, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "exclusions") {
      requirePerm(currentUser, "manifests", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = manifests.addExclusion(id, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "seal") {
      requirePerm(currentUser, "manifests", "seal");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = manifests.sealManifest(id, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "departure") {
      requirePerm(currentUser, "departures", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = manifests.declareDeparture(id, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    if (method === "POST" && r[1] && r[2] === "reception") {
      requirePerm(currentUser, "receptions", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = manifests.recordReception(id, body, actorIdOf(currentUser));
      return json(res, 200, { manifest: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // departures
  if (r[0] === "departures") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "departures", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      return json(res, 200, manifests.listDepartures({ page, limit }));
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // receptions
  if (r[0] === "receptions") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "receptions", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      return json(res, 200, manifests.listReceptions({ page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "receptions", "read");
      const id = asInt(r[1]);
      return json(res, 200, { reception: manifests.getReception(id) });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // reception lines (constats, dont A_CONFIRMER)
  if (r[0] === "reception-lines") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "receptions", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const manifestId = url.searchParams.get("manifestId") ?? url.searchParams.get("manifest_id");
      const equipmentId = url.searchParams.get("equipmentId") ?? url.searchParams.get("equipment_id");
      const constat = url.searchParams.get("constat");
      const pending = url.searchParams.get("pending");
      return json(res, 200, manifests.listReceptionLines({ manifestId: manifestId ?? undefined, equipmentId: equipmentId ?? undefined, constat: constat ?? undefined, pending: pending ?? undefined, page, limit }));
    }
    if (method === "POST" && r[1] && r[2] === "confirm") {
      requirePerm(currentUser, "receptions", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      return json(res, 200, manifests.confirmReceptionLine(id, body, actorIdOf(currentUser)));
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // returns
  if (r[0] === "returns") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "returns", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const assignmentId = url.searchParams.get("assignmentId") ?? url.searchParams.get("assignment_id");
      return json(res, 200, returns.listReturns({ status: status ?? undefined, assignmentId: assignmentId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1] && r[2] === "progress") {
      requirePerm(currentUser, "returns", "read");
      const id = asInt(r[1]);
      return json(res, 200, { progress: returns.returnProgress(id) });
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "returns", "read");
      const id = asInt(r[1]);
      return json(res, 200, { return: returns.getReturn(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "returns", "open");
      const body = await readJson(req);
      const row = returns.createReturn(body, actorIdOf(currentUser));
      return json(res, 201, { return: row });
    }
    if (method === "POST" && r[1] && r[2] === "lines") {
      requirePerm(currentUser, "returns", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = returns.addReturnLine(id, body, actorIdOf(currentUser));
      return json(res, 200, { return: row });
    }
    if (method === "POST" && r[1] && r[2] === "close") {
      requirePerm(currentUser, "returns", "close");
      const id = asInt(r[1]);
      const row = returns.closeReturn(id, actorIdOf(currentUser));
      return json(res, 200, { return: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // resolutions
  if (r[0] === "resolutions") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "resolutions", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const equipmentId = url.searchParams.get("equipmentId") ?? url.searchParams.get("equipment_id");
      return json(res, 200, resolutions.listResolutions({ status: status ?? undefined, equipmentId: equipmentId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "resolutions", "read");
      const id = asInt(r[1]);
      return json(res, 200, { resolution: resolutions.getResolution(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "resolutions", "resolve");
      const body = await readJson(req);
      const row = resolutions.createResolution(body, actorIdOf(currentUser));
      return json(res, 201, { resolution: row });
    }
    if (method === "POST" && r[1] && r[2] === "resolve") {
      requirePerm(currentUser, "resolutions", "resolve");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = resolutions.resolveResolution(id, body, actorIdOf(currentUser));
      return json(res, 200, { resolution: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // disputes
  if (r[0] === "disputes") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "disputes", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const equipmentId = url.searchParams.get("equipmentId") ?? url.searchParams.get("equipment_id");
      return json(res, 200, disputes.listDisputes({ status: status ?? undefined, equipmentId: equipmentId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "disputes", "read");
      const id = asInt(r[1]);
      return json(res, 200, { dispute: disputes.getDispute(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "disputes", "open");
      const body = await readJson(req);
      const row = disputes.createDispute(body, actorIdOf(currentUser));
      return json(res, 201, { dispute: row });
    }
    if (method === "POST" && r[1] && r[2] === "events") {
      requirePerm(currentUser, "disputes", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = disputes.addDisputeEvent(id, body, actorIdOf(currentUser));
      return json(res, 200, { dispute: row });
    }
    if (method === "POST" && r[1] && r[2] === "close") {
      requirePerm(currentUser, "disputes", "close");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = disputes.closeDispute(id, body, actorIdOf(currentUser));
      return json(res, 200, { dispute: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // maintenance
  if (r[0] === "maintenance") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "maintenance", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const equipmentId = url.searchParams.get("equipmentId") ?? url.searchParams.get("equipment_id");
      return json(res, 200, maintenance.listMaintenanceOrders({ status: status ?? undefined, equipmentId: equipmentId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "maintenance", "read");
      const id = asInt(r[1]);
      return json(res, 200, { maintenance: maintenance.getMaintenanceOrder(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "maintenance", "open");
      const body = await readJson(req);
      const row = maintenance.createMaintenanceOrder(body, actorIdOf(currentUser));
      return json(res, 201, { maintenance: row });
    }
    if (method === "POST" && r[1] && r[2] === "start") {
      requirePerm(currentUser, "maintenance", "write");
      const id = asInt(r[1]);
      const row = maintenance.startMaintenance(id, actorIdOf(currentUser));
      return json(res, 200, { maintenance: row });
    }
    if (method === "POST" && r[1] && r[2] === "return") {
      requirePerm(currentUser, "maintenance", "write");
      const id = asInt(r[1]);
      const row = maintenance.returnMaintenance(id, actorIdOf(currentUser));
      return json(res, 200, { maintenance: row });
    }
    if (method === "POST" && r[1] && r[2] === "verify") {
      requirePerm(currentUser, "maintenance", "verify");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = maintenance.verifyMaintenance(id, body, actorIdOf(currentUser));
      return json(res, 200, { maintenance: row });
    }
    if (method === "POST" && r[1] && r[2] === "close") {
      requirePerm(currentUser, "maintenance", "close");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = maintenance.closeMaintenance(id, body, actorIdOf(currentUser));
      return json(res, 200, { maintenance: row });
    }
    if (method === "POST" && r[1] && r[2] === "cancel") {
      requirePerm(currentUser, "maintenance", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = maintenance.cancelMaintenance(id, body, actorIdOf(currentUser));
      return json(res, 200, { maintenance: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // consumables
  if (r[0] === "consumables") {
    if (method === "GET" && r[1] === "categories") {
      requirePerm(currentUser, "consumables", "read");
      return json(res, 200, { categories: consumables.listCategories() });
    }
    if (method === "GET" && r[1] === "summary") {
      requirePerm(currentUser, "consumables", "read");
      return json(res, 200, { summary: consumables.stockSummary() });
    }
    if (method === "GET" && r[1] === "movements") {
      requirePerm(currentUser, "consumables", "read");
      const data = consumables.listMovements({
        consumableId: url.searchParams.get("consumableId") ?? url.searchParams.get("consumable_id") ?? undefined,
        type: url.searchParams.get("type") ?? undefined,
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        locationId: url.searchParams.get("locationId") ?? url.searchParams.get("location_id") ?? undefined,
        page: asInt(url.searchParams.get("page"), 1),
        limit: asInt(url.searchParams.get("limit"), 50),
      });
      return json(res, 200, data);
    }
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "consumables", "read");
      const data = consumables.listConsumables({
        q: url.searchParams.get("q") ?? "",
        category: url.searchParams.get("category") ?? undefined,
        locationId: url.searchParams.get("locationId") ?? url.searchParams.get("location_id") ?? undefined,
        lowStock: url.searchParams.get("low_stock") ?? undefined,
        page: asInt(url.searchParams.get("page"), 1),
        limit: asInt(url.searchParams.get("limit"), 50),
      });
      return json(res, 200, data);
    }
    if (method === "GET" && r[1] && r[2] === "movements") {
      requirePerm(currentUser, "consumables", "read");
      const id = asInt(r[1]);
      const data = consumables.listMovements({
        consumableId: id,
        type: url.searchParams.get("type") ?? undefined,
        from: url.searchParams.get("from") ?? undefined,
        to: url.searchParams.get("to") ?? undefined,
        page: asInt(url.searchParams.get("page"), 1),
        limit: asInt(url.searchParams.get("limit"), 50),
      });
      return json(res, 200, data);
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "consumables", "read");
      const id = asInt(r[1]);
      return json(res, 200, { consumable: consumables.getConsumable(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "consumables", "write");
      const body = await readJson(req);
      const row = consumables.createConsumable(body, actorIdOf(currentUser));
      return json(res, 201, { consumable: row });
    }
    if (method === "PATCH" && r[1] && !r[2]) {
      requirePerm(currentUser, "consumables", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = consumables.updateConsumable(id, body, actorIdOf(currentUser));
      return json(res, 200, { consumable: row });
    }
    if (method === "POST" && r[1] && r[2] === "movements") {
      const id = asInt(r[1]);
      const body = await readJson(req);
      if (body.type === "AJUSTEMENT") requirePerm(currentUser, "consumables", "adjust");
      else requirePerm(currentUser, "consumables", "write");
      const row = consumables.recordMovement(id, body, actorIdOf(currentUser));
      return json(res, 201, { consumable: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // inventories
  if (r[0] === "inventories") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "inventories", "read");
      const page = asInt(url.searchParams.get("page"), 1);
      const limit = asInt(url.searchParams.get("limit"), 50);
      const status = url.searchParams.get("status");
      const locationId = url.searchParams.get("locationId") ?? url.searchParams.get("location_id");
      return json(res, 200, inventories.listInventories({ status: status ?? undefined, locationId: locationId ?? undefined, page, limit }));
    }
    if (method === "GET" && r[1] && r[2] === "anomalies") {
      requirePerm(currentUser, "inventories", "read");
      const id = asInt(r[1]);
      return json(res, 200, inventories.inventoryAnomalies(id));
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "inventories", "read");
      const id = asInt(r[1]);
      return json(res, 200, { inventory: inventories.getInventory(id) });
    }
    if (method === "POST" && !r[1]) {
      requirePerm(currentUser, "inventories", "write");
      const body = await readJson(req);
      const row = inventories.createInventory(body, actorIdOf(currentUser));
      return json(res, 201, { inventory: row });
    }
    if (method === "POST" && r[1] && r[2] === "lines") {
      requirePerm(currentUser, "inventories", "write");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = inventories.addInventoryLine(id, body, actorIdOf(currentUser));
      return json(res, 200, { inventory: row });
    }
    if (method === "PATCH" && r[1] && r[2] === "lines" && r[3]) {
      requirePerm(currentUser, "inventories", "write");
      const id = asInt(r[1]);
      const lineId = asInt(r[3]);
      const body = await readJson(req);
      const row = inventories.updateInventoryLine(id, lineId, body, actorIdOf(currentUser));
      return json(res, 200, { inventory: row });
    }
    if (method === "POST" && r[1] && r[2] === "close") {
      requirePerm(currentUser, "inventories", "close");
      const id = asInt(r[1]);
      const body = await readJson(req);
      const row = inventories.closeInventory(id, body, actorIdOf(currentUser));
      return json(res, 200, { inventory: row });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // reports
  if (r[0] === "reports") {
    if (method === "GET" && !r[1]) {
      requirePerm(currentUser, "reports", "read");
      return json(res, 200, { reports: reports.listReports((mod) => hasPermission(currentUser.id, mod, "read")) });
    }
    if (method === "GET" && r[1] && r[2] === "export") {
      requirePerm(currentUser, "reports", "export");
      const key = r[1];
      const def = reports.getReportDefinition(key);
      requirePerm(currentUser, def.module, "read");
      const out = reports.buildCsv(key, url.searchParams);
      writeAudit({
        actorId: actorIdOf(currentUser), module: "reports", action: "export",
        entityType: "report", entityRef: key,
        after: { filters: out.filters, rows: out.rows, total: out.total, truncated: out.truncated, filename: out.filename },
      });
      return csv(res, out.filename, out.csv);
    }
    if (method === "GET" && r[1]) {
      requirePerm(currentUser, "reports", "read");
      const key = r[1];
      const def = reports.getReportDefinition(key);
      requirePerm(currentUser, def.module, "read");
      const out = reports.buildReport(key, url.searchParams, {
        page: asInt(url.searchParams.get("page"), 1),
        limit: asInt(url.searchParams.get("limit"), 100),
      });
      return json(res, 200, out);
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  // audit
  if (r[0] === "audit") {
    if (method === "GET") {
      requirePerm(currentUser, "audit", "read");
      const limit = asInt(url.searchParams.get("limit"), 50);
      const offset = asInt(url.searchParams.get("offset"), 0);
      const rows = listAudit({ limit, offset });
      return json(res, 200, { items: rows });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  throw new HttpError(404, "Ressource inconnue.");
}

/** Port : 2e argument, sinon PORT de l'environnement, sinon 3210. */
export async function start(port = Number(process.env.PORT) || PORT_DEFAULT) {
  // Render impose 0.0.0.0 ; en local on reste sur 127.0.0.1.
  const host = process.env.HOST || "127.0.0.1";
  const dbFile = process.env.INVENTORY_B3_DB || path.join(projectRoot, ".data", "inventaire-b3.db");
  try { initDb(dbFile); } catch {}
  ensureSchema();
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Referrer-Policy", "same-origin");
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      try {
        assertSameOrigin(req);
        const currentUser = sessionUser(parseCookies(req.headers.cookie).inv_session);
        if (url.pathname.startsWith("/api/")) {
          await handleApi(req, res, url, currentUser);
        } else if (url.pathname === "/health") {
          return json(res, 200, { ok: true });
        } else {
          await serveStatic(req, res, url);
        }
      } catch (error) {
        sendError(res, error);
      }
    });
    server.listen(port, host, () => resolve(server));
  });
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("src/backend/server.mjs");
if (isMain) {
  start().then((s) => {
    const addr = s.address();
    console.log(`ATOS INVENTORY B3.2 — http://${addr.address}:${addr.port}`);
  });
}