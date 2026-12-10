/**
 * ATOS INVENTORY — tests B3.6 (consommables, rapports, exports).
 * Base SQLite de recette isolée : jamais .data/inventaire.db.
 */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b3-6-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let checks = 0;
async function check(label, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

function setCookieFrom(res) {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
}

async function call(route, { method = "GET", body, cookie = "", headers = {} } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, res };
}

async function raw(route, { method = "GET", body, cookie = "", headers = {} } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  return { status: res.status, bytes, text, res };
}

async function login(username, password = "mot-de-passe-test") {
  const res = await fetch(base + "/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  return setCookieFrom(res);
}

try {
  const setupRes = await fetch(base + "/api/v1/auth/setup", {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username: "b36.admin", password: "mot-de-passe-test", displayName: "Admin B36" }),
  });
  assert.equal(setupRes.status, 201);
  const adminCookie = setCookieFrom(setupRes);
  for (const [u, role] of [["b36.gest", "GESTIONNAIRE"], ["b36.mag", "MAGASINIER"], ["b36.tech", "TECHNICIEN"], ["b36.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: adminCookie, body: { username: u, password: "mot-de-passe-test", role_code: role } });
    assert.equal(r.status, 201);
  }
  const gestCookie = await login("b36.gest");
  const magCookie = await login("b36.mag");
  const techCookie = await login("b36.tech");
  const lectCookie = await login("b36.lect");

  const cat = await call("/api/v1/categories", { method: "POST", cookie: adminCookie, body: { name: "Impression" } });
  assert.equal(cat.status, 201);
  const catId = cat.data.category.id;
  const loc = await call("/api/v1/locations", { method: "POST", cookie: adminCookie, body: { name: "Magasin central" } });
  assert.equal(loc.status, 201);
  const locId = loc.data.location.id;

  // ---- Consommables : création et stock ----
  const created = await call("/api/v1/consumables", {
    method: "POST", cookie: magCookie,
    body: { name: "Toner noir", category: "Impression", unit: "cartouche", min_quantity: 5, location_id: locId },
  });
  assert.equal(created.status, 201);
  const consumableId = created.data.consumable.id;
  const reference = created.data.consumable.reference;

  await check("consommable: créé à quantité 0 (stock initial par mouvement)", async () => {
    assert.equal(created.data.consumable.quantity, 0);
    assert.match(reference, /^CONSUMABLE-\d{4}-\d{6}$/);
  });

  await check("consommable: catégorie consultable", async () => {
    const r = await call("/api/v1/consumables/categories", { cookie: magCookie });
    assert.equal(r.status, 200);
    const found = r.data.categories.find((c) => c.name === "Impression");
    assert.ok(found);
    assert.equal(found.consumables, 1);
  });

  await check("stock: entrée de 10", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: magCookie, body: { type: "ENTREE", quantity: 10, reason: "Livraison" } });
    assert.equal(r.status, 201);
    assert.equal(r.data.consumable.quantity, 10);
  });

  await check("stock: sortie de 4", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: magCookie, body: { type: "SORTIE", quantity: 4, reason: "Service courrier" } });
    assert.equal(r.status, 201);
    assert.equal(r.data.consumable.quantity, 6);
  });

  await check("stock: sortie incohérente refusée (422 STOCK_INSUFFISANT)", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: magCookie, body: { type: "SORTIE", quantity: 100 } });
    assert.equal(r.status, 422);
    assert.equal(r.data.error.code, "RULE_VIOLATION");
    assert.equal(r.data.error.details.rule, "STOCK_INSUFFISANT");
  });

  await check("stock: quantité et mouvements inchangés après refus (atomicité)", async () => {
    const c = await call(`/api/v1/consumables/${consumableId}`, { cookie: magCookie });
    assert.equal(c.data.consumable.quantity, 6);
    const mv = await call(`/api/v1/consumables/${consumableId}/movements`, { cookie: magCookie });
    assert.equal(mv.data.total, 2);
  });

  await check("stock: ajustement autorisé au GESTIONNAIRE", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: gestCookie, body: { type: "AJUSTEMENT", quantity_delta: -1, reason: "Casse constatée" } });
    assert.equal(r.status, 201);
    assert.equal(r.data.consumable.quantity, 5);
  });

  await check("stock: ajustement refusé au MAGASINIER (403)", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: magCookie, body: { type: "AJUSTEMENT", quantity_delta: 1, reason: "Test" } });
    assert.equal(r.status, 403);
  });

  await check("stock: ajustement sous zéro refusé", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: gestCookie, body: { type: "AJUSTEMENT", quantity_delta: -100, reason: "Test négatif" } });
    assert.equal(r.status, 422);
  });

  await check("stock: historique des mouvements", async () => {
    const r = await call(`/api/v1/consumables/${consumableId}/movements`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 3);
    assert.equal(r.data.items[0].type, "AJUSTEMENT");
    assert.equal(r.data.items[0].quantity_delta, -1);
    assert.equal(r.data.items[0].quantity_after, 5);
    assert.ok(r.data.items[0].operator);
  });

  await check("stock: filtre par type", async () => {
    const r = await call("/api/v1/consumables/movements?type=ENTREE", { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 1);
  });

  await check("stock: opérations par emplacement", async () => {
    const r = await call(`/api/v1/consumables/movements?location_id=${locId}`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 3);
  });

  await check("stock: période sans mouvement", async () => {
    const r = await call("/api/v1/consumables/movements?from=2000-01-01&to=2000-12-31", { cookie: adminCookie });
    assert.equal(r.data.total, 0);
  });

  await check("stock: pagination", async () => {
    const r = await call(`/api/v1/consumables/movements?consumable_id=${consumableId}&limit=2&page=1`, { cookie: adminCookie });
    assert.equal(r.data.items.length, 2);
    assert.equal(r.data.total, 3);
    assert.equal(r.data.limit, 2);
  });

  await check("stock: seuil et état d'alerte", async () => {
    const p = await call(`/api/v1/consumables/${consumableId}`, { method: "PATCH", cookie: gestCookie, body: { min_quantity: 5 } });
    assert.equal(p.status, 200);
    assert.equal(p.data.consumable.stock_status, "ALERTE");
    const s = await call("/api/v1/consumables/summary", { cookie: adminCookie });
    assert.equal(s.data.summary.alertes, 1);
  });

  await check("consommable: LECTEUR lecture seule", async () => {
    const read = await call("/api/v1/consumables", { cookie: lectCookie });
    assert.equal(read.status, 200);
    const write = await call("/api/v1/consumables", { method: "POST", cookie: lectCookie, body: { name: "Interdit" } });
    assert.equal(write.status, 403);
  });

  await check("consommable: TECHNICIEN lecture, écriture refusée", async () => {
    const read = await call("/api/v1/consumables", { cookie: techCookie });
    assert.equal(read.status, 200);
    const write = await call(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: techCookie, body: { type: "SORTIE", quantity: 1 } });
    assert.equal(write.status, 403);
  });

  await check("consommable: non authentifié (401)", async () => {
    const r = await call("/api/v1/consumables");
    assert.equal(r.status, 401);
  });

  await check("consommable: CSRF/origine refusé", async () => {
    const r = await raw(`/api/v1/consumables/${consumableId}/movements`, { method: "POST", cookie: magCookie, body: { type: "ENTREE", quantity: 1 } });
    assert.equal(r.status, 403);
  });

  await check("consommable: introuvable (404)", async () => {
    const r = await call("/api/v1/consumables/999999", { cookie: adminCookie });
    assert.equal(r.status, 404);
  });

  // ---- Rapports ----
  const eq = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Poste test", category_id: catId, location_id: locId } });
  assert.equal(eq.status, 201);

  await check("rapports: liste disponible", async () => {
    const r = await call("/api/v1/reports", { cookie: lectCookie });
    assert.equal(r.status, 200);
    const keys = r.data.reports.map((x) => x.key);
    assert.ok(keys.includes("parc"));
    assert.ok(keys.includes("consommables"));
    assert.ok(keys.includes("consommables-mouvements"));
  });

  await check("rapport consommables: valeurs issues de la base", async () => {
    const r = await call("/api/v1/reports/consommables", { cookie: lectCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 1);
    assert.equal(r.data.summary.references, 1);
    assert.equal(r.data.summary.quantite_totale, 5);
    assert.equal(r.data.items[0].quantity, 5);
  });

  await check("rapport consommables: filtre low_stock", async () => {
    const r = await call("/api/v1/reports/consommables?low_stock=1", { cookie: lectCookie });
    assert.equal(r.data.total, 1);
    const none = await call("/api/v1/reports/consommables?low_stock=0", { cookie: lectCookie });
    assert.equal(none.data.total, 1);
  });

  await check("rapport mouvements de consommables: total", async () => {
    const r = await call("/api/v1/reports/consommables-mouvements", { cookie: lectCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 3);
    assert.equal(r.data.summary.entrees, 1);
    assert.equal(r.data.summary.sorties, 1);
    assert.equal(r.data.summary.ajustements, 1);
  });

  await check("rapport parc: total réel", async () => {
    const r = await call("/api/v1/reports/parc", { cookie: lectCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 1);
    assert.equal(r.data.summary.total, 1);
    assert.equal(r.data.items[0].reference, eq.data.equipment.reference);
  });

  await check("rapport équipements par catégorie: somme = total", async () => {
    const r = await call("/api/v1/reports/equipements-categorie", { cookie: lectCookie });
    assert.equal(r.status, 200);
    const sum = r.data.items.reduce((n, x) => n + x.equipments, 0);
    assert.equal(sum, 1);
  });

  await check("rapport: clé inconnue (404)", async () => {
    const r = await call("/api/v1/reports/inconnu", { cookie: lectCookie });
    assert.equal(r.status, 404);
  });

  await check("rapport: filtre de date future", async () => {
    const r = await call("/api/v1/reports/retours?from=2999-01-01", { cookie: lectCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 0);
  });

  await check("rapport: pagination limitée", async () => {
    const r = await call("/api/v1/reports/consommables?limit=1&page=1", { cookie: lectCookie });
    assert.equal(r.data.items.length, 1);
    assert.equal(r.data.limit, 1);
  });

  // ---- Exports CSV ----
  const riskyName = '=1+1, "test"';
  const risky = await call("/api/v1/consumables", { method: "POST", cookie: adminCookie, body: { name: riskyName, category: "Impression", location_id: locId } });
  assert.equal(risky.status, 201);
  const riskyId = risky.data.consumable.id;
  await call(`/api/v1/consumables/${riskyId}/movements`, { method: "POST", cookie: magCookie, body: { type: "ENTREE", quantity: 1, reason: "=cmd|calc" } });

  await check("export CSV: contenu et encodage", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.match(r.res.headers.get("content-type"), /text\/csv/);
    assert.ok(r.text.startsWith("\uFEFF"));
    assert.ok(r.text.includes("Référence"));
    assert.ok(r.text.includes("\r\n"));
  });

  await check("export CSV: nom de fichier explicite", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: adminCookie });
    const cd = r.res.headers.get("content-disposition");
    assert.match(cd, /atos-consommables-\d{8}T\d{6}Z\.csv/);
  });

  await check("export CSV: échappement des guillemets et virgules", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: adminCookie });
    assert.ok(r.text.includes(`"'=1+1, ""test"""`));
  });

  await check("export CSV: neutralisation d'injection de formule", async () => {
    const stock = await raw("/api/v1/reports/consommables/export", { cookie: adminCookie });
    assert.ok(stock.text.includes("'=1+1"));
    const mv = await raw("/api/v1/reports/consommables-mouvements/export", { cookie: adminCookie });
    assert.ok(mv.text.includes("'=cmd|calc"));
  });

  await check("export CSV: filtre appliqué", async () => {
    const r = await raw("/api/v1/reports/consommables/export?category=Impression", { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.ok(r.text.split("\r\n").filter(Boolean).length >= 3);
  });

  await check("export: MAGASINIER refusé (403)", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: magCookie });
    assert.equal(r.status, 403);
  });

  await check("export: TECHNICIEN refusé (403)", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: techCookie });
    assert.equal(r.status, 403);
  });

  await check("export: LECTEUR refusé (403)", async () => {
    const r = await raw("/api/v1/reports/consommables/export", { cookie: lectCookie });
    assert.equal(r.status, 403);
  });

  await check("export: GESTIONNAIRE autorisé (200)", async () => {
    const r = await raw("/api/v1/reports/parc/export", { cookie: gestCookie });
    assert.equal(r.status, 200);
  });

  await check("export: non authentifié (401)", async () => {
    const r = await raw("/api/v1/reports/consommables/export");
    assert.equal(r.status, 401);
  });

  await check("export: traçabilité dans l'audit", async () => {
    const r = await call("/api/v1/audit?limit=50", { cookie: adminCookie });
    assert.equal(r.status, 200);
    const entry = r.data.items.find((x) => x.module === "reports" && x.action === "export");
    assert.ok(entry, "aucune trace d'export dans audit_log");
    assert.ok(entry.after_json.includes("filters"));
  });

  await check("export: rapport inconnu (404)", async () => {
    const r = await raw("/api/v1/reports/inconnu/export", { cookie: adminCookie });
    assert.equal(r.status, 404);
  });
} catch (e) {
  console.error("\nÉCHEC:", e?.stack ?? e);
  process.exitCode = 1;
} finally {
  server.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.rmSync(dbFile + suffix, { force: true }); } catch {}
  }
  console.log(`\n${checks} vérifications B3.6 terminées.`);
}
