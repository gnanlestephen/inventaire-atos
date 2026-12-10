/**
 * Inventaire Atos Africa — serveur HTTP (Node natif, zéro dépendance).
 *
 * Sert l'interface statique (`public/`) et une API JSON sur `/api`.
 * Démarrage : `npm run dev` puis http://127.0.0.1:3200
 */

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { all, emptyDatabase, get, isoDaysFromNow, nowIso, run } from "./db.mjs";
import {
  clearSessionCookie,
  countUsers,
  createSession,
  createUser,
  deleteSession,
  findUserByUsername,
  hashPassword,
  parseCookies,
  pruneSessions,
  publicUser,
  SESSION_COOKIE,
  sessionCookie,
  sessionUser,
  verifyPassword,
} from "./auth.mjs";
import { seedDemo } from "../scripts/seed.mjs";
import {
  answer,
  componentKits,
  getItem,
  itemMovements,
  itemRecap,
  kitComponents,
  listItems,
  MOVE,
  STATUS,
  unitLabel,
} from "./bot.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(rootDir, "public");
const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 3200;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Pages et assets accessibles sans session (page de connexion uniquement). */
const PUBLIC_PAGES = new Set(["/login.html", "/login.css", "/login.js", "/logo.svg", "/favicon.svg"]);
const PUBLIC_API = new Set(["/api/health", "/api/auth/state"]);

/* Limitation simple des tentatives de connexion (8 échecs / 5 minutes / IP). */
const loginFailures = new Map();
const LOGIN_WINDOW = 5 * 60 * 1000;
const LOGIN_MAX_KEYS = 1000;
const loginKey = (req) => req.socket.remoteAddress ?? "local";

function assertLoginAllowed(req) {
  const entry = loginFailures.get(loginKey(req));
  const now = Date.now();
  if (entry && entry.until > now && entry.count >= 8) {
    throw new HttpError(429, "Trop de tentatives. Réessayez dans quelques minutes.");
  }
  if (entry && entry.until <= now) loginFailures.delete(loginKey(req));
}

function registerLoginFailure(req) {
  const key = loginKey(req);
  const entry = loginFailures.get(key);
  const now = Date.now();
  if (loginFailures.size >= LOGIN_MAX_KEYS && !loginFailures.has(key)) {
    // Éviction du plus ancien pour borner la mémoire.
    const first = loginFailures.keys().next().value;
    if (first !== undefined) loginFailures.delete(first);
  }
  loginFailures.set(key, entry && entry.until > now ? { ...entry, count: entry.count + 1 } : { count: 1, until: now + LOGIN_WINDOW });
}

const clearLoginFailures = (req) => loginFailures.delete(loginKey(req));

/** Ouvre une session et renvoie l'utilisateur public (cookie posé sur la réponse). */
function beginSession(res, user) {
  res.setHeader("set-cookie", sessionCookie(createSession(user.id)));
  return publicUser(user);
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, "Requête trop volumineuse.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "JSON invalide.");
  }
}

const trim = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const asInt = (value, fallback = 0) => {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? n : fallback;
};

const STATUSES = Object.keys(STATUS);
const CONDITIONS = ["NEUF", "BON", "USE", "HS"];
const KINDS = { KIT: "Kit", COMPOSANT: "Composant" };

function categoryPrefix(categoryId) {
  const category = categoryId ? get("select name from categories where id = ?", Number(categoryId)) : null;
  if (!category) return "OBJ";
  return category.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z]/g, "")
    .slice(0, 3)
    .toUpperCase();
}

