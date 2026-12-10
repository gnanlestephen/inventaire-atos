import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dir = path.join(os.tmpdir(), "recipe");
fs.mkdirSync(dir, { recursive: true });
const dbFile = path.join(dir, "recipe.db");
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}

const { DatabaseSync } = await import("node:sqlite");
const d = new DatabaseSync(dbFile);
d.exec("PRAGMA foreign_keys=ON;");
const sql = fs.readFileSync("docs/architecture/schema.cible.proposition.sql", "utf8");
d.exec(sql);

let pass = 0, fail = 0;
const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); pass++; }
  catch (e) { results.push({ name, ok: false, err: e.message }); fail++; }
}
function expectThrow(fn) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  if (!threw) throw new Error("expected throw, none");
}
function now() { return new Date().toISOString().slice(0,19).replace("T"," "); }

// base refs
d.exec("INSERT INTO categories (code,name,created_at,updated_at) VALUES ('CAT','Cat',datetime('now'),datetime('now'))");
d.exec("INSERT INTO locations (code,name,created_at,updated_at) VALUES ('LOC','Lieu',datetime('now'),datetime('now'))");
d.exec("INSERT INTO roles (code,label) VALUES ('ADMINISTRATEUR','Admin')");
d.exec("INSERT INTO users (username,password_hash,role_id,created_at,updated_at) VALUES ('admin','x',1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO kit_models (code,name,created_at,updated_at) VALUES ('KM','Model',datetime('now'),datetime('now'))");
d.exec("INSERT INTO equipments (reference,name,category_id,created_at,updated_at) VALUES ('E2','Eq2',1,datetime('now'),datetime('now'))");
const eqId = d.prepare("SELECT id FROM equipments WHERE reference='E2'").get().id;

test("axes: etat_physique invalide refusé", () => {
  expectThrow(() => d.exec("INSERT INTO equipments (reference,name,category_id,etat_physique,created_at,updated_at) VALUES ('E1','Eq',1,'INCONNU',datetime('now'),datetime('now'))"));
});

test("assignment: equipment et kit tous deux null refusé", () => {
  expectThrow(() => d.exec("INSERT INTO assignments (reference,beneficiary_member_id,beneficiary_team_id,assigned_at,created_by) VALUES ('A1',NULL,NULL,datetime('now'),1)"));
});

test("assignment: member et team tous deux null refusé", () => {
  expectThrow(() => d.exec("INSERT INTO assignments (reference,equipment_id,assigned_at,created_by) VALUES ('A2',1,datetime('now'),1)"));
});

test("kit_equipments: même équipement dans deux kits actifs refusé", () => {
  const kmid = d.prepare("SELECT id FROM kit_models WHERE code='KM'").get().id;
  d.exec(`INSERT INTO kits (reference,name,kit_model_id,created_at,updated_at) VALUES ('K1','Kit1',${kmid},datetime('now'),datetime('now'))`);
  const k1 = d.prepare("SELECT id FROM kits WHERE reference='K1'").get().id;
  d.exec(`INSERT INTO kit_equipments (kit_id,equipment_id,attached_at) VALUES (${k1},${eqId},datetime('now'))`);
  d.exec(`INSERT INTO kits (reference,name,kit_model_id,created_at,updated_at) VALUES ('K2','Kit2',${kmid},datetime('now'),datetime('now'))`);
  const k2 = d.prepare("SELECT id FROM kits WHERE reference='K2'").get().id;
  expectThrow(() => d.exec(`INSERT INTO kit_equipments (kit_id,equipment_id,attached_at) VALUES (${k2},${eqId},datetime('now'))`));
});

test("manifest: status SCELLE sans sealed_at refusé", () => {
  expectThrow(() => d.exec("INSERT INTO manifests (number,destination_location_id,status,created_at,created_by) VALUES ('M1',1,'SCELLE',datetime('now'),1)"));
});

// resolution setup
d.exec("INSERT INTO members (code,first_name,last_name,created_at,updated_at) VALUES ('M1','Jean','Dupont',datetime('now'),datetime('now'))");
d.exec("INSERT INTO assignments (reference,equipment_id,beneficiary_member_id,assigned_at,created_by) VALUES ('ASG1',1,1,datetime('now'),1)");
const asgId = d.prepare("SELECT id FROM assignments WHERE reference='ASG1'").get().id;
d.exec(`INSERT INTO returns (reference,assignment_id,equipment_id,returned_at,created_by) VALUES ('RET1',${asgId},1,datetime('now'),1)`);
const retId = d.prepare("SELECT id FROM returns WHERE reference='RET1'").get().id;
d.exec(`INSERT INTO return_lines (return_id,equipment_id,constat) VALUES (${retId},1,'ABSENT')`);
const rlId = d.prepare("SELECT id FROM return_lines WHERE return_id="+retId).get().id;

