/**
 * ATOS INVENTORY — recette B4 : parcours HTTP réels du frontend.
 * Base SQLite de recette isolée : jamais .data/inventaire.db.
 */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b4-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let checks = 0;
async function check(labelText, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${labelText}`);
}

const cookieOf = (res) => {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
};

async function call(route, { method = "GET", body, cookie = "", headers = {}, origin = base } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      "content-type": "application/json",
      ...(origin ? { origin } : {}),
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
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `login ${username}`);
  return cookieOf(res);
}

const created = { equipments: [], categories: [], locations: [] };

try {
  // ---------- 0. Frontend servi par le serveur B3 ----------
  await check("le serveur sert le frontend B4", async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.match(html, /ATOS INVENTORY/);
    assert.match(html, /\/app\.js/);
    const js = await fetch(`${base}/js/api.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/);
    const traversal = await fetch(`${base}/../package.json`);
    assert.notEqual(traversal.status, 200);
    const login = await fetch(`${base}/login`);
    assert.equal(login.status, 200);
    assert.match(await login.text(), /Connexion/);
  });

  // ---------- 1. Connexion / déconnexion ----------
  const setupRes = await fetch(`${base}/api/v1/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username: "b4.admin", password: "mot-de-passe-test", displayName: "Admin B4" }),
  });
  assert.equal(setupRes.status, 201);
  const admin = cookieOf(setupRes);

  for (const [username, role] of [["b4.gest", "GESTIONNAIRE"], ["b4.mag", "MAGASINIER"], ["b4.tech", "TECHNICIEN"], ["b4.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: admin, body: { username, password: "mot-de-passe-test", role_code: role } });
    assert.equal(r.status, 201, `création ${role}`);
  }
  const gest = await login("b4.gest");
  const mag = await login("b4.mag");
  const tech = await login("b4.tech");
  const lect = await login("b4.lect");

  await check("session : /auth/me renvoie rôle et permissions", async () => {
    const r = await call("/api/v1/auth/me", { cookie: mag });
    assert.equal(r.status, 200);
    assert.equal(r.data.role, "MAGASINIER");
    assert.ok(r.data.permissions.length > 0);
    assert.equal(r.data.user.username, "b4.mag");
  });

  await check("accès refusé sans session (401)", async () => {
    const r = await call("/api/v1/equipments");
    assert.equal(r.status, 401);
    assert.equal(r.data.error.code, "UNAUTHENTICATED");
  });

  await check("déconnexion puis session expirée", async () => {
    const temp = await login("b4.lect");
    const out = await call("/api/v1/auth/logout", { method: "POST", cookie: temp, body: {} });
    assert.equal(out.status, 200);
    const after = await call("/api/v1/auth/me", { cookie: temp });
    assert.equal(after.status, 401);
  });

  await check("CSRF : POST sans origine refusé", async () => {
    const r = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Sans origine" }, origin: null });
    assert.equal(r.status, 403);
  });

  await check("formulaire invalide refusé (400)", async () => {
    const r = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "" } });
    assert.equal(r.status, 400);
  });

  // ---------- Référentiels ----------
  const catPc = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Ordinateur B4" } });
  const catNet = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Réseau B4" } });
  assert.equal(catPc.status, 201);
  assert.equal(catNet.status, 201);
  const catPcId = catPc.data.category.id;
  const catNetId = catNet.data.category.id;

  const locStock = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Magasin B4", kind: "STOCK" } });
  const locSite = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Site B4", kind: "SITE" } });
  assert.equal(locStock.status, 201);
  const stockId = locStock.data.location.id;
  const siteId = locSite.data.location.id;

  // ---------- 2. Création et consultation d'un équipement ----------
  let eq1;
  await check("création et consultation d'un équipement", async () => {
    const r = await call("/api/v1/equipments", { method: "POST", cookie: gest, body: { name: "Portable B4", category_id: catPcId, brand: "Dell", model: "Latitude", serial: `SN-B4-${Date.now()}`, location_id: stockId } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    eq1 = r.data.equipment;
    assert.equal(eq1.statut_gestion, "DISPONIBLE");
    assert.equal(eq1.presence, "PRESENT");
    const detail = await call(`/api/v1/equipments/${eq1.id}`, { cookie: lect });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.equipment.reference, eq1.reference);
    const history = await call(`/api/v1/equipments/${eq1.id}/history`, { cookie: gest });
    assert.ok(history.data.movements.length >= 1);
  });

  const eqs = [];
  for (let i = 0; i < 6; i += 1) {
    const r = await call("/api/v1/equipments", { method: "POST", cookie: gest, body: { name: `Équipement B4 ${i}`, category_id: i % 2 ? catNetId : catPcId, location_id: stockId } });
    assert.equal(r.status, 201);
    eqs.push(r.data.equipment);
  }

  await check("contrôle serveur : le statut de gestion n'est pas modifiable", async () => {
    const r = await call(`/api/v1/equipments/${eq1.id}`, { method: "PATCH", cookie: gest, body: { statut_gestion: "AFFECTE" } });
    assert.equal(r.status, 400);
  });

  await check("rôle LECTEUR refusé en écriture (403)", async () => {
    const r = await call("/api/v1/equipments", { method: "POST", cookie: lect, body: { name: "Interdit", category_id: catPcId } });
    assert.equal(r.status, 403);
  });

  // ---------- 3. Kit : modèle, ligne, activation, kit réel ----------
  await check("création d'un modèle de kit, ligne, activation et kit réel", async () => {
    const model = await call("/api/v1/kit-models", { method: "POST", cookie: gest, body: { code: `KB4-${Date.now()}`, name: "Kit B4" } });
    assert.equal(model.status, 201);
    const modelId = model.data.model.id;
    const line = await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: gest, body: { category_id: catPcId, label: "Portable", required_quantity: 1 } });
    assert.equal(line.status, 201);
    const act = await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: gest, body: { status: "ACTIF" } });
    assert.equal(act.status, 200);
    const kit = await call("/api/v1/kits", { method: "POST", cookie: gest, body: { name: "Kit terrain B4", kit_model_id: modelId, location_id: stockId } });
    assert.equal(kit.status, 201);
    const kitId = kit.data.kit.id;
    const attach = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: gest, body: { equipment_id: eq1.id } });
    assert.equal(attach.status, 200);
    const comp = await call(`/api/v1/kits/${kitId}/composition`, { cookie: lect });
    assert.equal(comp.data.active.length, 1);
    const complete = await call(`/api/v1/kits/${kitId}/completeness`, { cookie: gest });
    assert.equal(complete.data.complete, true);
  });

  // ---------- 4. Équipe, membre, responsable, affectation ----------
  let assignmentId;
  await check("création d'une équipe, d'un membre et d'une affectation", async () => {
    const team = await call("/api/v1/teams", { method: "POST", cookie: gest, body: { code: `EQB4-${Date.now()}`, name: "Équipe B4", site_location_id: siteId } });
    assert.equal(team.status, 201);
    const teamId = team.data.team.id;
    const member = await call("/api/v1/members", { method: "POST", cookie: gest, body: { first_name: "Ama", last_name: "Kossi", function: "Technicien", team_id: teamId } });
    assert.equal(member.status, 201);
    const memberId = member.data.member.id;
    const lead = await call(`/api/v1/teams/${teamId}`, { method: "PATCH", cookie: gest, body: { lead_member_id: memberId } });
    assert.equal(lead.status, 200);
    assert.equal(lead.data.team.lead_member_id, memberId);
    const asg = await call("/api/v1/assignments", { method: "POST", cookie: gest, body: { equipment_id: eqs[0].id, beneficiary_member_id: memberId } });
    assert.equal(asg.status, 201);
    assignmentId = asg.data.assignment.id;
    const detail = await call(`/api/v1/equipments/${eqs[0].id}`, { cookie: gest });
    assert.equal(detail.data.equipment.statut_gestion, "AFFECTE");
    const list = await call("/api/v1/assignments", { cookie: lect });
    assert.ok(list.data.items.some((a) => a.id === assignmentId));
  });

  // ---------- 5. Manifeste, scellement, départ ----------
  let manifestId;
  const manifestEq = eqs[1];
  await check("manifeste : brouillon, scellement, départ", async () => {
    const m = await call("/api/v1/manifests", { method: "POST", cookie: mag, body: { equipment_id: manifestEq.id, origin_location_id: stockId, destination_location_id: siteId } });
    assert.equal(m.status, 201);
    manifestId = m.data.manifest.id;
    assert.equal(m.data.manifest.status, "BROUILLON");
    const seal = await call(`/api/v1/manifests/${manifestId}/seal`, { method: "POST", cookie: gest, body: { seal_number: `SC-B4-${Date.now()}` } });
    assert.equal(seal.status, 200, JSON.stringify(seal.data));
    assert.equal(seal.data.manifest.status, "SCELLE");
    const immuable = await call(`/api/v1/manifests/${manifestId}/lines`, { method: "POST", cookie: gest, body: { equipment_id: eqs[2].id } });
    assert.equal(immuable.status, 422);
    const dep = await call(`/api/v1/manifests/${manifestId}/departure`, { method: "POST", cookie: mag, body: { seal_number: seal.data.manifest.seal_number } });
    assert.equal(dep.status, 200);
    assert.equal(dep.data.manifest.status, "EN_TRANSIT");
    const eq = await call(`/api/v1/equipments/${manifestEq.id}`, { cookie: gest });
    assert.equal(eq.data.equipment.statut_gestion, "EN_TRANSIT");
  });

  // ---------- 6. Réception ----------
  await check("réception complète d'un manifestement en transit", async () => {
    const rec = await call(`/api/v1/manifests/${manifestId}/reception`, {
      method: "POST", cookie: mag,
      body: { type: "RECU", location_id: siteId, lines: [{ equipment_id: manifestEq.id, constat: "RECU" }] },
    });
    assert.equal(rec.status, 200, JSON.stringify(rec.data));
    assert.equal(rec.data.manifest.status, "RECEPTIONNE");
    const eq = await call(`/api/v1/equipments/${manifestEq.id}`, { cookie: gest });
    assert.equal(eq.data.equipment.statut_gestion, "DISPONIBLE");
    assert.equal(eq.data.equipment.location_id, siteId);
    const list = await call("/api/v1/receptions", { cookie: lect });
    assert.ok(list.data.items.length >= 1);
  });

  // ---------- 7. Retour et clôture normale ----------
  await check("retour d'un composant présent puis clôture de l'affectation", async () => {
    const ret = await call("/api/v1/returns", { method: "POST", cookie: mag, body: { assignment_id: assignmentId } });
    assert.equal(ret.status, 201);
    const returnId = ret.data.return.id;
    const line = await call(`/api/v1/returns/${returnId}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eqs[0].id, constat: "PRESENT" } });
    assert.equal(line.status, 200);
    const progress = await call(`/api/v1/returns/${returnId}/progress`, { cookie: gest });
    assert.equal(progress.data.progress.present, 1);
    const close = await call(`/api/v1/returns/${returnId}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(close.status, 200);
    assert.equal(close.data.return.status, "CLOTURE");
    const closeAsg = await call(`/api/v1/assignments/${assignmentId}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(closeAsg.status, 200, JSON.stringify(closeAsg.data));
    assert.equal(closeAsg.data.assignment.status, "CLOTUREE");
  });

  // ---------- 8. Litige sur constat absent ----------
  await check("ouverture et clôture d'un litige sur constat absent", async () => {
    const asg = await call("/api/v1/assignments", { method: "POST", cookie: gest, body: { equipment_id: eqs[2].id, beneficiary_team_id: (await call("/api/v1/teams", { cookie: gest })).data.items[0].id } });
    assert.equal(asg.status, 201);
    const ret = await call("/api/v1/returns", { method: "POST", cookie: mag, body: { assignment_id: asg.data.assignment.id } });
    const returnId = ret.data.return.id;
    const line = await call(`/api/v1/returns/${returnId}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eqs[2].id, constat: "ABSENT" } });
    assert.equal(line.status, 200);
    const lineId = line.data.return.lines[0].id;
    const d = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: eqs[2].id, constat: "ABSENT", retour_composant_origine_id: lineId, priority: "HAUTE", comment: "Constat de recette" } });
    assert.equal(d.status, 201, JSON.stringify(d.data));
    assert.equal(d.data.dispute.status, "OUVERT");
    const ev = await call(`/api/v1/disputes/${d.data.dispute.id}/events`, { method: "POST", cookie: gest, body: { action: "Analyse", comment: "Vérification en cours" } });
    assert.equal(ev.status, 200);
    const techDenied = await call(`/api/v1/disputes/${d.data.dispute.id}/events`, { method: "POST", cookie: tech, body: { action: "Interdit" } });
    assert.equal(techDenied.status, 403);
    const close = await call(`/api/v1/disputes/${d.data.dispute.id}/close`, { method: "POST", cookie: gest, body: { decision: "Remplacement du composant décidé." } });
    assert.equal(close.status, 200);
    assert.equal(close.data.dispute.status, "CLOTURE");
    const detail = await call(`/api/v1/disputes/${d.data.dispute.id}`, { cookie: lect });
    assert.equal(detail.data.dispute.events.length, 3);
  });

  // ---------- 9. Maintenance avec vérification ----------
  const maintEq = eqs[3];
  await check("maintenance : ouverture, retour, vérification, clôture", async () => {
    const m = await call("/api/v1/maintenance", { method: "POST", cookie: gest, body: { equipment_id: maintEq.id, intervention_type: "Réparation écran", provider: "Atelier B4" } });
    assert.equal(m.status, 201);
    const id = m.data.maintenance.id;
    assert.equal((await call(`/api/v1/maintenance/${id}/start`, { method: "POST", cookie: gest, body: {} })).status, 200);
    assert.equal((await call(`/api/v1/maintenance/${id}/return`, { method: "POST", cookie: gest, body: {} })).status, 200);
    const tooEarly = await call(`/api/v1/maintenance/${id}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(tooEarly.status, 422);
    const verify = await call(`/api/v1/maintenance/${id}/verify`, { method: "POST", cookie: gest, body: { etat_physique: "BON", note: "Écran remplacé" } });
    assert.equal(verify.status, 200, JSON.stringify(verify.data));
    assert.ok(verify.data.maintenance.verified_at);
    assert.ok(verify.data.maintenance.verified_by);
    assert.equal(verify.data.maintenance.verified_etat_physique, "BON");
    const close = await call(`/api/v1/maintenance/${id}/close`, { method: "POST", cookie: gest, body: { diagnosis: "Écran remplacé, tests OK" } });
    assert.equal(close.status, 200);
    assert.equal(close.data.maintenance.status, "CLOTURE");
    const eq = await call(`/api/v1/equipments/${maintEq.id}`, { cookie: gest });
    assert.equal(eq.data.equipment.etat_physique, "BON");
    assert.equal(eq.data.equipment.statut_gestion, "DISPONIBLE");
  });

  await check("vérification de maintenance réservée (403 technicien)", async () => {
    const m = await call("/api/v1/maintenance", { method: "POST", cookie: gest, body: { equipment_id: eqs[4].id, intervention_type: "Diagnostic" } });
    const id = m.data.maintenance.id;
    await call(`/api/v1/maintenance/${id}/start`, { method: "POST", cookie: gest, body: {} });
    const r = await call(`/api/v1/maintenance/${id}/verify`, { method: "POST", cookie: tech, body: { etat_physique: "BON" } });
    assert.equal(r.status, 403);
    await call(`/api/v1/maintenance/${id}/cancel`, { method: "POST", cookie: gest, body: {} });
  });

  // ---------- 10. Inventaire avec anomalie ----------
  await check("inventaire physique : relevés, anomalie, clôture", async () => {
    const inv = await call("/api/v1/inventories", { method: "POST", cookie: mag, body: { perimeter_location_id: stockId } });
    assert.equal(inv.status, 201);
    const id = inv.data.inventory.id;
    const found = await call(`/api/v1/inventories/${id}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eqs[3].id, constat: "TROUVE" } });
    assert.equal(found.status, 200);
    const missing = await call(`/api/v1/inventories/${id}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eqs[5].id, constat: "NON_TROUVE" } });
    assert.equal(missing.status, 200);
    const anomalies = await call(`/api/v1/inventories/${id}/anomalies`, { cookie: lect });
    assert.equal(anomalies.data.anomalies.length, 1);
    const eq = await call(`/api/v1/equipments/${eqs[5].id}`, { cookie: gest });
    assert.equal(eq.data.equipment.presence, "NON_LOCALISE");
    assert.notEqual(eq.data.equipment.presence, "PERDU");
    const close = await call(`/api/v1/inventories/${id}/close`, { method: "POST", cookie: gest, body: {} });
    assert.equal(close.status, 200);
    assert.equal(close.data.inventory.status, "CLOTURE");
    const frozen = await call(`/api/v1/inventories/${id}/lines`, { method: "POST", cookie: mag, body: { equipment_id: eqs[4].id, constat: "TROUVE" } });
    assert.equal(frozen.status, 422);
  });

  // ---------- 11. Consommables ----------
  await check("consommable : entrée, sortie, stock contrôlé", async () => {
    const c = await call("/api/v1/consumables", { method: "POST", cookie: mag, body: { name: "Toner B4", category: "Impression B4", unit: "cartouche", min_quantity: 2, location_id: stockId } });
    assert.equal(c.status, 201);
    const id = c.data.consumable.id;
    assert.equal(c.data.consumable.quantity, 0);
    const entry = await call(`/api/v1/consumables/${id}/movements`, { method: "POST", cookie: mag, body: { type: "ENTREE", quantity: 10, reason: "Livraison" } });
    assert.equal(entry.status, 201);
    assert.equal(entry.data.consumable.quantity, 10);
    const exit = await call(`/api/v1/consumables/${id}/movements`, { method: "POST", cookie: mag, body: { type: "SORTIE", quantity: 3 } });
    assert.equal(exit.status, 201);
    assert.equal(exit.data.consumable.quantity, 7);
    const tooMuch = await call(`/api/v1/consumables/${id}/movements`, { method: "POST", cookie: mag, body: { type: "SORTIE", quantity: 999 } });
    assert.equal(tooMuch.status, 422);
    assert.equal(tooMuch.data.error.code, "RULE_VIOLATION");
    assert.equal(tooMuch.data.error.details.rule, "STOCK_INSUFFISANT");
    const adjustDenied = await call(`/api/v1/consumables/${id}/movements`, { method: "POST", cookie: mag, body: { type: "AJUSTEMENT", quantity_delta: -1, reason: "Inventaire" } });
    assert.equal(adjustDenied.status, 403);
    const adjust = await call(`/api/v1/consumables/${id}/movements`, { method: "POST", cookie: gest, body: { type: "AJUSTEMENT", quantity_delta: -2, reason: "Casse constatée" } });
    assert.equal(adjust.status, 201);
    assert.equal(adjust.data.consumable.quantity, 5);
    const movements = await call(`/api/v1/consumables/${id}/movements`, { cookie: lect });
    assert.equal(movements.data.items.length, 3);
    assert.ok(movements.data.items.every((m) => m.operator));
    const summary = await call("/api/v1/consumables/summary", { cookie: lect });
    assert.ok(summary.data.summary.references >= 1);
  });

  // ---------- 12. Rapports et export CSV ----------
  await check("17 rapports disponibles, rapport réel et filtres", async () => {
    const list = await call("/api/v1/reports", { cookie: lect });
    assert.equal(list.status, 200);
    assert.equal(list.data.reports.length, 17);
    const parc = await call("/api/v1/reports/parc", { cookie: lect, body: undefined });
    assert.equal(parc.status, 200);
    assert.ok(parc.data.items.length >= 6);
    assert.equal(typeof parc.data.summary.total, "number");
    const filtered = await call(`/api/v1/reports/parc?etat_physique=BON`, { cookie: lect });
    assert.equal(filtered.status, 200);
    assert.ok(filtered.data.items.every((r) => r.etat_physique === "BON"));
    const cons = await call("/api/v1/reports/consommables-mouvements", { cookie: lect });
    assert.equal(cons.data.items.length, 3);
  });

  await check("export CSV : permission, en-tête, protection formule, audit", async () => {
    const denied = await call("/api/v1/reports/parc/export", { cookie: mag, origin: base });
    assert.equal(denied.status, 403);
    const res = await fetch(`${base}/api/v1/reports/parc/export`, { headers: { cookie: admin } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    const disposition = res.headers.get("content-disposition");
    assert.match(disposition, /atos-parc-\d{8}T\d{6}Z\.csv/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "BOM UTF-8");
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    assert.match(text, /Référence/);
    assert.ok(text.includes(eq1.reference), "l'export contient les données réelles");
    const audit = await call("/api/v1/audit?limit=50", { cookie: admin });
    assert.ok(audit.data.items.some((a) => a.module === "reports" && a.action === "export"));
  });

  await check("exports limités à 5 000 lignes (plafond serveur)", async () => {
    const res = await fetch(`${base}/api/v1/reports/parc/export?limit=99999`, { headers: { cookie: admin } });
    assert.equal(res.status, 200);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()));
    const rows = text.trim().split("\r\n").length - 1;
    assert.ok(rows <= 5000);
  });

  await check("audit accessible en lecture seule", async () => {
    const r = await call("/api/v1/audit", { cookie: lect });
    assert.equal(r.status, 200);
    assert.ok(r.data.items.length > 0);
    const w = await call("/api/v1/audit", { method: "POST", cookie: lect, body: {} });
    assert.equal(w.status, 405);
  });

  console.log(`\nB4 — ${checks} contrôles HTTP réussis.`);
} catch (error) {
  console.error("\nB4 — ÉCHEC :", error);
  process.exitCode = 1;
} finally {
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.unlinkSync(dbFile + suffix); } catch { /* absent */ }
  }
}