function nextReference(categoryId, kind = "COMPOSANT") {
  const prefix = kind === "KIT" ? "KIT" : categoryPrefix(categoryId);
  const rows = all("select reference from items where reference like ?", `${prefix}-%`);
  let max = 0;
  for (const row of rows) {
    const n = Number.parseInt(row.reference.slice(prefix.length + 1), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

function requireItem(id) {
  const item = getItem(id);
  if (!item) throw new HttpError(404, "Objet introuvable.");
  return item;
}

/** Politique provisoire : admin = écriture, operateur = lecture seule. */
function requireAuth(currentUser) {
  if (!currentUser) throw new HttpError(401, "Connexion requise.");
}
function requireAdmin(currentUser) {
  requireAuth(currentUser);
  if (currentUser.role !== "admin") throw new HttpError(403, "Réservé à l’administrateur.");
}

function itemPayload(row) {
  return {
    ...row,
    statusLabel: STATUS[row.status] ?? row.status,
    kindLabel: KINDS[row.kind] ?? row.kind,
    lowStock: row.quantity === 0 ? "OUT" : row.quantity <= row.min_quantity ? "LOW" : null,
    defective: Number(row.defective ?? 0),
    remaining: Math.max(0, Number(row.quantity ?? 0) - Number(row.defective ?? 0)),
  };
}

/** Vérifie qu'un identifiant de référentiel existe avant de l'écrire (FK → 400, pas 500). */
function ensureExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!get(`select id from ${table} where id = ?`, id)) {
    throw new HttpError(400, `${label} inconnu.`);
  }
}

function locationName(id) {
  return id ? (get("select name from locations where id = ?", id)?.name ?? "") : "";
}

function prune(table, keep) {
  const overflow = get(`select count(*) as n from ${table}`).n - keep;
  if (overflow > 0) {
    run(`delete from ${table} where id in (select id from ${table} order by id limit ?)`, overflow);
  }
}

function summary() {
  const totals = get(`
    select count(*) as items,
           coalesce(sum(quantity), 0) as units,
           coalesce(sum(quantity * purchase_price), 0) as value,
           coalesce(sum(case when quantity = 0 then 1 else 0 end), 0) as out_of_stock,
           coalesce(sum(case when quantity > 0 and quantity <= min_quantity then 1 else 0 end), 0) as low_stock,
           coalesce(sum(case when status = 'EN_REPARATION' then 1 else 0 end), 0) as in_repair,
           coalesce(sum(case when kind = 'KIT' then 1 else 0 end), 0) as kits,
           coalesce(sum(case when kind = 'COMPOSANT' then 1 else 0 end), 0) as components,
           coalesce(sum(case when condition = 'HS' then quantity else 0 end), 0) as defective,
           coalesce(sum(case when condition <> 'HS' then quantity else 0 end), 0) as remaining
    from items`);
  const todayIn = get(
    "select coalesce(sum(quantity_delta), 0) as n from movements where quantity_delta > 0 and substr(cast(created_at as text), 1, 10) = ?",
    nowIso().slice(0, 10),
  ).n;
  const lastMovementAt = get("select max(created_at) as at from movements").at;
  const byStatus = all("select status, count(*) as count from items group by status order by count desc");
  const byCategory = all(`
    select coalesce(c.name, 'Sans catégorie') as category, count(i.id) as items, coalesce(sum(i.quantity), 0) as units
    from items i left join categories c on c.id = i.category_id
    group by c.name order by items desc`);
  const recent = all(`
    select m.*, i.reference as item_reference, i.name as item_name
    from movements m join items i on i.id = m.item_id
    order by m.created_at desc, m.id desc limit 8`);
  const alerts = all(`
    select id, reference, name, quantity, min_quantity, unit, location_name, status
    from (select i.*, l.name as location_name from items i left join locations l on l.id = i.location_id)
    where quantity = 0 or quantity <= min_quantity
    order by (quantity = 0) desc, quantity desc limit 8`);

  return {
    totals: { ...totals, today_in: todayIn },
    lastMovementAt,
    byStatus,
    byCategory,
    recent,
    alerts,
    activity: all(`
      select substr(cast(created_at as text), 1, 10) as day, count(*) as count
      from movements where created_at >= ? group by day order by day`, isoDaysFromNow(-13)),
    demo: get("select value from settings where key = 'demo'")?.value === "1",
  };
}

function meta() {
  return {
    categories: all("select * from categories order by name"),
    locations: all("select * from locations order by name"),
    operators: all("select * from operators order by name"),
    statuses: STATUSES.map((key) => ({ key, label: STATUS[key] })),
    conditions: CONDITIONS,
    kinds: Object.entries(KINDS).map(([key, label]) => ({ key, label })),
    movementTypes: Object.entries(MOVE).map(([key, label]) => ({ key, label })),
  };
}

function createItem(body) {
  const name = trim(body.name, 160);
  if (!name) throw new HttpError(400, "Le nom de l’objet est obligatoire.");
  const categoryId = body.categoryId ? asInt(body.categoryId) : null;
  const locationId = body.locationId ? asInt(body.locationId) : null;
  ensureExists("categories", categoryId, "Catégorie");
  ensureExists("locations", locationId, "Emplacement");
  const kind = body.kind === "KIT" ? "KIT" : "COMPOSANT";
  const reference = trim(body.reference, 40) || nextReference(categoryId, kind);
  if (get("select id from items where lower(reference) = lower(?)", reference)) {
    throw new HttpError(400, `La référence ${reference} existe déjà.`);
  }
  const status = STATUSES.includes(body.status) ? body.status : "EN_SERVICE";
  const condition = CONDITIONS.includes(body.condition) ? body.condition : "BON";
  const quantity = Math.max(0, asInt(body.quantity, 0));
  const min = Math.max(0, asInt(body.minQuantity, 0));
  const at = nowIso();

  run(
    `insert into items (reference, name, kind, category_id, location_id, quantity, min_quantity, unit, serial,
      status, condition, holder, supplier, purchase_date, purchase_price, notes, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    reference,
    name,
    kind,
    categoryId,
    locationId,
    quantity,
    min,
    trim(body.unit, 30) || "unité",
    trim(body.serial, 80),
    status,
    condition,
    trim(body.holder, 120),
    trim(body.supplier, 120),
    trim(body.purchaseDate, 10) || null,
    Math.max(0, asInt(body.purchasePrice, 0)),
    trim(body.notes, 2000),
    at,
    at,
  );

  const item = get("select * from items where reference = ?", reference);
  if (quantity > 0) {
    run(
      `insert into movements (item_id, type, quantity_delta, quantity_after, status_before, status_after, reason, operator, created_at)
       values (?, 'ENTREE', ?, ?, ?, ?, ?, ?, ?)`,
      item.id,
      quantity,
      quantity,
      status,
      status,
      "Stock initial à la création de la fiche",
      trim(body.operator, 120),
      at,
    );
  }
  return itemPayload(requireItem(item.id));
}

function updateItem(id, body) {
  const item = requireItem(id);
  const fields = [];
  const params = [];
  const at = nowIso();
  let nextStatus = null;
  let nextLocationId;
  const set = (column, value) => {
    fields.push(`${column} = ?`);
    params.push(value);
  };

  if (body.name !== undefined) {
    const name = trim(body.name, 160);
    if (!name) throw new HttpError(400, "Le nom de l’objet est obligatoire.");
    set("name", name);
  }
  if (body.reference !== undefined) {
    const reference = trim(body.reference, 40);
    if (!reference) throw new HttpError(400, "La référence est obligatoire.");
    if (get("select id from items where lower(reference) = lower(?) and id <> ?", reference, item.id)) {
      throw new HttpError(400, `La référence ${reference} existe déjà.`);
    }
    set("reference", reference);
  }
  if (body.categoryId !== undefined) {
    const categoryId = body.categoryId ? asInt(body.categoryId) : null;
    ensureExists("categories", categoryId, "Catégorie");
    set("category_id", categoryId);
  }
  if (body.locationId !== undefined) {
    nextLocationId = body.locationId ? asInt(body.locationId) : null;
    ensureExists("locations", nextLocationId, "Emplacement");
    set("location_id", nextLocationId);
  }
  if (body.minQuantity !== undefined) set("min_quantity", Math.max(0, asInt(body.minQuantity)));
  if (body.unit !== undefined) set("unit", trim(body.unit, 30) || "unité");
  if (body.serial !== undefined) set("serial", trim(body.serial, 80));
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw new HttpError(400, "Statut invalide.");
    nextStatus = body.status;
    set("status", nextStatus);
  }
  if (body.condition !== undefined) {
    if (!CONDITIONS.includes(body.condition)) throw new HttpError(400, "État invalide.");
    set("condition", body.condition);
  }
  if (body.holder !== undefined) set("holder", trim(body.holder, 120));
  if (body.supplier !== undefined) set("supplier", trim(body.supplier, 120));
  if (body.purchaseDate !== undefined) set("purchase_date", trim(body.purchaseDate, 10) || null);
  if (body.purchasePrice !== undefined) set("purchase_price", Math.max(0, asInt(body.purchasePrice)));
  if (body.notes !== undefined) set("notes", trim(body.notes, 2000));

  if (fields.length) {
    set("updated_at", at);
    params.push(item.id);
    run(`update items set ${fields.join(", ")} where id = ?`, ...params);
  }

  // Toute modification d'emplacement ou d'état laisse une trace dans le journal.
  const operator = trim(body.operator, 120);
  if (nextLocationId !== undefined && nextLocationId !== item.location_id) {
    run(
      `insert into movements (item_id, type, quantity_delta, quantity_after, from_location, to_location,
        status_before, status_after, reason, operator, created_at)
       values (?, 'TRANSFERT', 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      item.id,
      item.quantity,
      locationName(item.location_id),
      locationName(nextLocationId),
      item.status,
      nextStatus ?? item.status,
      "Changement d’emplacement depuis la fiche",
      operator,
      at,
    );
  }
  if (nextStatus && nextStatus !== item.status) {
    run(
      `insert into movements (item_id, type, quantity_delta, quantity_after, from_location, to_location,
        status_before, status_after, reason, operator, created_at)
       values (?, 'CHANGEMENT_ETAT', 0, ?, '', '', ?, ?, ?, ?, ?)`,
      item.id,
      item.quantity,
      item.status,
      nextStatus,
      "Modification de la fiche",
      operator,
      at,
    );
  }
  return itemPayload(requireItem(item.id));
}

function addKitComponent(kitId, body) {
  const kit = requireItem(kitId);
  if (kit.kind !== "KIT") throw new HttpError(400, "Seul un kit peut avoir une composition.");
  const component = requireItem(asInt(body.componentId));
  if (component.kind !== "COMPOSANT") throw new HttpError(400, "Un kit ne peut pas contenir un autre kit.");
  if (component.id === kit.id) throw new HttpError(400, "Un kit ne peut pas se contenir lui-même.");
  const quantity = asInt(body.quantity, 1);
  if (quantity <= 0) throw new HttpError(400, "La quantité par kit doit être supérieure à zéro.");

  run(
    `insert into kit_components (kit_id, component_id, quantity) values (?, ?, ?)
     on conflict (kit_id, component_id) do update set quantity = excluded.quantity`,
    kit.id,
    component.id,
    quantity,
  );
  return { components: kitComponents(kit.id) };
}

function addMovement(id, body) {
  const item = requireItem(id);
  const type = String(body.type ?? "").toUpperCase();
  if (!MOVE[type]) throw new HttpError(400, "Type de mouvement inconnu.");

  let delta = 0;
  let quantityAfter = item.quantity;
  let fromLocation = "";
  let toLocation = "";
  let statusAfter = item.status;
  let locationId = item.location_id;
  const reason = trim(body.reason, 400);
  const operator = trim(body.operator, 120);
  const at = nowIso();

  if (type === "ENTREE") {
    const qty = asInt(body.quantity);
    if (qty <= 0) throw new HttpError(400, "La quantité entrante doit être supérieure à zéro.");
    delta = qty;
    quantityAfter = item.quantity + qty;
  } else if (type === "SORTIE") {
    const qty = asInt(body.quantity);
    if (qty <= 0) throw new HttpError(400, "La quantité sortante doit être supérieure à zéro.");
    if (qty > item.quantity) throw new HttpError(400, `Stock insuffisant : ${item.quantity} ${item.unit} disponible(s).`);
    delta = -qty;
    quantityAfter = item.quantity - qty;
  } else if (type === "AJUSTEMENT") {
    const target = asInt(body.quantity, -1);
    if (target < 0) throw new HttpError(400, "Indiquez la quantité constatée.");
    delta = target - item.quantity;
    quantityAfter = target;
  } else if (type === "TRANSFERT") {
    const target = body.toLocationId ? get("select * from locations where id = ?", asInt(body.toLocationId)) : null;
    if (!target) throw new HttpError(400, "Choisissez l’emplacement de destination.");
    if (target.id === item.location_id) throw new HttpError(400, "La destination est déjà l’emplacement actuel.");
    const current = item.location_id ? get("select name from locations where id = ?", item.location_id) : null;
    fromLocation = current?.name ?? "";
    toLocation = target.name;
    locationId = target.id;
  } else if (type === "CHANGEMENT_ETAT") {
    if (!STATUSES.includes(body.status)) throw new HttpError(400, "Choisissez le nouvel état de l’objet.");
    if (body.status === item.status) throw new HttpError(400, "L’objet est déjà dans cet état.");
    statusAfter = body.status;
  } else if (type === "MAINTENANCE") {
    if (!reason) throw new HttpError(400, "Décrivez l’intervention réalisée.");
    if (body.status) {
      if (!STATUSES.includes(body.status)) throw new HttpError(400, "Statut invalide.");
      statusAfter = body.status;
    }
  }

  run(
    `insert into movements (item_id, type, quantity_delta, quantity_after, from_location, to_location,
      status_before, status_after, reason, operator, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    item.id,
    type,
    delta,
    quantityAfter,
    fromLocation,
    toLocation,
    item.status,
    statusAfter,
    reason,
    operator,
    at,
  );

  run(
    "update items set quantity = ?, status = ?, location_id = ?, updated_at = ? where id = ?",
    quantityAfter,
    statusAfter,
    locationId,
    at,
    item.id,
  );

  return { item: itemPayload(requireItem(item.id)), movement: get("select * from movements where item_id = ? order by id desc limit 1", item.id) };
}

function csvEscape(value) {
  let text = String(value ?? "");
  // Neutralise les formules Excel (=, +, -, @) saisies dans un nom ou un motif.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportCsv() {
  const rows = listItems();
  const header = [
    "Référence", "Objet", "Catégorie", "Emplacement", "Ville", "Quantité", "Unité", "Seuil",
    "Statut", "État", "Détenteur", "Numéro de série", "Fournisseur", "Prix unitaire FCFA", "Valeur FCFA",
    "Dernière mise à jour",
  ];
  const lines = [header.join(";")];
  for (const row of rows) {
    lines.push(
      [
        row.reference, row.name, row.category ?? "", row.location ?? "", row.city ?? "", row.quantity, row.unit,
        row.min_quantity, STATUS[row.status] ?? row.status, row.condition, row.holder, row.serial, row.supplier,
        row.purchase_price, (row.quantity || 0) * (row.purchase_price || 0), row.updated_at,
      ].map(csvEscape).join(";"),
    );
  }
  return `\ufeff${lines.join("\r\n")}\r\n`;
}

/* ---------------- Modules opérationnels (stockage JSON sur `settings`) ---------------- */

/** Modules adossés à un simple tableau JSON, sans nouvelle table SQL. */
const MODULE_NAMES = new Set([
  "kit-templates",
  "assignments",
  "manifests",
  "receptions",
  "returns",
  "disputes",
  "maintenance",
  "inventories",
  "consumables",
  "teams",
]);

function getModuleRows(name) {
  const row = get("select value from settings where key = ?", `module:${name}`);
  if (!row || !row.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveModuleRows(name, rows) {
  const clean = Array.isArray(rows) ? rows.slice(0, 2000) : [];
  run(
    `insert into settings (key, value) values (?, ?)
     on conflict(key) do update set value = excluded.value`,
    `module:${name}`,
    JSON.stringify(clean),
  );
  return clean;
}

async function handleApi(req, res, url, currentUser = null) {
  const segments = url.pathname.split("/").filter(Boolean); // ["api", ...]
  const method = req.method ?? "GET";

  if (segments[1] === "health") return json(res, 200, { ok: true, at: nowIso() });

  /* ---------------- Authentification ---------------- */
  if (segments[1] === "auth") {
    if (segments[2] === "state" && method === "GET") {
      return json(res, 200, { needsSetup: countUsers() === 0, user: publicUser(currentUser) });
    }

    if (segments[2] === "setup" && method === "POST") {
      if (countUsers() > 0) throw new HttpError(409, "Un compte existe déjà : connectez-vous.");
      const body = await readJson(req);
      const username = trim(body.username, 40);
      const password = String(body.password ?? "");
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
        throw new HttpError(400, "Identifiant : 3 à 40 caractères (lettres, chiffres, point, tiret, underscore).");
      }
      if (password.length < 8) throw new HttpError(400, "Mot de passe : 8 caractères minimum.");
      if (password.length > 200) throw new HttpError(400, "Mot de passe : 200 caractères maximum.");
      const user = createUser({ username, password, displayName: trim(body.displayName, 80) });
      return json(res, 201, { user: beginSession(res, user) });
    }

    if (segments[2] === "login" && method === "POST") {
      assertLoginAllowed(req);
      const body = await readJson(req);
      const password = String(body.password ?? "");
      const user = findUserByUsername(body.username);
      if (password.length > 200 || !user || !verifyPassword(password, user.password_hash)) {
        registerLoginFailure(req);
        throw new HttpError(401, "Identifiant ou mot de passe incorrect.");
      }
      clearLoginFailures(req);
      return json(res, 200, { user: beginSession(res, user) });
    }

    if (segments[2] === "logout" && method === "POST") {
      deleteSession(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
      res.setHeader("set-cookie", clearSessionCookie());
      return json(res, 200, { ok: true });
    }

    if (segments[2] === "me" && method === "GET") {
      if (!currentUser) throw new HttpError(401, "Connexion requise.");
      return json(res, 200, { user: publicUser(currentUser) });
    }
  }

  if (segments[1] === "meta" && method === "GET") return json(res, 200, meta());

  /* ---------------- Modules opérationnels ---------------- */
  if (segments[1] === "modules" && segments[2]) {
    const name = segments[2];
    if (!MODULE_NAMES.has(name)) throw new HttpError(404, "Module inconnu.");
    if (method === "GET") return json(res, 200, { rows: getModuleRows(name) });
    if (method === "PUT") {
      requireAdmin(currentUser);
      const body = await readJson(req);
      if (!Array.isArray(body.rows)) throw new HttpError(400, "Données invalides : un tableau est attendu.");
      const rows = saveModuleRows(name, body.rows);
      return json(res, 200, { ok: true, rows });
    }
    throw new HttpError(405, "Méthode non autorisée.");
  }

  /* ---------------- Référentiels : création ---------------- */
  if (segments[1] === "categories" && method === "POST") {
    requireAdmin(currentUser);
    const name = trim((await readJson(req)).name, 80);
    if (!name) throw new HttpError(400, "Nom de catégorie requis.");
    run("insert into categories (name) values (?)", name);
    return json(res, 201, { ok: true });
  }
  if (segments[1] === "locations" && method === "POST") {
    requireAdmin(currentUser);
    const body = await readJson(req);
    const name = trim(body.name, 80);
    if (!name) throw new HttpError(400, "Nom d’emplacement requis.");
    run("insert into locations (name, city) values (?, ?)", name, trim(body.city, 60));
    return json(res, 201, { ok: true });
  }
  if (segments[1] === "operators" && method === "POST") {
    requireAdmin(currentUser);
    const body = await readJson(req);
    const name = trim(body.name, 80);
    if (!name) throw new HttpError(400, "Nom d’opérateur requis.");
    run("insert into operators (name, role) values (?, ?)", name, trim(body.role, 60));
    return json(res, 201, { ok: true });
  }

  /* ---------------- Utilisateurs ---------------- */
  if (segments[1] === "users") {
    if (method === "GET") {
      requireAdmin(currentUser);
      return json(res, 200, {
        users: all("select id, username, display_name, role, created_at from users order by id"),
      });
    }
    if (method === "POST") {
      requireAdmin(currentUser);
      const body = await readJson(req);
      const username = trim(body.username, 40);
      const password = String(body.password ?? "");
      const role = body.role === "operateur" ? "operateur" : "admin";
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
        throw new HttpError(400, "Identifiant : 3 à 40 caractères (lettres, chiffres, point, tiret, underscore).");
      }
      if (password.length < 8) throw new HttpError(400, "Mot de passe : 8 caractères minimum.");
      if (findUserByUsername(username)) throw new HttpError(409, "Cet identifiant existe déjà.");
      run(
        "insert into users (username, display_name, password_hash, role, created_at) values (?, ?, ?, ?, ?)",
        username,
        trim(body.displayName, 80) || username,
        hashPassword(password),
        role,
        nowIso(),
      );
      return json(res, 201, { ok: true });
    }
  }

  if (segments[1] === "summary" && method === "GET") return json(res, 200, summary());

  if (segments[1] === "items" && segments.length === 2) {
    if (method === "GET") {
      const rows = listItems({
        q: url.searchParams.get("q") ?? "",
        status: url.searchParams.get("status") ?? "",
        categoryId: url.searchParams.get("categoryId") ?? "",
        locationId: url.searchParams.get("locationId") ?? "",
        kind: url.searchParams.get("kind") ?? "",
      });
      return json(res, 200, { items: rows.map(itemPayload) });
    }
    if (method === "POST") { requireAdmin(currentUser); return json(res, 201, { item: createItem(await readJson(req)) }); }
  }

  if (segments[1] === "items" && segments[2]) {
    const id = asInt(segments[2]);
    if (segments[3] === "components" && method === "POST") {
      requireAdmin(currentUser);
      return json(res, 200, addKitComponent(id, await readJson(req)));
    }
    if (segments[3] === "components" && segments[4] && method === "DELETE") {
      requireAdmin(currentUser);
      const kit = requireItem(id);
      run("delete from kit_components where kit_id = ? and component_id = ?", kit.id, asInt(segments[4]));
      return json(res, 200, { components: kitComponents(kit.id) });
    }
    if (segments[3] === "movements" && method === "POST") {
      requireAdmin(currentUser);
      return json(res, 201, addMovement(id, await readJson(req)));
    }
    if (segments[3] === "recap" && method === "POST") {
      requireAdmin(currentUser);
      const { body, item } = itemRecap(id);
      if (!item) throw new HttpError(404, "Objet introuvable.");
      run("insert into recaps (scope, item_id, body, created_at) values ('ITEM', ?, ?, ?)", id, body, nowIso());
      return json(res, 200, { body });
    }
    if (method === "GET") {
      const item = requireItem(id);
      return json(res, 200, {
        item: itemPayload(item),
        movements: itemMovements(id, 100),
        components: item.kind === "KIT" ? kitComponents(item.id) : [],
        usedIn: item.kind === "COMPOSANT" ? componentKits(item.id) : [],
        recaps: all("select * from recaps where item_id = ? order by created_at desc limit 10", id),
      });
    }
    if (method === "PATCH") { requireAdmin(currentUser); return json(res, 200, { item: updateItem(id, await readJson(req)) }); }
    if (method === "DELETE") {
      requireAdmin(currentUser);
      const item = requireItem(id);
      // Refus si l'objet est référencé par une composition de kit.
      const inKit = get("select 1 as x from kit_components where component_id = ? or kit_id = ? limit 1", item.id, item.id);
      if (inKit) throw new HttpError(409, "Suppression impossible : l’objet est utilisé dans une composition de kit.");
      run("delete from items where id = ?", item.id);
      return json(res, 200, { ok: true });
    }
  }

  if (segments[1] === "movements" && method === "GET") {
    const from = url.searchParams.get("from") ?? isoDaysFromNow(-30);
    const to = url.searchParams.get("to") ?? nowIso();
    const type = url.searchParams.get("type") ?? "";
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const rows = all(
      `select m.*, i.reference as item_reference, i.name as item_name
       from movements m join items i on i.id = m.item_id
       where m.created_at >= ? and m.created_at <= ?
       ${type ? "and m.type = ?" : ""}
       ${q ? "and (lower(i.name) like ? or lower(i.reference) like ? or lower(m.reason) like ?)" : ""}
       order by m.created_at desc, m.id desc limit 500`,
      ...[
        from,
        to,
        ...(type ? [type] : []),
        ...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []),
      ],
    );
    return json(res, 200, { movements: rows });
  }

  // Exécution d'une action préparée par l'assistant, après confirmation.
  if (segments[1] === "bot" && segments[2] === "actions" && method === "POST") {
    requireAdmin(currentUser);
    const body = await readJson(req);
    const action = body.action ?? {};
    let item;
    if (action.kind === "CREATE_ITEM") item = createItem(action.payload ?? {});
    else if (action.kind === "MOVEMENT") item = addMovement(action.itemId, action.payload ?? {}).item;
    else if (action.kind === "UPDATE_ITEM") item = updateItem(action.itemId, action.payload ?? {});
    else throw new HttpError(400, "Action inconnue : rien n’a été modifié.");

    const reply =
      action.kind === "CREATE_ITEM"
        ? `C’est fait : **${item.reference} · ${item.name}** est créé (${unitLabel(item.quantity, item.unit)}).`
        : action.kind === "MOVEMENT"
          ? `C’est fait : **${item.reference} · ${item.name}** — mouvement enregistré, stock actuel : ${unitLabel(item.quantity, item.unit)}.`
          : `C’est fait : **${item.reference} · ${item.name}** — fiche mise à jour.`;

    run("insert into bot_messages (role, body, intent, item_id, created_at) values ('BOT', ?, 'ACTION_DONE', ?, ?)", reply, item.id, nowIso());
    prune("bot_messages", 300);
    return json(res, 200, { reply, item });
  }

  if (segments[1] === "bot") {
    if (segments[2] === "messages" && method === "GET") {
      return json(res, 200, { messages: all("select * from bot_messages order by created_at desc, id desc limit 60").reverse() });
    }
    if (method === "POST") {
      requireAdmin(currentUser);
      const body = await readJson(req);
      const message = trim(body.message, 1000);
      if (!message) throw new HttpError(400, "Écrivez un message.");
      const result = answer(message);
      const at = nowIso();
      run("insert into bot_messages (role, body, intent, item_id, created_at) values ('USER', ?, '', null, ?)", message, at);
      run(
        "insert into bot_messages (role, body, intent, item_id, created_at) values ('BOT', ?, ?, ?, ?)",
        result.body,
        result.intent,
        result.itemId ?? null,
        nowIso(),
      );
      if (["ITEM", "PERIOD", "GLOBAL"].includes(result.intent)) {
        run(
          "insert into recaps (scope, item_id, body, created_at) values (?, ?, ?, ?)",
          result.intent === "ITEM" ? "ITEM" : result.intent === "PERIOD" ? "PERIOD" : "GLOBAL",
          result.itemId ?? null,
          result.body,
          nowIso(),
        );
      }
      prune("bot_messages", 300);
      return json(res, 200, {
        reply: result.body,
        intent: result.intent,
        itemId: result.itemId ?? null,
        action: result.action ?? null,
      });
    }
  }

  if (segments[1] === "reset" && method === "POST") {
    requireAuth(currentUser);
    requireAdmin(currentUser);
    if (process.env.ALLOW_RESET !== "1") throw new HttpError(403, "Réinitialisation désactivée.");
    const body = await readJson(req);
    if (body.mode === "empty") {
      emptyDatabase();
      run("insert or replace into settings (key, value) values ('initialized', '1')");
      run("insert or replace into settings (key, value) values ('demo', '0')");
      return json(res, 200, { ok: true, mode: "empty" });
    }
    if (body.mode === "demo") {
      seedDemo();
      return json(res, 200, { ok: true, mode: "demo" });
    }
    throw new HttpError(400, "Mode attendu : « demo » ou « empty ». Aucune donnée n’a été modifiée.");
  }

  if (segments[1] === "export.csv" && method === "GET") {
    const csv = exportCsv();
    res.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="inventaire-${new Date().toISOString().slice(0, 10)}.csv"`,
      "content-length": Buffer.byteLength(csv),
    });
    return res.end(csv);
  }

  throw new HttpError(404, "Ressource inconnue.");
}

