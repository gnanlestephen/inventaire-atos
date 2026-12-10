import fs from "node:fs";
import path from "node:path";

const dbFile = path.resolve(".data/b4-recette.db");
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;
const PASSWORD = "Recette-B4!2026";

const cookieOf = (res) => {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
};
async function api(route, { method = "GET", body, cookie } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${route} → ${res.status} ${text}`);
  return data;
}

const ids = JSON.parse(fs.readFileSync(path.resolve(".data/b4-seed-ids.json"), "utf8"));
const adminCookie = null;
// login as admin
const loginRes = await fetch(`${base}/api/v1/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: base },
  body: JSON.stringify({ username: "recette.admin", password: PASSWORD }),
});
const admin = cookieOf(loginRes);

const locs = await api("/api/v1/locations", { cookie: admin });
const locByName = Object.fromEntries(locs.items.map((l) => [l.name, l.id]));
const mag = locByName["Magasin central"];
const kara = locByName["Agence Kara"];
const cats = await api("/api/v1/categories", { cookie: admin });
const catId = cats.items[0].id;

async function makeEq(name) {
  const r = await api("/api/v1/equipments", { method: "POST", cookie: admin, body: { name, category_id: catId, location_id: mag } });
  return r.equipment;
}
async function makeKit(name) {
  const model = await api("/api/v1/kit-models", { method: "POST", cookie: admin, body: { code: `KIT-${name}`, name } });
  await api(`/api/v1/kit-models/${model.model.id}`, { method: "PATCH", cookie: admin, body: { status: "BROUILLON" } });
  await api(`/api/v1/kit-models/${model.model.id}/lines`, { method: "POST", cookie: admin, body: { category_id: catId, label: "Composants", required_quantity: 2 } });
  await api(`/api/v1/kit-models/${model.model.id}`, { method: "PATCH", cookie: admin, body: { status: "ACTIF" } });
  const kit = await api("/api/v1/kits", { method: "POST", cookie: admin, body: { name, kit_model_id: model.model.id, location_id: mag } });
  return kit.kit;
}

const newIds = { ...ids };

// Kit brouillon
{
  const kit = await makeKit("Kit B45 brouillon");
  const eqs = [await makeEq("Portable kit B45-1"), await makeEq("Switch kit B45-2"), await makeEq("Onduleur kit B45-3")];
  for (const e of eqs) await api(`/api/v1/kits/${kit.id}/components`, { method: "POST", cookie: admin, body: { equipment_id: e.id } });
  const m = await api("/api/v1/manifests", { method: "POST", cookie: admin, body: { kit_id: kit.id, origin_location_id: mag, destination_location_id: kara } });
  newIds.manifestKitDraft = m.manifest.id;
  newIds.kitDraft = kit.id;
}

// Kit scellé
{
  const kit = await makeKit("Kit B45 scellé");
  const eqs = [await makeEq("Portable kit B45-4"), await makeEq("Switch kit B45-5"), await makeEq("Onduleur kit B45-6")];
  for (const e of eqs) await api(`/api/v1/kits/${kit.id}/components`, { method: "POST", cookie: admin, body: { equipment_id: e.id } });
  const m = await api("/api/v1/manifests", { method: "POST", cookie: admin, body: { kit_id: kit.id, origin_location_id: mag, destination_location_id: kara } });
  await api(`/api/v1/manifests/${m.manifest.id}/seal`, { method: "POST", cookie: admin, body: { seal_number: "SC-B45-SC" } });
  newIds.manifestKitSealed = m.manifest.id;
}

// Kit en transit
{
  const kit = await makeKit("Kit B45 transit");
  const eqs = [await makeEq("Portable kit B45-7"), await makeEq("Switch kit B45-8"), await makeEq("Onduleur kit B45-9")];
  for (const e of eqs) await api(`/api/v1/kits/${kit.id}/components`, { method: "POST", cookie: admin, body: { equipment_id: e.id } });
  const m = await api("/api/v1/manifests", { method: "POST", cookie: admin, body: { kit_id: kit.id, origin_location_id: mag, destination_location_id: kara } });
  const sealed = await api(`/api/v1/manifests/${m.manifest.id}/seal`, { method: "POST", cookie: admin, body: { seal_number: "SC-B45-TR" } });
  await api(`/api/v1/manifests/${m.manifest.id}/departure`, { method: "POST", cookie: admin, body: { seal_number: sealed.manifest.seal_number } });
  newIds.manifestKitTransit = m.manifest.id;
}

