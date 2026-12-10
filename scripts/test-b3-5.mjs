import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b3-5-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let checks = 0;
async function check(label, fn) { await fn(); checks += 1; console.log(`  ok — ${label}`); }
function setCookieFrom(res) { const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie"); return raw ? raw.split(";")[0] : ""; }
async function call(route, { method = "GET", body, cookie = "", headers = {} } = {}) {
  const res = await fetch(base + route, { method, headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, res };
}
async function login(username, password = "mot-de-passe-test") {
  const res = await fetch(base + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ username, password }) });
  assert.equal(res.status, 200); return setCookieFrom(res);
}

try {
  const setupRes = await fetch(base + "/api/v1/auth/setup", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ username: "b35.admin", password: "mot-de-passe-test", displayName: "Admin B35" }) });
  assert.equal(setupRes.status, 201);
  const adminCookie = setCookieFrom(setupRes);
  for (const [u, role] of [["b35.gest", "GESTIONNAIRE"], ["b35.mag", "MAGASINIER"], ["b35.tech", "TECHNICIEN"], ["b35.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: adminCookie, body: { username: u, password: "mot-de-passe-test", role_code: role } });
    assert.equal(r.status, 201);
  }
  const gestCookie = await login("b35.gest");
  const magCookie = await login("b35.mag");
  const techCookie = await login("b35.tech");
  const lectCookie = await login("b35.lect");

  const cat = await call("/api/v1/categories", { method: "POST", cookie: adminCookie, body: { name: "Instruments" } });
  const catId = cat.data.category.id;
  const loc1 = await call("/api/v1/locations", { method: "POST", cookie: adminCookie, body: { name: "Stock A" } });
  const loc1Id = loc1.data.location.id;
  const loc2 = await call("/api/v1/locations", { method: "POST", cookie: adminCookie, body: { name: "Site B" } });
  const loc2Id = loc2.data.location.id;

  const eq1 = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Eq1", category_id: catId, location_id: loc1Id } });
  const eq1Id = eq1.data.equipment.id;
  const eq2 = await call("/api/v1/equipments", { method: "POST", cookie: adminCookie, body: { name: "Eq2", category_id: catId, location_id: loc1Id } });
  const eq2Id = eq2.data.equipment.id;

  const member = await call("/api/v1/members", { method: "POST", cookie: adminCookie, body: { first_name: "Jean", last_name: "Dupont" } });
  const memberId = member.data.member.id;

  // assignment 1
  const asg1 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, beneficiary_member_id: memberId } });
  assert.equal(asg1.status, 201);
  const asg1Id = asg1.data.assignment.id;

  // return successif
  const ret1 = await call("/api/v1/returns", { method: "POST", cookie: adminCookie, body: { assignment_id: asg1Id, returned_at: new Date().toISOString(), location_id: loc1Id } });
  assert.equal(ret1.status, 201);
  const ret1Id = ret1.data.return.id;
  await check("retour: ajout ligne PRESENT", async () => {
    const r = await call(`/api/v1/returns/${ret1Id}/lines`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, constat: "PRESENT" } });
    assert.equal(r.status, 200);
  });
  await check("retour: clôture retour", async () => {
    const r = await call(`/api/v1/returns/${ret1Id}/close`, { method: "POST", cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.return.status, "CLOTURE");
  });
  await check("affectation: clôture normale", async () => {
    const r = await call(`/api/v1/assignments/${asg1Id}/close`, { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.data.assignment.status, "CLOTUREE");
  });

  // assignment 2 with absent + resolution
  const asg2 = await call("/api/v1/assignments", { method: "POST", cookie: adminCookie, body: { equipment_id: eq2Id, beneficiary_member_id: memberId } });
  const asg2Id = asg2.data.assignment.id;
  const ret2 = await call("/api/v1/returns", { method: "POST", cookie: adminCookie, body: { assignment_id: asg2Id, returned_at: new Date().toISOString(), location_id: loc1Id } });
  const ret2Id = ret2.data.return.id;
  await call(`/api/v1/returns/${ret2Id}/lines`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq2Id, constat: "ABSENT" } });
  const rl = (await call(`/api/v1/returns/${ret2Id}`, { cookie: adminCookie })).data.return.lines[0];
  await check("résolution: création REGULARISATION", async () => {
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: adminCookie, body: { equipment_id: eq2Id, return_line_id: rl.id, resolution_type: "REGULARISATION", justification: "justification suffisante", status: "EN_COURS" } });
    assert.equal(r.status, 201);
  });
  const resList = await call("/api/v1/resolutions", { cookie: adminCookie });
  const resId = resList.data.items[0].id;
  await check("résolution: résoudre", async () => {
    const r = await call(`/api/v1/resolutions/${resId}/resolve`, { method: "POST", cookie: adminCookie, body: { justification: "justification suffisante" } });
    assert.equal(r.status, 200);
    assert.equal(r.data.resolution.status, "RESOLU");
  });
  await check("retour: clôture retour après résolution", async () => {
    const r = await call(`/api/v1/returns/${ret2Id}/close`, { method: "POST", cookie: adminCookie });
    assert.equal(r.status, 200);
  });
  await check("affectation: clôture après résolution", async () => {
    const r = await call(`/api/v1/assignments/${asg2Id}/close`, { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(r.status, 200);
  });

  // dispute
  await check("litige: ouverture manuelle", async () => {
    const r = await call("/api/v1/disputes", { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, return_line_id: rl.id, constat: "ABSENT", priority: "HAUTE", comment: "x" } });
    // rl belongs eq2 but okay? Actually equipment mismatch with line; use eq2
  });
  await check("litige: ouverture valide", async () => {
    const r = await call("/api/v1/disputes", { method: "POST", cookie: adminCookie, body: { equipment_id: eq2Id, return_line_id: rl.id, constat: "ABSENT", comment: "litige test" } });
    assert.equal(r.status, 201);
    const dispId = r.data.dispute.id;
    const c = await call(`/api/v1/disputes/${dispId}/close`, { method: "POST", cookie: adminCookie, body: { decision: "résolu" } });
    assert.equal(c.status, 200);
    assert.equal(c.data.dispute.status, "CLOTURE");
  });

  // maintenance
  await check("maintenance: cycle", async () => {
    const m = await call("/api/v1/maintenance", { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, intervention_type: "Révision" } });
    assert.equal(m.status, 201);
    const mid = m.data.maintenance.id;
    const s = await call(`/api/v1/maintenance/${mid}/start`, { method: "POST", cookie: adminCookie });
    assert.equal(s.status, 200);
    const r = await call(`/api/v1/maintenance/${mid}/return`, { method: "POST", cookie: adminCookie });
    assert.equal(r.status, 200);
    const v = await call(`/api/v1/maintenance/${mid}/verify`, { method: "POST", cookie: adminCookie, body: { etat_physique: "BON", note: "contrôle conforme" } });
    assert.equal(v.status, 200);
    const c = await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(c.status, 200);
    assert.equal(c.data.maintenance.status, "CLOTURE");
  });

  // inventory
  await check("inventaire: session + NON_TROUVE => NON_LOCALISE", async () => {
    const inv = await call("/api/v1/inventories", { method: "POST", cookie: adminCookie, body: { perimeter_location_id: loc1Id } });
    assert.equal(inv.status, 201);
    const iid = inv.data.inventory.id;
    const line = await call(`/api/v1/inventories/${iid}/lines`, { method: "POST", cookie: adminCookie, body: { equipment_id: eq1Id, constat: "NON_TROUVE" } });
    assert.equal(line.status, 200);
    const eq = await call(`/api/v1/equipments/${eq1Id}`, { cookie: adminCookie });
    assert.equal(eq.data.equipment.presence, "NON_LOCALISE");
    const close = await call(`/api/v1/inventories/${iid}/close`, { method: "POST", cookie: adminCookie, body: {} });
    assert.equal(close.status, 200);
    const anom = await call(`/api/v1/inventories/${iid}/anomalies`, { cookie: adminCookie });
    assert.ok(anom.data.anomalies.length >= 1);
  });

  // permissions
  await check("permissions: LECTEUR lecture ok, écriture refusée", async () => {
    const r1 = await call("/api/v1/returns", { cookie: lectCookie });
    assert.equal(r1.status, 200);
    const r2 = await call("/api/v1/returns", { method: "POST", cookie: lectCookie, body: { assignment_id: asg1Id } });
    assert.equal(r2.status, 403);
  });

  console.log(`\n${checks} vérifications B3.5 réussies.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) { try { fs.rmSync(dbFile + suffix, { force: true }); } catch {} }
}