async function serveStatic(req, res, url) {
  const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filePath = path.join(publicDir, path.normalize(requested).replace(/^([/\\])+/, ""));
  const relative = path.relative(publicDir, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new HttpError(403, "Accès refusé.");
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) throw new HttpError(404, "Introuvable.");
    const data = await readFile(filePath);
    res.writeHead(200, {
      "content-type": MIME[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-cache",
      "content-length": data.length,
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(404, "Introuvable.");
  }
}

/** Refuse les écritures venues d'une autre origine (CSRF sur un serveur local). */
function assertSameOrigin(req) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  let host = null;
  if (origin) {
    try {
      host = new URL(origin).host;
    } catch {
      host = null;
    }
  } else if (referer) {
    try {
      host = new URL(referer).host;
    } catch {
      host = null;
    }
  }
  if (!host) throw new HttpError(403, "Origine non autorisée.");
  if (host !== req.headers.host) throw new HttpError(403, "Origine non autorisée.");
}

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
  try {
    assertSameOrigin(req);
    const currentUser = sessionUser(parseCookies(req.headers.cookie)[SESSION_COOKIE]);

    // Page de connexion : accessible sans session, redirige si déjà connecté.
    if (url.pathname === "/login" || url.pathname === "/login.html") {
      if (currentUser) {
        res.writeHead(302, { location: "/" });
        return res.end();
      }
      url.pathname = "/login.html";
      return await serveStatic(req, res, url);
    }

    if (url.pathname.startsWith("/api/")) {
      const isPublic = PUBLIC_API.has(url.pathname) || url.pathname.startsWith("/api/auth/");
      if (!isPublic && !currentUser) return json(res, 401, { error: "Connexion requise." });
      await handleApi(req, res, url, currentUser);
    } else if (req.method === "GET" || req.method === "HEAD") {
      if (!currentUser && !PUBLIC_PAGES.has(url.pathname)) {
        res.writeHead(302, { location: "/login" });
        return res.end();
      }
      await serveStatic(req, res, url);
    } else {
      throw new HttpError(405, "Méthode non autorisée.");
    }
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error("[api]", error);
    const message = status === 500 ? "Erreur serveur." : (error.message || "Erreur.");
    if (!res.headersSent) json(res, status, { error: message });
    else res.end();
  }
});

pruneSessions();

if (!get("select value from settings where key = 'initialized'")) {
  if (get("select count(*) as n from items").n === 0) {
    const count = seedDemo();
    console.log(`[demo] base vide : ${count} objets de démonstration chargés.`);
  }
  run("insert or replace into settings (key, value) values ('initialized', '1')");
}

export function start(port = PORT) {
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("src/server.mjs");
if (isMain) {
  start().then(() => {
    console.log(`Inventaire Atos Africa — http://127.0.0.1:${server.address().port}`);
    console.log(
      `Base : ${process.env.INVENTORY_DB || path.join(rootDir, ".data", "inventaire.db")} (${new Date().toLocaleDateString("fr-FR")})`,
    );
  });
}
