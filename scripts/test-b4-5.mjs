/**
 * ATOS INVENTORY — recette B4.5 : manifestes de kits, litiges de réception, confirmation A_CONFIRMER.
 * Base temporaire isolée. Aucune écriture dans .data/inventaire.db.
 */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b4-5-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;
const PASSWORD = "mot-de-passe-test";

let checks = 0;
async function check(label, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

const cookieOf = (res) => {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
};

async function call(route, { method = "GET", body, cookie = "", origin = base } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text };
}

async function login(username) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  return cookieOf(res);
}

try {
  const setup = await fetch(`${base}/api/v1/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username: "b45.admin", password: PASSWORD, displayName: "Admin B45" }),
  });
  assert.equal(setup.status, 201);
  const admin = cookieOf(setup);
  for (const [username, role] of [["b45.gest", "GESTIONNAIRE"], ["b45.mag", "MAGASINIER"], ["b45.tech", "TECHNICIEN"], ["b45.lect", "LECTEUR"]]) {
    const r = await call("/api/v1/users", { method: "POST", cookie: admin, body: { username, password: PASSWORD, role_code: role } });
    assert.equal(r.status, 201);
  }
  const gest = await login("b45.gest");
  const mag = await login("b45.mag");
  const tech = await login("b45.tech");
  const lect = await login("b45.lect");

  const cat = await call("/api/v1/categories", { method: "POST", cookie: admin, body: { name: "Matériel B45" } });
  const catId = cat.data.category.id;
  const locA = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Magasin B45", kind: "STOCK" } });
  const locB = await call("/api/v1/locations", { method: "POST", cookie: admin, body: { name: "Site B45", kind: "SITE" } });
  const locAId = locA.data.location.id;
  const locBId = locB.data.location.id;

  const makeEquipment = async (name) => {
    const r = await call("/api/v1/equipments", { method: "POST", cookie: admin, body: { name, category_id: catId, location_id: locAId } });
    assert.equal(r.status, 201);
    return r.data.equipment;
  };
  const e1 = await makeEquipment("Portable kit 1");
  const e2 = await makeEquipment("Switch kit 1");
  const e3 = await makeEquipment("Onduleur kit 1");
  const e4 = await makeEquipment("Équipement litige");
  const e5 = await makeEquipment("Équipement témoin");
  const e6 = await makeEquipment("Équipement à confirmer");
  const e7 = await makeEquipment("Équipement à confirmer 2");

  const model = await call("/api/v1/kit-models", { method: "POST", cookie: admin, body: { code: "KIT-B45", name: "Kit B45" } });
  const modelId = model.data.model.id;
  await call(`/api/v1/kit-models/${modelId}/lines`, { method: "POST", cookie: admin, body: { category_id: catId, label: "Composants", required_quantity: 2 } });
  await call(`/api/v1/kit-models/${modelId}`, { method: "PATCH", cookie: admin, body: { status: "ACTIF" } });
  const kit = await call("/api/v1/kits", { method: "POST", cookie: admin, body: { name: "Kit B45 terrain", kit_model_id: modelId, location_id: locAId } });
  const kitId = kit.data.kit.id;
  for (const eq of [e1, e2, e3]) {
    const r = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: eq.id } });
    assert.equal(r.status, 200);
  }

  // ================= 1. MANIFESTE DE KIT =================
  let kitManifest;
  await check("manifeste de kit : création avec copie de la composition réelle", async () => {
    const r = await call("/api/v1/manifests", { method: "POST", cookie: mag, body: { kit_id: kitId, origin_location_id: locAId, destination_location_id: locBId } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    kitManifest = r.data.manifest;
    assert.equal(kitManifest.status, "BROUILLON");
    assert.equal(kitManifest.lines.length, 3);
    assert.equal(kitManifest.seal_checks.ok, true);
    assert.equal(kitManifest.kit.composition.active.length, 3);
    assert.equal(kitManifest.kit.completeness.complete, true);
  });

  await check("manifeste de kit : consultation de la composition et des exclusions", async () => {
    const r = await call(`/api/v1/manifests/${kitManifest.id}`, { cookie: lect });
    assert.equal(r.status, 200);
    assert.equal(r.data.manifest.lines.length, 3);
    assert.equal(r.data.manifest.exclusions.length, 0);
    assert.equal(r.data.manifest.reception_state.pending.length, 3);
    assert.deepEqual(r.data.manifest.seal_checks.issues, []);
  });

  await check("manifeste de kit : refus d'une ligne hors composition", async () => {
    const r = await call(`/api/v1/manifests/${kitManifest.id}/lines`, { method: "POST", cookie: mag, body: { equipment_id: e5.id } });
    assert.equal(r.status, 422);
    assert.equal(r.data.error.details.rule, "NOT_KIT_COMPONENT");
  });

  await check("manifeste de kit : scellement refusé si la composition réelle change", async () => {
    const detach = await call(`/api/v1/kits/${kitId}/components/${e3.id}`, { method: "DELETE", cookie: admin });
    assert.equal(detach.status, 200);
    const seal = await call(`/api/v1/manifests/${kitManifest.id}/seal`, { method: "POST", cookie: gest, body: { seal_number: "SC-B45-INVALID" } });
    assert.equal(seal.status, 422);
    assert.equal(seal.data.error.details.rule, "KIT_MANIFEST_NOT_SEALABLE");
    const back = await call(`/api/v1/kits/${kitId}/components`, { method: "POST", cookie: admin, body: { equipment_id: e3.id } });
    assert.equal(back.status, 200);
  });

  await check("manifeste de kit : scellement autorisé puis lecture seule", async () => {
    const seal = await call(`/api/v1/manifests/${kitManifest.id}/seal`, { method: "POST", cookie: gest, body: { seal_number: "SC-B45-KIT-001" } });
    assert.equal(seal.status, 200, JSON.stringify(seal.data));
    assert.equal(seal.data.manifest.status, "SCELLE");
    assert.ok(seal.data.manifest.sealed_at);
    const read = await call(`/api/v1/manifests/${kitManifest.id}`, { cookie: lect });
    assert.equal(read.data.manifest.status, "SCELLE");
    const add = await call(`/api/v1/manifests/${kitManifest.id}/lines`, { method: "POST", cookie: gest, body: { equipment_id: e5.id } });
    assert.equal(add.status, 422);
    const exc = await call(`/api/v1/manifests/${kitManifest.id}/exclusions`, { method: "POST", cookie: gest, body: { equipment_id: e1.id, reason: "late" } });
    assert.equal(exc.status, 422);
    const del = await call(`/api/v1/manifests/${kitManifest.id}/lines/${seal.data.manifest.lines[0].id}`, { method: "DELETE", cookie: gest });
    assert.equal(del.status, 422);
  });

  await check("manifeste de kit : départ sans casser le statut DANS_KIT des composants", async () => {
    const dep = await call(`/api/v1/manifests/${kitManifest.id}/departure`, { method: "POST", cookie: mag, body: { seal_number: "SC-B45-KIT-001" } });
    assert.equal(dep.status, 200, JSON.stringify(dep.data));
    assert.equal(dep.data.manifest.status, "EN_TRANSIT");
    const kitNow = await call(`/api/v1/kits/${kitId}`, { cookie: lect });
    assert.equal(kitNow.data.kit.statut_gestion, "EN_TRANSIT");
    for (const eq of [e1, e2, e3]) {
      const r = await call(`/api/v1/equipments/${eq.id}`, { cookie: lect });
      assert.equal(r.data.equipment.statut_gestion, "DANS_KIT");
      assert.equal(r.data.equipment.current_kit_id, kitId);
    }
  });

  await check("manifeste de kit : réception complète, kit disponible, composants toujours dans le kit", async () => {
    const rec = await call(`/api/v1/manifests/${kitManifest.id}/reception`, {
      method: "POST", cookie: mag,
      body: { type: "RECU", location_id: locBId, lines: [e1, e2, e3].map((e) => ({ equipment_id: e.id, constat: "RECU" })) },
    });
    assert.equal(rec.status, 200, JSON.stringify(rec.data));
    assert.equal(rec.data.manifest.status, "RECEPTIONNE");
    const kitNow = await call(`/api/v1/kits/${kitId}`, { cookie: lect });
    assert.equal(kitNow.data.kit.statut_gestion, "DISPONIBLE");
    assert.equal(kitNow.data.kit.location_id, locBId);
    for (const eq of [e1, e2, e3]) {
      const r = await call(`/api/v1/equipments/${eq.id}`, { cookie: lect });
      assert.equal(r.data.equipment.statut_gestion, "DANS_KIT");
      assert.equal(r.data.equipment.presence, "PRESENT");
      assert.equal(r.data.equipment.location_id, locBId);
    }
  });

  // ================= 2. LITIGE DEPUIS UNE RÉCEPTION =================
  let absentLineId;
  let absentReceptionId;
  await check("réception : constat ABSENT exposé avec équipement et origine", async () => {
    const man = await call("/api/v1/manifests", { method: "POST", cookie: mag, body: { equipment_id: e4.id, origin_location_id: locAId, destination_location_id: locBId } });
    const id = man.data.manifest.id;
    const seal = await call(`/api/v1/manifests/${id}/seal`, { method: "POST", cookie: gest, body: { seal_number: "SC-B45-LITIGE" } });
    assert.equal(seal.status, 200);
    await call(`/api/v1/manifests/${id}/departure`, { method: "POST", cookie: mag, body: { seal_number: "SC-B45-LITIGE" } });
    const rec = await call(`/api/v1/manifests/${id}/reception`, { method: "POST", cookie: mag, body: { type: "RECU_AVEC_RESERVE", location_id: locBId, lines: [{ equipment_id: e4.id, constat: "ABSENT", comment: "Colis incomplet" }] } });
    assert.equal(rec.status, 200);
    absentReceptionId = rec.data.manifest.receptions[0].id;
    const lines = await call(`/api/v1/reception-lines?manifestId=${id}`, { cookie: lect });
    assert.equal(lines.status, 200);
    assert.equal(lines.data.items.length, 1);
    const line = lines.data.items[0];
    absentLineId = line.id;
    assert.equal(line.constat, "ABSENT");
    assert.equal(line.equipment_id, e4.id);
    assert.equal(line.equipment_reference, e4.reference);
    assert.equal(line.reception_reference, rec.data.manifest.receptions[0].reference);
    assert.equal(line.manifest_number, man.data.manifest.number);
    assert.equal(line.confirmed, 0);
    const detail = await call(`/api/v1/receptions/${absentReceptionId}`, { cookie: lect });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.reception.lines.length, 1);
    assert.equal(detail.data.reception.lines[0].equipment_name, "Équipement litige");
    assert.equal(detail.data.reception.manifest_id, id);
  });

  await check("litige : ouverture manuelle depuis le constat de réception", async () => {
    const r = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: e4.id, constat: "ABSENT", priority: "HAUTE", reception_composant_origine_id: absentLineId, comment: "Manquant à l'arrivée" } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const d = r.data.dispute;
    assert.equal(d.status, "OUVERT");
    assert.equal(d.reception_composant_origine_id, absentLineId);
    assert.equal(d.constat, "ABSENT");
    assert.equal(d.origin.origin_type, "RECEPTION");
    assert.equal(d.origin.manifest_number, (await call(`/api/v1/receptions/${absentReceptionId}`, { cookie: lect })).data.reception.manifest_number);
    assert.equal(d.events.length, 1);
    assert.equal(d.events[0].action, "OPEN");
  });

  await check("litige : origine incohérente refusée", async () => {
    const wrongEq = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: e5.id, constat: "ABSENT", reception_composant_origine_id: absentLineId } });
    assert.equal(wrongEq.status, 400);
    const wrongConstat = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: e4.id, constat: "REFUSE", reception_composant_origine_id: absentLineId } });
    assert.equal(wrongConstat.status, 400);
  });

  await check("litige : second litige ouvert refusé pour le même équipement", async () => {
    const r = await call("/api/v1/disputes", { method: "POST", cookie: mag, body: { equipment_id: e4.id, constat: "ABSENT", reception_composant_origine_id: absentLineId } });
    assert.equal(r.status, 409);
  });

  await check("litige : clôture documentée sans changement automatique de présence", async () => {
    const before = await call(`/api/v1/equipments/${e4.id}`, { cookie: lect });
    assert.equal(before.data.equipment.presence, "NON_LOCALISE");
    const list = await call("/api/v1/disputes?equipmentId=" + e4.id, { cookie: gest });
    const open = list.data.items.find((d) => d.status !== "CLOTURE");
    assert.ok(open);
    const close = await call(`/api/v1/disputes/${open.id}/close`, { method: "POST", cookie: gest, body: { decision: "Constat confirmé, remplacement demandé. Aucun mouvement automatique." } });
    assert.equal(close.status, 200, JSON.stringify(close.data));
    assert.equal(close.data.dispute.status, "CLOTURE");
    assert.ok(close.data.dispute.closed_at);
    assert.ok(close.data.dispute.decision.length > 10);
    const after = await call(`/api/v1/equipments/${e4.id}`, { cookie: lect });
    assert.equal(after.data.equipment.presence, "NON_LOCALISE");
    assert.equal(after.data.equipment.statut_gestion, before.data.equipment.statut_gestion);
  });

  // ================= 3. CONFIRMATION A_CONFIRMER =================
  let lineToConfirm;
  let originReceptionId;
  await check("A_CONFIRMER : réception en transit, présence inchangée", async () => {
    const man = await call("/api/v1/manifests", { method: "POST", cookie: mag, body: { equipment_id: e6.id, origin_location_id: locAId, destination_location_id: locBId } });
    const id = man.data.manifest.id;
    await call(`/api/v1/manifests/${id}/seal`, { method: "POST", cookie: gest, body: { seal_number: "SC-B45-CONFIRM" } });
    await call(`/api/v1/manifests/${id}/departure`, { method: "POST", cookie: mag, body: { seal_number: "SC-B45-CONFIRM" } });
    const rec = await call(`/api/v1/manifests/${id}/reception`, { method: "POST", cookie: mag, body: { type: "A_CONFIRMER", location_id: locBId, comment: "Contrôle différé", lines: [{ equipment_id: e6.id, constat: "A_CONFIRMER", comment: "À vérifier demain" }] } });
    assert.equal(rec.status, 200, JSON.stringify(rec.data));
    assert.equal(rec.data.manifest.status, "EN_TRANSIT");
    originReceptionId = rec.data.manifest.receptions[0].id;
    const eq = await call(`/api/v1/equipments/${e6.id}`, { cookie: lect });
    assert.equal(eq.data.equipment.presence, "PRESENT");
    assert.notEqual(eq.data.equipment.presence, "PERDU");
    const lines = await call(`/api/v1/reception-lines?manifestId=${id}&constat=A_CONFIRMER&pending=1`, { cookie: lect });
    assert.equal(lines.data.items.length, 1);
    lineToConfirm = lines.data.items[0].id;
    assert.equal(lines.data.items[0].constat, "A_CONFIRMER");
    assert.equal(lines.data.items[0].confirmed, 0);
  });

  await check("A_CONFIRMER : opération refusée sans permission", async () => {
    const r = await call(`/api/v1/reception-lines/${lineToConfirm}/confirm`, { method: "POST", cookie: lect, body: { constat: "RECU" } });
    assert.equal(r.status, 403);
  });

  await check("A_CONFIRMER : confirmation = nouvel événement, auteur et date conservés", async () => {
    const r = await call(`/api/v1/reception-lines/${lineToConfirm}/confirm`, { method: "POST", cookie: tech, body: { constat: "RECU", comment: "Contrôle effectué, matériel conforme" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const confirmation = r.data.reception;
    assert.equal(confirmation.parent_reception_id, originReceptionId);
    assert.ok(confirmation.received_at);
    assert.ok(confirmation.agent_id);
    assert.equal(confirmation.lines.length, 1);
    assert.equal(confirmation.lines[0].constat, "RECU");
    assert.equal(r.data.manifest.status, "RECEPTIONNE");
    const origin = await call(`/api/v1/receptions/${originReceptionId}`, { cookie: lect });
    assert.equal(origin.data.reception.lines[0].constat, "A_CONFIRMER", "l'événement initial reste intact");
    assert.equal(origin.data.reception.confirmations.length, 1);
    assert.equal(origin.data.reception.confirmations[0].constat, "RECU");
    assert.ok(origin.data.reception.confirmations[0].agent_name);
    const eq = await call(`/api/v1/equipments/${e6.id}`, { cookie: lect });
    assert.equal(eq.data.equipment.presence, "PRESENT");
    assert.equal(eq.data.equipment.statut_gestion, "DISPONIBLE");
    assert.notEqual(eq.data.equipment.presence, "PERDU");
  });

  await check("A_CONFIRMER : double confirmation refusée et constat initial conservé", async () => {
    const again = await call(`/api/v1/reception-lines/${lineToConfirm}/confirm`, { method: "POST", cookie: mag, body: { constat: "ABSENT" } });
    assert.equal(again.status, 409);
    const origin = await call(`/api/v1/receptions/${originReceptionId}`, { cookie: lect });
    assert.equal(origin.data.reception.lines[0].constat, "A_CONFIRMER");
    assert.equal(origin.data.reception.lines[0].comment, "À vérifier demain");
    const eq = await call(`/api/v1/equipments/${e6.id}`, { cookie: lect });
    assert.notEqual(eq.data.equipment.presence, "PERDU");
  });

  await check("A_CONFIRMER : confirmation sur un constat qui n'est pas A_CONFIRMER refusée", async () => {
    const r = await call(`/api/v1/reception-lines/1/confirm`, { method: "POST", cookie: mag, body: { constat: "RECU" } });
    // La ligne 1 est la réception du kit (RECU) : refus métier, pas une erreur serveur.
    assert.equal(r.status, 422);
    assert.equal(r.data.error.details.rule, "NOT_A_CONFIRMER");
  });

  await check("A_CONFIRMER : constat d'un autre manifeste non exposé par erreur", async () => {
    const all = await call("/api/v1/reception-lines?pending=1", { cookie: lect });
    assert.equal(all.status, 200);
    assert.equal(all.data.items.length, 0, "plus aucun constat en attente après confirmation");
  });

  // Non-régression ciblée : manifeste équipement simple
  await check("non-régression : manifeste équipement simple toujours scellable et réceptionnable", async () => {
    const man = await call("/api/v1/manifests", { method: "POST", cookie: mag, body: { equipment_id: e7.id, origin_location_id: locAId, destination_location_id: locBId } });
    assert.equal(man.status, 201);
    const id = man.data.manifest.id;
    const seal = await call(`/api/v1/manifests/${id}/seal`, { method: "POST", cookie: gest, body: { seal_number: "SC-B45-SIMPLE" } });
    assert.equal(seal.status, 200);
    await call(`/api/v1/manifests/${id}/departure`, { method: "POST", cookie: mag, body: { seal_number: "SC-B45-SIMPLE" } });
    const rec = await call(`/api/v1/manifests/${id}/reception`, { method: "POST", cookie: mag, body: { type: "RECU", location_id: locBId, lines: [{ equipment_id: e7.id, constat: "RECU" }] } });
    assert.equal(rec.status, 200);
    assert.equal(rec.data.manifest.status, "RECEPTIONNE");
  });

  console.log(`\nB4.5 — ${checks} contrôles HTTP réussis.`);
} catch (error) {
  console.error("\nB4.5 — ÉCHEC :", error);
  process.exitCode = 1;
} finally {
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.unlinkSync(dbFile + suffix); } catch { /* absent */ }
  }
}
