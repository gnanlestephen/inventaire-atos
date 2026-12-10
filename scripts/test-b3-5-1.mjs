import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b35-1-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;
const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let checks = 0;
async function check(label, fn) { await fn(); checks += 1; console.log(`  ok — ${label}`); }
function setCookieFrom(res) { const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie"); return raw ? raw.split(";")[0] : ""; }
async function call(route, { method = "GET", body, cookie = "", origin = base } = {}) {
  const res = await fetch(base + route, { method, headers: { "content-type": "application/json", ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, res };
}
async function login(username, password = "mot-de-passe-test") {
  const res = await fetch(base + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ username, password }) });
  assert.equal(res.status, 200); return setCookieFrom(res);
}
async function expectStatus(label, route, opts, status) {
  await check(label, async () => {
    const r = await call(route, opts);
    assert.equal(r.status, status, `${label}: ${r.status} ${r.text}`);
    return r;
  });
}

try {
  const setupRes = await fetch(base + "/api/v1/auth/setup", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ username: "b351.admin", password: "mot-de-passe-test", displayName: "Admin B351" }) });
  assert.equal(setupRes.status, 201);
  const admin = setCookieFrom(setupRes);
  for (const [u, role] of [["b351.gest", "GESTIONNAIRE"], ["b351.mag", "MAGASINIER"], ["b351.tech", "TECHNICIEN"], ["b351.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: admin, body: { username: u, password: "mot-de-passe-test", role_code: role } });
    assert.equal(r.status, 201);
  }
  const gest = await login("b351.gest");
  const mag = await login("b351.mag");
  const tech = await login("b351.tech");
  const lect = await login("b351.lect");

  const cat = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Cat B351" } });
  const catId = cat.data.category.id;
  const cat2 = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Cat B351 bis" } });
  const cat2Id = cat2.data.category.id;
  const loc1 = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Loc B351 A" } });
  const loc1Id = loc1.data.location.id;
  const loc2 = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Loc B351 B" } });
  const loc2Id = loc2.data.location.id;
  const member = await call("/api/v1/members", { method: "POST", cookie: admin, body: { first_name: "Ada", last_name: "Lovelace" } });
  const memberId = member.data.member.id;
  const team = await call("/api/v1/teams", { method: "POST", cookie: admin, body: { code: "TEAM-B351", name: "Team B351" } });
  assert.equal(team.status, 201, team.text);
  const teamId = team.data.team.id;

  let equipmentSeq = 0;
  async function newEquipment(categoryId = catId, namePrefix = "EqB351") {
    equipmentSeq += 1;
    const r = await call("/api/v1/equipments", { method: "POST", cookie: admin, body: { name: `${namePrefix} ${equipmentSeq}`, category_id: categoryId, location_id: loc1Id } });
    assert.equal(r.status, 201, r.text);
    return r.data.equipment.id;
  }
  async function newAssignment(object, beneficiary = { beneficiary_member_id: memberId }) {
    const r = await call("/api/v1/assignments", { method: "POST", cookie: admin, body: { ...object, ...beneficiary } });
    assert.equal(r.status, 201, r.text);
    return r.data.assignment.id;
  }
  async function newReturn(assignmentId, lines = []) {
    const r = await call("/api/v1/returns", { method: "POST", cookie: admin, body: { assignment_id: assignmentId, location_id: loc1Id } });
    assert.equal(r.status, 201, r.text);
    const id = r.data.return.id;
    for (const line of lines) {
      const lr = await call(`/api/v1/returns/${id}/lines`, { method: "POST", cookie: admin, body: line });
      assert.equal(lr.status, 200, lr.text);
    }
    return id;
  }
  async function newResolution(equipmentId, returnLineId, type = "REGULARISATION", status = "RESOLU", justification = "justification détaillée") {
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: admin, body: { equipment_id: equipmentId, return_line_id: returnLineId, resolution_type: type, justification, status } });
    assert.equal(r.status, 201, r.text);
    return r.data.resolution.id;
  }

  // ------------------------------------------------------------------
  // 1. Correlation resolution / constat / assignment
  // ------------------------------------------------------------------
  await check("corrélation: résolution du constat exact autorise la clôture", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    await newResolution(eq, line.id);
    const c = await call(`/api/v1/returns/${ret}/close`, { method: "POST", cookie: admin });
    assert.equal(c.status, 200, c.text);
    const a = await call(`/api/v1/assignments/${asg}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.data.assignment.status, "CLOTUREE");
  });

  await check("corrélation: résolution d'un autre constat du même équipement refusée", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret1 = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line1 = (await call(`/api/v1/returns/${ret1}`, { cookie: admin })).data.return.lines[0];
    await newResolution(eq, line1.id);
    await call(`/api/v1/returns/${ret1}/close`, { method: "POST", cookie: admin });
    const ret2 = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line2 = (await call(`/api/v1/returns/${ret2}`, { cookie: admin })).data.return.lines[0];
    assert.notEqual(line1.id, line2.id);
    const a = await call(`/api/v1/assignments/${asg}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 422, a.text);
    assert.equal(a.data.error.code, "RULE_VIOLATION");
  });

  await check("corrélation: résolution d'un autre équipement refusée", async () => {
    const eqA = await newEquipment();
    const eqB = await newEquipment();
    const asgA = await newAssignment({ equipment_id: eqA });
    const asgB = await newAssignment({ equipment_id: eqB });
    const retA = await newReturn(asgA, [{ equipment_id: eqA, constat: "ABSENT" }]);
    const lineA = (await call(`/api/v1/returns/${retA}`, { cookie: admin })).data.return.lines[0];
    const retB = await newReturn(asgB, [{ equipment_id: eqB, constat: "ABSENT" }]);
    const lineB = (await call(`/api/v1/returns/${retB}`, { cookie: admin })).data.return.lines[0];
    await newResolution(eqB, lineB.id);
    const a = await call(`/api/v1/assignments/${asgA}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 422, a.text);
    assert.notEqual(lineA.id, lineB.id);
  });

  await check("corrélation: résolution non terminale refusée", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    await newResolution(eq, line.id, "REGULARISATION", "EN_COURS");
    const a = await call(`/api/v1/assignments/${asg}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 422, a.text);
  });

  await check("corrélation: composant non retourné sans résolution refusé", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const a = await call(`/api/v1/assignments/${asg}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 422, a.text);
  });

  await check("corrélation: plusieurs composants, chacun doit satisfaire", async () => {
    // Kit model with two components of the same category.
    const model = await call("/api/v1/kit-models", { method: "POST", cookie: admin, body: { code: "KM-B351", name: "Kit B351" } });
    assert.equal(model.status, 201, model.text);
    const modelId = model.data.model.id;
    const line = await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: admin, body: { category_id: cat2Id, label: "Composant", required_quantity: 2 } });
    assert.equal(line.status, 201, line.text);
    const act = await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: admin, body: { status: "ACTIF" } });
    assert.equal(act.status, 200, act.text);
    const kit = await call("/api/v1/kits", { method: "POST", cookie: admin, body: { name: "Kit B351 réel", kit_model_id: modelId, location_id: loc1Id } });
    assert.equal(kit.status, 201, kit.text);
    const kitId = kit.data.kit.id;
    const eq1 = await newEquipment(cat2Id, "CompA");
    const eq2 = await newEquipment(cat2Id, "CompB");
    assert.equal((await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: eq1 } })).status, 200);
    assert.equal((await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: eq2 } })).status, 200);
    const asg = await newAssignment({ kit_id: kitId }, { beneficiary_team_id: teamId });
    const ret = await newReturn(asg, [{ equipment_id: eq1, constat: "PRESENT" }, { equipment_id: eq2, constat: "ABSENT" }]);
    const lines = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines;
    const absent = lines.find((l) => l.equipment_id === eq2);
    await newResolution(eq2, absent.id);
    assert.equal((await call(`/api/v1/returns/${ret}/close`, { method: "POST", cookie: admin })).status, 200);
    const a = await call(`/api/v1/assignments/${asg}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(a.status, 200, a.text);
  });

  // ------------------------------------------------------------------
  // 2. Returns
  // ------------------------------------------------------------------
  await check("retours: RETOUR_PARTIEL calculé et non saisissable", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const bad = await call("/api/v1/returns", { method: "POST", cookie: admin, body: { assignment_id: asg, status: "CLOTURE" } });
    assert.equal(bad.status, 400, bad.text);
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const rr = await call(`/api/v1/returns/${ret}`, { cookie: admin });
    assert.equal(rr.data.return.status, "RETOUR_PARTIEL");
    const progress = await call(`/api/v1/returns/${ret}/progress`, { cookie: admin });
    assert.equal(progress.status, 200);
    assert.equal(progress.data.progress.partial, true);
    assert.equal(progress.data.progress.unresolved, 1);
  });

  await check("retours: un seul retour ouvert par composant (T-14)", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret1 = await newReturn(asg, [{ equipment_id: eq, constat: "PRESENT" }]);
    const ret2 = await newReturn(asg, []);
    const r = await call(`/api/v1/returns/${ret2}/lines`, { method: "POST", cookie: admin, body: { equipment_id: eq, constat: "ABSENT" } });
    assert.equal(r.status, 422, r.text);
    assert.equal(r.data.error.details.rule, "RETURN_LINE_CONFLICT");
    const ret2State = await call(`/api/v1/returns/${ret2}`, { cookie: admin });
    assert.equal(ret2State.data.return.lines.length, 0);
    const audit = await call("/api/v1/audit?limit=200", { cookie: admin });
    const addAudit = audit.data.items.filter((a) => a.module === "returns" && a.action === "add_line" && a.entity_id === eq);
    assert.equal(addAudit.length, 1);
    assert.equal((await call(`/api/v1/returns/${ret1}/close`, { method: "POST", cookie: admin })).status, 200);
  });

  await check("retours: retour partiel ne clôture pas l'affectation", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const close = await call(`/api/v1/returns/${ret}/close`, { method: "POST", cookie: admin });
    assert.equal(close.status, 422, close.text); // T-13
    const a = await call(`/api/v1/assignments/${asg}`, { cookie: admin });
    assert.notEqual(a.data.assignment.status, "CLOTUREE");
  });

  await check("retours: mouvement RETOUR_AFFECTATION cohérent", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, []);
    const history = await call(`/api/v1/equipments/${eq}/history`, { cookie: admin });
    assert.equal(history.status, 200, history.text);
    const list = history.data.movements ?? [];
    assert.ok(list.some((m) => m.type === "RETOUR_AFFECTATION"), JSON.stringify(list));
    assert.ok(ret);
  });

  // ------------------------------------------------------------------
  // 3. Resolutions / reform
  // ------------------------------------------------------------------
  await check("résolution: unicité terminale par constat", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    await newResolution(eq, line.id);
    const second = await call("/api/v1/resolutions", { method: "POST", cookie: admin, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REGULARISATION", justification: "deuxième justification", status: "RESOLU" } });
    assert.equal(second.status, 409, second.text);
  });

  await check("résolution: preuve physique obligatoire pour RETOUR_PHYSIQUE", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: admin, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "RETOUR_PHYSIQUE", justification: "", status: "RESOLU" } });
    assert.equal(r.status, 422, r.text);
  });

  await check("résolution: justification obligatoire REGULARISATION/REFORME", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const r1 = await call("/api/v1/resolutions", { method: "POST", cookie: admin, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REGULARISATION", justification: "court" } });
    assert.equal(r1.status, 400, r1.text);
    const r2 = await call("/api/v1/resolutions", { method: "POST", cookie: admin, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REFORME", justification: "court" } });
    assert.equal(r2.status, 400, r2.text);
  });

  await check("réforme: réservée GESTIONNAIRE/ADMINISTRATEUR", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: tech, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REFORME", justification: "justification détaillée", status: "RESOLU" } });
    assert.equal(r.status, 403, r.text);
  });

  await check("réforme: T-21 applique HORS_SERVICE + RETIRE", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const res = await call("/api/v1/resolutions", { method: "POST", cookie: gest, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REFORME", justification: "justification détaillée", status: "RESOLU" } });
    assert.equal(res.status, 201, res.text);
    const e = await call(`/api/v1/equipments/${eq}`, { cookie: admin });
    assert.equal(e.data.equipment.etat_physique, "HORS_SERVICE");
    assert.equal(e.data.equipment.statut_gestion, "RETIRE");
  });

  await check("réforme: blocage si composant encore attaché au kit", async () => {
    const model = await call("/api/v1/kit-models", { method: "POST", cookie: admin, body: { code: "KM-B351-KIT", name: "Kit blocage" } });
    const modelId = model.data.model.id;
    assert.equal((await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: admin, body: { category_id: cat2Id, label: "Comp", required_quantity: 1 } })).status, 201);
    assert.equal((await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: admin, body: { status: "ACTIF" } })).status, 200);
    const kit = await call("/api/v1/kits", { method: "POST", cookie: admin, body: { name: "Kit blocage réel", kit_model_id: modelId, location_id: loc1Id } });
    const kitId = kit.data.kit.id;
    const eq = await newEquipment(cat2Id);
    assert.equal((await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: eq } })).status, 200);
    const asg = await newAssignment({ kit_id: kitId }, { beneficiary_team_id: teamId });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: gest, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REFORME", justification: "justification détaillée", status: "RESOLU" } });
    assert.equal(r.status, 422, r.text);
    assert.equal(r.data.error.details.rule, "EQUIPMENT_ATTACHED_TO_KIT");
  });

  await check("réforme: détachement préalable tracé puis réforme autorisée", async () => {
    const model = await call("/api/v1/kit-models", { method: "POST", cookie: admin, body: { code: "KM-B351-DET", name: "Kit détachement" } });
    const modelId = model.data.model.id;
    assert.equal((await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: admin, body: { category_id: cat2Id, label: "Comp", required_quantity: 1 } })).status, 201);
    assert.equal((await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: admin, body: { status: "ACTIF" } })).status, 200);
    const kit = await call("/api/v1/kits", { method: "POST", cookie: admin, body: { name: "Kit détach réel", kit_model_id: modelId, location_id: loc1Id } });
    const kitId = kit.data.kit.id;
    const eq = await newEquipment(cat2Id);
    assert.equal((await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: eq } })).status, 200);
    assert.equal((await call(`/api/v1/kits/${kitId}/components/${eq}`, { method: "DELETE", cookie: admin })).status, 200);
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const r = await call("/api/v1/resolutions", { method: "POST", cookie: gest, body: { equipment_id: eq, return_line_id: line.id, resolution_type: "REFORME", justification: "justification détaillée", status: "RESOLU" } });
    assert.equal(r.status, 201, r.text);
  });

  // ------------------------------------------------------------------
  // 4. Disputes
  // ------------------------------------------------------------------
  await check("litige: ouverture manuelle + doublon refusé", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const d1 = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: eq, return_line_id: line.id, constat: "ABSENT", comment: "anomalie" } });
    assert.equal(d1.status, 201, d1.text);
    const d2 = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: eq, return_line_id: line.id, constat: "ABSENT", comment: "doublon" } });
    assert.equal(d2.status, 409, d2.text);
  });

  await check("litige: clôture documentée et sans effet auto", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    const ret = await newReturn(asg, [{ equipment_id: eq, constat: "ABSENT" }]);
    const line = (await call(`/api/v1/returns/${ret}`, { cookie: admin })).data.return.lines[0];
    const d = await call("/api/v1/disputes", { method: "POST", cookie: admin, body: { equipment_id: eq, return_line_id: line.id, constat: "ABSENT" } });
    const id = d.data.dispute.id;
    const before = await call(`/api/v1/equipments/${eq}`, { cookie: admin });
    const ev = await call(`/api/v1/disputes/${id}/events`, { method: "POST", cookie: gest, body: { action: "NOTE", comment: "suivi" } });
    assert.equal(ev.status, 200, ev.text);
    const c = await call(`/api/v1/disputes/${id}/close`, { method: "POST", cookie: gest, body: { decision: "décision documentée" } });
    assert.equal(c.status, 200, c.text);
    assert.equal(c.data.dispute.status, "CLOTURE");
    assert.ok(c.data.dispute.closed_by);
    assert.ok(c.data.dispute.closed_at);
    assert.ok(c.data.dispute.events.length >= 2);
    const after = await call(`/api/v1/equipments/${eq}`, { cookie: admin });
    assert.equal(after.data.equipment.presence, before.data.equipment.presence);
    assert.equal(after.data.equipment.statut_gestion, before.data.equipment.statut_gestion);
  });

  // ------------------------------------------------------------------
  // 5. Maintenance
  // ------------------------------------------------------------------
  await check("maintenance: cycle complet avec vérification serveur", async () => {
    const eq = await newEquipment();
    const m = await call("/api/v1/maintenance", { method: "POST", cookie: gest, body: { equipment_id: eq, intervention_type: "Révision" } });
    assert.equal(m.status, 201, m.text);
    const mid = m.data.maintenance.id;
    const start = await call(`/api/v1/maintenance/${mid}/start`, { method: "POST", cookie: tech });
    assert.equal(start.status, 200, start.text);
    const moved = await call(`/api/v1/maintenance/${mid}`, { cookie: admin });
    assert.ok(moved.data.maintenance.movements.some((x) => x.type === "TRANSFERT_MAINTENANCE"));
    const e1 = await call(`/api/v1/equipments/${eq}`, { cookie: admin });
    assert.equal(e1.data.equipment.statut_gestion, "EN_MAINTENANCE");
    const closeEarly = await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(closeEarly.status, 422, closeEarly.text);
    const ret = await call(`/api/v1/maintenance/${mid}/return`, { method: "POST", cookie: tech });
    assert.equal(ret.status, 200, ret.text);
    const returned = await call(`/api/v1/maintenance/${mid}`, { cookie: admin });
    assert.ok(returned.data.maintenance.movements.some((x) => x.type === "RETOUR_MAINTENANCE"));
    const closeNoVerify = await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: gest, body: { verified: true } });
    assert.equal(closeNoVerify.status, 422, closeNoVerify.text);
    const badVerify = await call(`/api/v1/maintenance/${mid}/verify`, { method: "POST", cookie: gest, body: { etat_physique: "A_REPARER" } });
    assert.equal(badVerify.status, 422, badVerify.text);
    const verify = await call(`/api/v1/maintenance/${mid}/verify`, { method: "POST", cookie: gest, body: { etat_physique: "BON", note: "contrôle visuel" } });
    assert.equal(verify.status, 200, verify.text);
    assert.equal(verify.data.maintenance.verified_by !== null, true);
    assert.ok(verify.data.maintenance.verified_at);
    const close = await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(close.status, 200, close.text);
    const e2 = await call(`/api/v1/equipments/${eq}`, { cookie: admin });
    assert.equal(e2.data.equipment.statut_gestion, "DISPONIBLE");
    assert.equal(e2.data.equipment.etat_physique, "BON");
  });

  // ------------------------------------------------------------------
  // 6. Inventories
  // ------------------------------------------------------------------
  await check("inventaire: constats, transitions et T-19", async () => {
    const eq1 = await newEquipment();
    const eq2 = await newEquipment();
    const eq3 = await newEquipment();
    const inv = await call("/api/v1/inventories", { method: "POST", cookie: mag, body: { perimeter_location_id: loc1Id } });
    assert.equal(inv.status, 201, inv.text);
    const iid = inv.data.inventory.id;
    const l1 = await call(`/api/v1/inventories/${iid}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eq1, constat: "TROUVE" } });
    assert.equal(l1.status, 200);
    const line1 = l1.data.inventory.lines.find((x) => x.equipment_id === eq1);
    assert.equal((await call(`/api/v1/inventories/${iid}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eq2, constat: "NON_TROUVE" } })).status, 200);
    assert.equal((await call(`/api/v1/inventories/${iid}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eq3, constat: "ECART_LOCALISATION", observed_location_id: loc2Id } })).status, 200);
    const upd = await call(`/api/v1/inventories/${iid}/lines/${line1.id}`, { method: "PATCH", cookie: mag, body: { constat: "ECART_LOCALISATION", observed_location_id: loc2Id } });
    assert.equal(upd.status, 200, upd.text);
    const e2 = await call(`/api/v1/equipments/${eq2}`, { cookie: admin });
    assert.equal(e2.data.equipment.presence, "NON_LOCALISE");
    assert.notEqual(e2.data.equipment.presence, "PERDU");
    const e3 = await call(`/api/v1/equipments/${eq3}`, { cookie: admin });
    assert.equal(e3.data.equipment.location_id, loc1Id);
    const close = await call(`/api/v1/inventories/${iid}/close`, { method: "POST", cookie: admin, body: {} });
    assert.equal(close.status, 200, close.text);
    const late = await call(`/api/v1/inventories/${iid}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eq1, constat: "TROUVE" } });
    assert.equal(late.status, 422, late.text);
    const lateUpdate = await call(`/api/v1/inventories/${iid}/lines/${line1.id}`, { method: "PATCH", cookie: mag, body: { constat: "TROUVE" } });
    assert.equal(lateUpdate.status, 422, lateUpdate.text);
    const anom = await call(`/api/v1/inventories/${iid}/anomalies`, { cookie: admin });
    assert.equal(anom.status, 200);
    assert.equal(anom.data.anomalies.length, 3);
  });

  // ------------------------------------------------------------------
  // 7. HTTP, permissions, CSRF and error shape
  // ------------------------------------------------------------------
  await check("permissions: cinq rôles sur opérations sensibles", async () => {
    const eq = await newEquipment();
    const asg = await newAssignment({ equipment_id: eq });
    // returns open
    assert.equal((await call("/api/v1/returns", { method: "POST", cookie: mag, body: { assignment_id: asg } })).status, 201);
    const retDenied = await call("/api/v1/returns", { method: "POST", cookie: tech, body: { assignment_id: asg } });
    assert.equal(retDenied.status, 403, retDenied.text);
    // returns close: MAG denied
    const ret = await newReturn(asg, []);
    assert.equal((await call(`/api/v1/returns/${ret}/close`, { method: "POST", cookie: mag })).status, 403);
    assert.equal((await call(`/api/v1/returns/${ret}/close`, { method: "POST", cookie: lect })).status, 403);
    // litige open: LECTEUR denied
    assert.equal((await call("/api/v1/disputes", { method: "POST", cookie: lect, body: { equipment_id: eq, return_line_id: 1, constat: "ABSENT" } })).status, 403);
    // maintenance create: TECH and MAG denied, GEST allowed
    assert.equal((await call("/api/v1/maintenance", { method: "POST", cookie: tech, body: { equipment_id: eq, intervention_type: "Test" } })).status, 403);
    assert.equal((await call("/api/v1/maintenance", { method: "POST", cookie: mag, body: { equipment_id: eq, intervention_type: "Test" } })).status, 403);
    const m = await call("/api/v1/maintenance", { method: "POST", cookie: gest, body: { equipment_id: eq, intervention_type: "Test" } });
    assert.equal(m.status, 201, m.text);
    const mid = m.data.maintenance.id;
    assert.equal((await call(`/api/v1/maintenance/${mid}/start`, { method: "POST", cookie: tech })).status, 200);
    assert.equal((await call(`/api/v1/maintenance/${mid}/return`, { method: "POST", cookie: tech })).status, 200);
    // verification reserved to GEST/ADMIN
    assert.equal((await call(`/api/v1/maintenance/${mid}/verify`, { method: "POST", cookie: tech, body: { etat_physique: "BON" } })).status, 403);
    assert.equal((await call(`/api/v1/maintenance/${mid}/verify`, { method: "POST", cookie: mag, body: { etat_physique: "BON" } })).status, 403);
    assert.equal((await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: tech, body: {} })).status, 403);
    assert.equal((await call(`/api/v1/maintenance/${mid}/close`, { method: "POST", cookie: admin, body: {} })).status, 422); // not verified
  });

  await check("HTTP: auth, CSRF, erreurs standardisées", async () => {
    const noAuth = await fetch(base + "/api/v1/returns");
    assert.equal(noAuth.status, 401);
    const noOrigin = await fetch(base + "/api/v1/returns", { method: "POST", headers: { "content-type": "application/json", cookie: admin }, body: JSON.stringify({}) });
    assert.equal(noOrigin.status, 403);
    const bad = await call("/api/v1/returns/0", { cookie: admin });
    assert.equal(bad.status, 404);
    assert.equal(bad.data.error.code, "NOT_FOUND");
    assert.equal(bad.data.error.stack, undefined);
    const invalidJson = await fetch(base + "/api/v1/returns", { method: "POST", headers: { "content-type": "application/json", origin: base, cookie: admin }, body: "{bad" });
    assert.equal(invalidJson.status, 400);
    const unknown = await call("/api/v1/unknown-route", { cookie: admin });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.data.error.code, "HTTP_ERROR");
    assert.equal(unknown.data.error.stack, undefined);
  });

  console.log(`\n${checks} vérifications B3.5.1 réussies.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) { try { fs.rmSync(dbFile + suffix, { force: true }); } catch {} }
}