// Manifeste simple avec A_CONFIRMER
{
  const e1 = await makeEq("Equipement ACONF 1");
  const e2 = await makeEq("Equipement ACONF 2");
  const e3 = await makeEq("Equipement ACONF 3");
  const m = await api("/api/v1/manifests", { method: "POST", cookie: admin, body: { equipment_id: e1.id, origin_location_id: mag, destination_location_id: kara } });
  await api(`/api/v1/manifests/${m.manifest.id}/lines`, { method: "POST", cookie: admin, body: { equipment_id: e2.id } });
  await api(`/api/v1/manifests/${m.manifest.id}/lines`, { method: "POST", cookie: admin, body: { equipment_id: e3.id } });
  const sealed = await api(`/api/v1/manifests/${m.manifest.id}/seal`, { method: "POST", cookie: admin, body: { seal_number: "SC-ACONF" } });
  await api(`/api/v1/manifests/${m.manifest.id}/departure`, { method: "POST", cookie: admin, body: { seal_number: sealed.manifest.seal_number } });
  const rec = await api(`/api/v1/manifests/${m.manifest.id}/reception`, {
    method: "POST", cookie: admin,
    body: { type: "RECU", location_id: kara, lines: [
      { equipment_id: e1.id, constat: "RECU" },
      { equipment_id: e2.id, constat: "A_CONFIRMER", comment: "Présence à vérifier sur site" },
      { equipment_id: e3.id, constat: "RECU" },
    ] },
  });
  newIds.manifestAconf = m.manifest.id;
  const receptionAconf = rec.manifest.receptions.at(-1);
  newIds.receptionAconf = receptionAconf.id;
  const detail = await api(`/api/v1/receptions/${receptionAconf.id}`, { cookie: admin });
  const aconfLine = detail.reception.lines.find((l) => l.constat === "A_CONFIRMER");
  newIds.receptionLineAconf = aconfLine.id;
}

// Manifeste simple avec ABSENT pour litige (in addition to existing)
{
  const e1 = await makeEq("Equipement litige B45");
  const e2 = await makeEq("Equipement ok B45");
  const m = await api("/api/v1/manifests", { method: "POST", cookie: admin, body: { equipment_id: e1.id, origin_location_id: mag, destination_location_id: kara } });
  await api(`/api/v1/manifests/${m.manifest.id}/lines`, { method: "POST", cookie: admin, body: { equipment_id: e2.id } });
  const sealed = await api(`/api/v1/manifests/${m.manifest.id}/seal`, { method: "POST", cookie: admin, body: { seal_number: "SC-LIT" } });
  await api(`/api/v1/manifests/${m.manifest.id}/departure`, { method: "POST", cookie: admin, body: { seal_number: sealed.manifest.seal_number } });
  const rec = await api(`/api/v1/manifests/${m.manifest.id}/reception`, {
    method: "POST", cookie: admin,
    body: { type: "RECU_AVEC_RESERVE", location_id: kara, comment: "Matériel manquant", lines: [
      { equipment_id: e1.id, constat: "ABSENT", comment: "Non trouvé dans le colis" },
      { equipment_id: e2.id, constat: "RECU" },
    ] },
  });
  newIds.manifestLitige = m.manifest.id;
  const receptionLitige = rec.manifest.receptions.at(-1);
  newIds.receptionLitige = receptionLitige.id;
}

fs.writeFileSync(path.resolve(".data/b4-5-recette-ids.json"), JSON.stringify(newIds, null, 2));
console.log(JSON.stringify({ ok: true, ids: newIds }, null, 2));

await new Promise((resolve) => server.close(resolve));
