/**
 * ATOS INVENTORY — tests B3.3 (kits, compositions, équipes, affectations)
 * Base SQLite de recette isolée : jamais .data/inventaire.db.
 */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b3-3-${Date.now()}.db`);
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
    headers: {
      "content-type": "application/json",
      origin: base,
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, res };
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
  // setup
  const setupRes = await fetch(base + "/api/v1/auth/setup", {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username: "b33.admin", password: "mot-de-passe-test", displayName: "Admin B33" }),
  });
  assert.equal(setupRes.status, 201);
  const adminCookie = setCookieFrom(setupRes);

  for (const [u, role] of [["b33.gest", "GESTIONNAIRE"], ["b33.mag", "MAGASINIER"], ["b33.tech", "TECHNICIEN"], ["b33.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: adminCookie, body: { username: u, password: "mot-de-passe-test", role_code: role } });
    assert.equal(r.status, 201);
  }
  const gestCookie = await login("b33.gest");
  const magCookie = await login("b33.mag");
  const techCookie = await login("b33.tech");
  const lectCookie = await login("b33.lect");

  // base refs
  const cat = await call("/api/v1/categories", { method: "POST", cookie: adminCookie, body: { name: "Caméras" } });
  const catId = cat.data.category.id;
  const cat2 = await call("/api/v1/categories", { method: "POST", cookie: adminCookie, body: { name: "Batteries" } });
  const cat2Id = cat2.data.category.id;
  const loc = await call("/api/v1/locations", { method: "POST", cookie: adminCookie, body: { name: "Stock Principal" } });
  const locId = loc.data.location.id;

  // --- Kit models ---
  let modelId;
  await check("modèle kit: création", async () => {
    const r = await call("/api/v1/kit-models", { method: "POST", cookie: adminCookie, body: { code: "KM-CAM", name: "Kit Caméra" } });
    assert.equal(r.status, 201);
    modelId = r.data.model.id;
    assert.equal(r.data.model.status, "BROUILLON");
  });

  await check("modèle kit: ajout ligne", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: adminCookie, body: { category_id: catId, label: "Caméra", required_quantity: 1 } });
    assert.equal(r.status, 201);
  });

  await check("modèle kit: ajout seconde ligne", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: adminCookie, body: { category_id: cat2Id, label: "Batterie", required_quantity: 2 } });
    assert.equal(r.status, 201);
  });

  await check("modèle kit: doublon catégorie refusé", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: adminCookie, body: { category_id: catId, label: "Dup", required_quantity: 1 } });
    assert.equal(r.status, 409);
  });

  await check("modèle kit: activation", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: adminCookie, body: { status: "ACTIF" } });
    assert.equal(r.status, 200);
    assert.equal(r.data.model.status, "ACTIF");
  });

  await check("modèle kit: consultation avec lignes", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.model.lines.length, 2);
  });

  await check("modèle kit: nouvelle version", async () => {
    const r = await call(`/api/v1/kit-models/${modelId}/versions`, { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(r.status, 201);
    assert.equal(r.data.model.version, 2);
    assert.equal(r.data.model.status, "BROUILLON");
  });

  // --- Kits réels ---
  let kitId;
  await check("kit: création avec modèle actif", async () => {
    const r = await call("/api/v1/kits", { method: "POST", cookie: adminCookie, body: { name: "Kit Caméra #1", kit_model_id: modelId, location_id: locId } });
    assert.equal(r.status, 201);
    kitId = r.data.kit.id;
    assert.ok(r.data.kit.reference);
  });

  await check("kit: refus modèle brouillon", async () => {
    const models = await call("/api/v1/kit-models", { cookie: adminCookie });
    const v2 = models.data.items.find((m) => m.version === 2);
    const r = await call("/api/v1/kits", { method: "POST", cookie: adminCookie, body: { name: "Bad", kit_model_id: v2.id } });
    assert.equal(r.status, 422);
  });

  // create equipments for composition
  const eq1 = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Caméra A", category_id: catId, location_id: locId } });
  const eq1Id = eq1.data.equipment.id;
  const eq2 = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Batterie 1", category_id: cat2Id, location_id: locId } });
  const eq2Id = eq2.data.equipment.id;
  const eq3 = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Batterie 2", category_id: cat2Id, location_id: locId } });
  const eq3Id = eq3.data.equipment.id;

  await check("kit: ajout équipement", async () => {
    const r = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id } });
    assert.equal(r.status, 200);
    assert.equal(r.data.active.length, 1);
  });

  await check("kit: ajout second équipement", async () => {
    const r = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq2Id } });
    assert.equal(r.status, 200);
  });

  await check("kit: doublon équipement refusé", async () => {
    const r = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id } });
    // already DANS_KIT so not available
    assert.ok(r.status === 409 || r.status === 422);
  });

  await check("kit: équipement non disponible refusé", async () => {
    // eq1 is now DANS_KIT
    const r = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id } });
    assert.ok(r.status === 409 || r.status === 422);
  });

  await check("kit: composition réelle", async () => {
    const r = await call(`/api/v1/kits/${kitId}/composition`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.active.length, 2);
  });

  await check("kit: comparaison attendu/réel", async () => {
    const r = await call(`/api/v1/kits/${kitId}/completeness`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.complete, false); // missing 1 battery
    const bat = r.data.comparison.find((x) => x.categoryId === cat2Id);
    assert.equal(bat.required, 2);
    assert.equal(bat.actual, 1);
  });

  await check("kit: retrait équipement", async () => {
    const r = await call(`/api/v1/kits/${kitId}/components/${eq2Id}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.active.length, 1);
  });

  await check("kit: équipement redevient disponible après retrait", async () => {
    const r = await call(`/api/v1/equipments/${eq2Id}`, { cookie: adminCookie });
    assert.equal(r.data.equipment.statut_gestion, "DISPONIBLE");
  });

  // --- Teams and members ---
  let teamId; let memberId;
  await check("équipe: création", async () => {
    const r = await call("/api/v1/teams", { method: "POST", cookie: adminCookie, body: { code: "TEAM-A", name: "Équipe A" } });
    assert.equal(r.status, 201);
    teamId = r.data.team.id;
  });

  await check("équipe: doublon code refusé", async () => {
    const r = await call("/api/v1/teams", { method: "POST", cookie: adminCookie, body: { code: "TEAM-A", name: "Autre" } });
    assert.equal(r.status, 409);
  });

  await check("membre: création", async () => {
    const r = await call("/api/v1/members", { method: "POST", cookie: adminCookie, body: { first_name: "Alice", last_name: "Durand", team_id: teamId } });
    assert.equal(r.status, 201);
    memberId = r.data.member.id;
  });

  await check("équipe: désignation responsable membre", async () => {
    const r = await call(`/api/v1/teams/${teamId}`, { method: "PATCH", cookie: adminCookie, body: { lead_member_id: memberId } });
    assert.equal(r.status, 200);
    assert.equal(r.data.team.lead_member_id, memberId);
  });

  await check("équipe: responsable non-membre refusé", async () => {
    const other = await call("/api/v1/members", { method: "POST", cookie: adminCookie, body: { first_name: "Bob", last_name: "Martin" } });
    const otherId = other.data.member.id;
    const r = await call(`/api/v1/teams/${teamId}`, { method: "PATCH", cookie: adminCookie, body: { lead_member_id: otherId } });
    assert.equal(r.status, 422);
  });

  await check("équipe: composition", async () => {
    const r = await call(`/api/v1/teams/${teamId}/members`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.members.some((m) => m.id === memberId));
  });

  // --- Assignments ---
  await check("affectation: équipement à membre", async () => {
    const eq = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Laptop X", category_id: catId, location_id: locId } });
    const id = eq.data.equipment.id;
    const r = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: id, beneficiary_member_id: memberId, note: "test" } });
    assert.equal(r.status, 201);
    assert.equal(r.data.assignment.status, "ACTIVE");
  });

  await check("affectation: doublon équipement actif refusé", async () => {
    const eq = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Laptop Y", category_id: catId, location_id: locId } });
    const id = eq.data.equipment.id;
    const r1 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: id, beneficiary_member_id: memberId } });
    assert.equal(r1.status, 201);
    const r2 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: id, beneficiary_member_id: memberId } });
    assert.ok(r2.status === 409 || r2.status === 422);
  });

  await check("affectation: équipement non disponible refusé", async () => {
    // eq1 is in kit
    const r = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, beneficiary_member_id: memberId } });
    assert.equal(r.status, 422);
  });

  await check("affectation: XOR objet/bénéficiaire", async () => {
    const eq = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Laptop Z", category_id: catId } });
    const id = eq.data.equipment.id;
    const r = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: id, beneficiary_member_id: memberId, beneficiary_team_id: teamId } });
    assert.equal(r.status, 400);
  });

  await check("affectation: kit à équipe", async () => {
    // create a free kit
    const k = await call("/api/v1/kits", { method: "POST", cookie: adminCookie, body: { name: "Kit Caméra #2", kit_model_id: modelId, location_id: locId } });
    const kid = k.data.kit.id;
    const r = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { kit_id: kid, beneficiary_team_id: teamId } });
    assert.equal(r.status, 201);
  });

  await check("affectation: kit déjà affecté refusé", async () => {
    const k = await call("/api/v1/kits", { method: "POST", cookie: adminCookie, body: { name: "Kit Caméra #3", kit_model_id: modelId, location_id: locId } });
    const kid = k.data.kit.id;
    const r1 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { kit_id: kid, beneficiary_team_id: teamId } });
    assert.equal(r1.status, 201);
    const r2 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { kit_id: kid, beneficiary_team_id: teamId } });
    assert.ok(r2.status === 409 || r2.status === 422);
  });

  // --- Permissions ---
  await check("permissions: LECTEUR lecture kits ok, écriture refusée", async () => {
    const r1 = await call("/api/v1/kits", { cookie: lectCookie });
    assert.equal(r1.status, 200);
    const r2 = await call("/api/v1/kits", { method: "POST", cookie: lectCookie, body: { name: "X", kit_model_id: modelId } });
    assert.equal(r2.status, 403);
  });

  await check("permissions: MAGASINIER ne peut pas créer kit model", async () => {
    const r = await call("/api/v1/kit-models", { method: "POST", cookie: magCookie, body: { code: "X", name: "X" } });
    assert.equal(r.status, 403);
  });

  await check("permissions: GESTIONNAIRE peut créer kit model", async () => {
    const r = await call("/api/v1/kit-models", { method: "POST", cookie: gestCookie, body: { code: "KM-G", name: "Gest" } });
    assert.equal(r.status, 201);
  });

  await check("permissions: TECHNICIEN ne peut pas créer affectation", async () => {
    const r = await call("/api/v1/assignments", { method: "POST", cookie: techCookie, body: { equipment_id: 1, beneficiary_member_id: memberId } });
    assert.equal(r.status, 403);
  });

  await check("permissions: MAGASINIER peut créer équipe", async () => {
    const r = await call("/api/v1/teams", { method: "POST", cookie: magCookie, body: { code: "TEAM-M", name: "Mag Team" } });
    assert.equal(r.status, 201);
  });

  await check("audit: actions tracées", async () => {
    const r = await call("/api/v1/audit?limit=20", { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.items.some((a) => a.module === "kits"));
    assert.ok(r.data.items.some((a) => a.module === "assignments"));
  });

  console.log(`\n${checks} vérifications B3.3 réussies.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.rmSync(dbFile + suffix, { force: true }); } catch {}
  }
}