test("resolution: première résolution RESOLU ok", () => {
  d.exec(`INSERT INTO component_resolutions (reference,retour_composant_origine_id,equipment_id,resolution_type,justification,status,decided_by,decided_at,closed_at) VALUES ('RES1',${rlId},1,'REGULARISATION','justification suffisante','RESOLU',1,datetime('now'),datetime('now'))`);
});

test("resolution: deuxième RESOLU sur même origine refusé", () => {
  expectThrow(() => d.exec(`INSERT INTO component_resolutions (reference,retour_composant_origine_id,equipment_id,resolution_type,justification,status,decided_by,decided_at,closed_at) VALUES ('RES2',${rlId},1,'REGULARISATION','autre justification','RESOLU',1,datetime('now'),datetime('now'))`));
});

test("dispute: deuxième litige ouvert sur même équipement refusé", () => {
  d.exec(`INSERT INTO disputes (reference,equipment_id,retour_composant_origine_id,constat,opened_at,opened_by) VALUES ('DISP1',1,${rlId},'ABSENT',datetime('now'),1)`);
  expectThrow(() => d.exec(`INSERT INTO disputes (reference,equipment_id,retour_composant_origine_id,constat,opened_at,opened_by) VALUES ('DISP2',1,${rlId},'ABSENT',datetime('now'),1)`));
});

test("consumable_movement: quantity_after négatif refusé", () => {
  d.exec("INSERT INTO consumables (reference,name,created_at,updated_at) VALUES ('C1','Conso',datetime('now'),datetime('now'))");
  const cid = d.prepare("SELECT id FROM consumables WHERE reference='C1'").get().id;
  expectThrow(() => d.exec(`INSERT INTO consumable_movements (consumable_id,type,quantity_delta,quantity_after,operator_id,created_at) VALUES (${cid},'SORTIE',-1,-1,1,datetime('now'))`));
});

test("FK: equipment with unknown category refusé", () => {
  expectThrow(() => d.exec("INSERT INTO equipments (reference,name,category_id,created_at,updated_at) VALUES ('E9','X',9999,datetime('now'),datetime('now'))"));
});

// additional distinct constraint tests
test("assignment: objet déjà affecté actif refusé", () => {
  expectThrow(() => d.exec("INSERT INTO assignments (reference,equipment_id,beneficiary_member_id,assigned_at,created_by) VALUES ('ASG2',1,1,datetime('now'),1)"));
});
// That insert should have failed; if reached, force failure
// Redo properly:

test("kit_model: (code,version) unique", () => {
  expectThrow(() => d.exec("INSERT INTO kit_models (code,name,version,created_at,updated_at) VALUES ('KM','Model2',1,datetime('now'),datetime('now'))"));
});

test("serial: unique partiel", () => {
  d.exec("INSERT INTO equipments (reference,name,category_id,serial,created_at,updated_at) VALUES ('E3','Eq3',1,'SN1',datetime('now'),datetime('now'))");
  expectThrow(() => d.exec("INSERT INTO equipments (reference,name,category_id,serial,created_at,updated_at) VALUES ('E4','Eq4',1,'SN1',datetime('now'),datetime('now'))"));
});

test("role_permissions: can_write=1 sans can_read=1 refusé", () => {
  expectThrow(() => d.exec("INSERT INTO role_permissions (role_id,module,can_read,can_write) VALUES (1,'X',0,1)"));
});

test("users: username unique insensible à la casse", () => {
  expectThrow(() => d.exec("INSERT INTO users (username,password_hash,role_id,created_at,updated_at) VALUES ('ADMIN','x',1,datetime('now'),datetime('now'))"));
});

test("returns: CLOTURE sans closed_at refusé", () => {
  expectThrow(() => d.exec(`INSERT INTO returns (reference,assignment_id,equipment_id,returned_at,status,created_by) VALUES ('RET2',${asgId},1,datetime('now'),'CLOTURE',1)`));
});

test("inventories: CLOTURE sans closed_at refusé", () => {
  expectThrow(() => d.exec("INSERT INTO inventories (reference,perimeter_location_id,status,started_at,responsible_id,created_at) VALUES ('INV1',1,'CLOTURE',datetime('now'),1,datetime('now'))"));
});

test("kit_consumable_links: kit_model XOR kit", () => {
  expectThrow(() => d.exec("INSERT INTO kit_consumable_links (consumable_id,quantity) VALUES (1,1)"));
});

test("manifests: equipment XOR kit", () => {
  expectThrow(() => d.exec("INSERT INTO manifests (number,destination_location_id,created_at,created_by) VALUES ('M2',1,datetime('now'),1)"));
});

test("assignments: status CLOTUREE sans closed_at refusé", () => {
  // need a closed assignment attempt; equipment 2 not assigned; use ASG1 update
  expectThrow(() => d.exec("UPDATE assignments SET status='CLOTUREE' WHERE reference='ASG1'"));
});

const out = { pass, fail, total: pass+fail, results };
const resDir = path.join(os.tmpdir(), "recipe");
fs.mkdirSync(resDir, { recursive: true });
fs.writeFileSync(path.join(resDir, "schema_test_results.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ pass, fail, total: pass+fail }));
d.close();
