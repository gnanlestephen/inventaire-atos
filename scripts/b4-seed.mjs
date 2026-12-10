/**
 * B4 — jeu de données fictif sur une base de recette isolée.
 * N'écrit jamais dans .data/inventaire.db.
 */
import fs from "node:fs";
import path from "node:path";

const dbFile = path.resolve(".data/b4-recette.db");
for (const suffix of ["", "-wal", "-shm"]) { try { fs.unlinkSync(dbFile + suffix); } catch { /* absent */ } }
process.env.INVENTORY_B3_DB = dbFile;

const { start } = await import("../src/backend/server.mjs");
const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;
const PASSWORD = "Recette-B4!2026";

const cookieOf = (res) => {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
};

async function post(route, body, cookie) {
  const res = await fetch(base + route, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${route} → ${res.status} ${text}`);
  return data;
}
async function patch(route, body, cookie) {
  const res = await fetch(base + route, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${route} → ${res.status} ${text}`);
  return JSON.parse(text);
}
async function get(route, cookie) {
  const res = await fetch(base + route, { headers: { cookie } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${route} → ${res.status} ${text}`);
  return JSON.parse(text);
}

const ids = {};
try {
  const setup = await fetch(`${base}/api/v1/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ username: "recette.admin", password: PASSWORD, displayName: "Awa Diallo" }),
  });
  if (setup.status !== 201) throw new Error(`setup ${setup.status}`);
  const admin = cookieOf(setup);
  ids.admin = admin;

  const users = [
    ["recette.gest", "Kossi Mensah", "GESTIONNAIRE"],
    ["recette.mag", "Afi Sodji", "MAGASINIER"],
    ["recette.tech", "Yao Kpodar", "TECHNICIEN"],
    ["recette.lect", "Mireille Akué", "LECTEUR"],
  ];
  for (const [username, displayName, role_code] of users) {
    await post("/api/v1/users", { username, password: PASSWORD, display_name: displayName, role_code }, admin);
  }

  const categories = {};
  for (const name of ["Ordinateur portable", "Écran", "Réseau", "Périphérique", "Onduleur"]) {
    const r = await post("/api/v1/categories", { name }, admin);
    categories[name] = r.category.id;
  }
  const locations = {};
  for (const [name, kind, city] of [["Magasin central", "STOCK", "Lomé"], ["Siège Lomé", "SITE", "Lomé"], ["Agence Kara", "SITE", "Kara"], ["Atelier technique", "ATELIER", "Lomé"]]) {
    const r = await post("/api/v1/locations", { name, kind, city }, admin);
    locations[name] = r.location.id;
  }

  const equipments = [];
  const catalog = [
    ["Portable Dell Latitude 5440", "Ordinateur portable", "Dell", "Latitude 5440", "Magasin central"],
    ["Portable HP ProBook 450", "Ordinateur portable", "HP", "ProBook 450", "Magasin central"],
    ["Portable Lenovo ThinkPad T14", "Ordinateur portable", "Lenovo", "ThinkPad T14", "Magasin central"],
    ["Écran Dell 24 pouces", "Écran", "Dell", "P2422H", "Magasin central"],
    ["Écran Samsung 27 pouces", "Écran", "Samsung", "S27R650", "Siège Lomé"],
    ["Switch Cisco 24 ports", "Réseau", "Cisco", "CBS250-24T", "Magasin central"],
    ["Routeur Fortigate 60F", "Réseau", "Fortinet", "FG-60F", "Magasin central"],
    ["Clavier Logitech MX Keys", "Périphérique", "Logitech", "MX Keys", "Magasin central"],
    ["Souris Logitech MX Master", "Périphérique", "Logitech", "MX Master 3S", "Siège Lomé"],
    ["Onduleur APC 1500VA", "Onduleur", "APC", "SMT1500I", "Magasin central"],
    ["Station d'accueil USB-C", "Périphérique", "Dell", "WD19S", "Agence Kara"],
    ["Vidéoprojecteur Epson", "Périphérique", "Epson", "EB-FH52", "Siège Lomé"],
    ["Imprimante réseau HP", "Périphérique", "HP", "LaserJet M404", "Agence Kara"],
  ];
  let serial = 1000;
  for (const [name, cat, brand, model, loc] of catalog) {
    const r = await post("/api/v1/equipments", {
      name, category_id: categories[cat], brand, model, serial: `ATB4-${serial++}`,
      location_id: locations[loc],
    }, admin);
    equipments.push(r.equipment);
  }
  ids.equipment = equipments[0].id;

  // Kit : modèle + 3 composants + kit réel
  const model = await post("/api/v1/kit-models", { code: "KIT-INTER", name: "Kit intervention standard" }, admin);
  await patch(`/api/v1/kit-models/${model.model.id}`, { name: "Kit intervention standard", status: "BROUILLON" }, admin);
  await post(`/api/v1/kit-models/${model.model.id}/lines`, { category_id: categories["Ordinateur portable"], label: "Ordinateur portable", required_quantity: 2 }, admin);
  await post(`/api/v1/kit-models/${model.model.id}/lines`, { category_id: categories["Réseau"], label: "Switch réseau", required_quantity: 1 }, admin);
  await patch(`/api/v1/kit-models/${model.model.id}`, { status: "ACTIF" }, admin);
  const kit = await post("/api/v1/kits", { name: "Kit intervention Kara", kit_model_id: model.model.id, location_id: locations["Magasin central"] }, admin);
  ids.kit = kit.kit.id;
  for (const eq of equipments.slice(0, 3)) {
    await post(`/api/v1/kits/${kit.kit.id}/components`, { equipment_id: eq.id }, admin);
  }
  ids.kitModel = model.model.id;

  // Équipe et bénéficiaires
  const team = await post("/api/v1/teams", { code: "EQ-SUD", name: "Équipe Sud", site_location_id: locations["Siège Lomé"] }, admin);
  const m1 = await post("/api/v1/members", { first_name: "Ama", last_name: "Kossi", function: "Technicienne", email: "ama.kossi@example.test", phone: "+228 90 00 00 01", team_id: team.team.id }, admin);
  await post("/api/v1/members", { first_name: "Kofi", last_name: "Adjo", function: "Magasinier", email: "kofi.adjo@example.test", team_id: team.team.id }, admin);
  await patch(`/api/v1/teams/${team.team.id}`, { lead_member_id: m1.member.id }, admin);

  // Affectation active : kit -> équipe
  await post("/api/v1/assignments", { kit_id: kit.kit.id, beneficiary_team_id: team.team.id, note: "Dotation équipe Sud" }, admin);
  // Affectation active : écran -> personne
  await post("/api/v1/assignments", { equipment_id: equipments[3].id, beneficiary_member_id: m1.member.id, note: "Poste de travail" }, admin);

  // Retour ouvert avec constat ABSENT (puis litige)
  const asgRet = await post("/api/v1/assignments", { equipment_id: equipments[4].id, beneficiary_member_id: m1.member.id }, admin);
  const ret = await post("/api/v1/returns", { assignment_id: asgRet.assignment.id, note: "Retour de mission" }, admin);
  const lineRet = await post(`/api/v1/returns/${ret.return.id}/lines`, { equipment_id: equipments[4].id, constat: "ABSENT", comment: "Non restitué à ce jour" }, admin);
  ids.returnOpen = ret.return.id;
  const retLineId = lineRet.return.lines[0].id;
  const dispute = await post("/api/v1/disputes", { equipment_id: equipments[4].id, constat: "ABSENT", retour_composant_origine_id: retLineId, priority: "HAUTE", comment: "Matériel non restitué après mission" }, admin);
  ids.dispute = dispute.dispute.id;
  await post(`/api/v1/disputes/${dispute.dispute.id}/events`, { action: "Relance", comment: "Demande de justification envoyée" }, admin);

  // Retour clôturé : écran 24 pouces
  const asg2 = await get("/api/v1/assignments?limit=50", admin);
  const closedCandidate = asg2.items.find((a) => a.equipment_id === equipments[3].id);
  const ret2 = await post("/api/v1/returns", { assignment_id: closedCandidate.id }, admin);
  await post(`/api/v1/returns/${ret2.return.id}/lines`, { equipment_id: equipments[3].id, constat: "PRESENT" }, admin);
  await post(`/api/v1/returns/${ret2.return.id}/close`, {}, admin);
  await post(`/api/v1/assignments/${closedCandidate.id}/close`, {}, admin);

  // Manifeste reçu avec réserve
  const man = await post("/api/v1/manifests", { equipment_id: equipments[5].id, origin_location_id: locations["Magasin central"], destination_location_id: locations["Agence Kara"] }, admin);
  await post(`/api/v1/manifests/${man.manifest.id}/lines`, { equipment_id: equipments[6].id }, admin);
  await post(`/api/v1/manifests/${man.manifest.id}/lines`, { equipment_id: equipments[7].id }, admin);
  const seal = await post(`/api/v1/manifests/${man.manifest.id}/seal`, { seal_number: "SC-2026-0042" }, admin);
  await post(`/api/v1/manifests/${man.manifest.id}/departure`, { seal_number: seal.manifest.seal_number }, admin);
  await post(`/api/v1/manifests/${man.manifest.id}/reception`, {
    type: "RECU_AVEC_RESERVE", location_id: locations["Agence Kara"], comment: "Un switch manquant à l'arrivée",
    lines: [
      { equipment_id: equipments[5].id, constat: "RECU" },
      { equipment_id: equipments[6].id, constat: "ABSENT", comment: "Non trouvé dans le colis" },
      { equipment_id: equipments[7].id, constat: "RECU" },
    ],
  }, admin);
  ids.manifestReceived = man.manifest.id;

  // Manifeste brouillon
  const draft = await post("/api/v1/manifests", { equipment_id: equipments[8].id, origin_location_id: locations["Magasin central"], destination_location_id: locations["Siège Lomé"] }, admin);
  ids.manifestDraft = draft.manifest.id;

  // Maintenance vérifiée, non clôturée
  const mo = await post("/api/v1/maintenance", { equipment_id: equipments[9].id, intervention_type: "Remplacement batterie", provider: "Atelier technique", diagnosis: "Batterie ne tient plus la charge" }, admin);
  await post(`/api/v1/maintenance/${mo.maintenance.id}/start`, {}, admin);
  await post(`/api/v1/maintenance/${mo.maintenance.id}/return`, {}, admin);
  await post(`/api/v1/maintenance/${mo.maintenance.id}/verify`, { etat_physique: "BON", note: "Batterie remplacée, autonomie testée" }, admin);
  ids.maintenance = mo.maintenance.id;

  // Maintenance clôturée
  const mo2 = await post("/api/v1/maintenance", { equipment_id: equipments[10].id, intervention_type: "Nettoyage et diagnostic", provider: "Atelier technique" }, admin);
  await post(`/api/v1/maintenance/${mo2.maintenance.id}/start`, {}, admin);
  await post(`/api/v1/maintenance/${mo2.maintenance.id}/return`, {}, admin);
  await post(`/api/v1/maintenance/${mo2.maintenance.id}/verify`, { etat_physique: "USAGE" }, admin);
  await post(`/api/v1/maintenance/${mo2.maintenance.id}/close`, { diagnosis: "Nettoyage effectué" }, admin);

  // Inventaire avec anomalies
  const inv = await post("/api/v1/inventories", { perimeter_location_id: locations["Magasin central"] }, admin);
  await post(`/api/v1/inventories/${inv.inventory.id}/lines`, { equipment_id: equipments[11].id, constat: "TROUVE" }, admin);
  await post(`/api/v1/inventories/${inv.inventory.id}/lines`, { equipment_id: equipments[12].id, constat: "NON_TROUVE", comment: "Absent du magasin" }, admin);
  await post(`/api/v1/inventories/${inv.inventory.id}/lines`, { equipment_id: equipments[8].id, constat: "ECART_LOCALISATION", observed_location_id: locations["Siège Lomé"], comment: "Retrouvé au siège" }, admin);
  ids.inventory = inv.inventory.id;

  // Consommables
  const consCatalog = [
    ["Toner noir HP 26A", "Impression", "cartouche", 4, 12],
    ["Cartouche couleur HP 26X", "Impression", "cartouche", 2, 1],
    ["Câble RJ45 Cat6 (3 m)", "Réseau", "câble", 10, 0],
    ["Papier A4 80g", "Fournitures", "ramette", 20, 35],
  ];
  ids.consumables = [];
  for (const [name, category, unit, min, qty] of consCatalog) {
    const c = await post("/api/v1/consumables", { name, category, unit, min_quantity: min, location_id: locations["Magasin central"] }, admin);
    ids.consumables.push(c.consumable.id);
    if (qty > 0) await post(`/api/v1/consumables/${c.consumable.id}/movements`, { type: "ENTREE", quantity: qty, reason: "Livraison initiale" }, admin);
  }
  await post(`/api/v1/consumables/${ids.consumables[0]}/movements`, { type: "SORTIE", quantity: 3, reason: "Service comptabilité" }, admin);
  ids.consumable = ids.consumables[0];

  fs.mkdirSync(path.resolve("docs/B4"), { recursive: true });
  fs.writeFileSync(path.resolve(".data/b4-seed-ids.json"), JSON.stringify(ids, null, 2));
  console.log(JSON.stringify({ ok: true, dbFile, base, users: ["recette.admin", ...users.map((u) => u[0])], password: PASSWORD, ids: { ...ids, admin: undefined } }, null, 2));
} catch (error) {
  console.error("SEED FAIL", error);
  process.exitCode = 1;
} finally {
  await new Promise((resolve) => server.close(resolve));
}
