import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dir = path.join(os.tmpdir(), "recipe");
fs.mkdirSync(dir, { recursive: true });
const dbFile = path.join(dir, "recipe2.db");
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}

const { DatabaseSync } = await import("node:sqlite");
const d = new DatabaseSync(dbFile);
d.exec("PRAGMA foreign_keys=ON;");
const sql = fs.readFileSync("docs/architecture/schema.cible.proposition.sql", "utf8");
d.exec(sql);

function tryRun(sql) {
  try { d.exec(sql); return { ok: true }; }
  catch (e) { return { ok: false, err: String(e.message||e) }; }
}
function scalar(sql) { return d.prepare(sql).get(); }

d.exec("INSERT INTO categories (code,name,created_at,updated_at) VALUES ('CAT','Catégorie',datetime('now'),datetime('now'))");
d.exec("INSERT INTO locations (code,name,created_at,updated_at) VALUES ('LOC','Lieu',datetime('now'),datetime('now'))");
d.exec("INSERT INTO roles (code,label) VALUES ('ADMINISTRATEUR','Admin')");
d.exec("INSERT INTO roles (code,label) VALUES ('LECTEUR','Lecteur')");
d.exec("INSERT INTO users (username,password_hash,role_id,created_at,updated_at) VALUES ('admin','x',1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO users (username,password_hash,role_id,created_at,updated_at) VALUES ('admin2','x',1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO kit_models (code,name,created_at,updated_at) VALUES ('KM','Modèle',datetime('now'),datetime('now'))");
d.exec("INSERT INTO kit_model_lines (kit_model_id,category_id,label) VALUES (1,1,'Ligne')");
d.exec("INSERT INTO kits (reference,name,kit_model_id,location_id,created_at,updated_at) VALUES ('K1','Kit1',1,1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO equipments (reference,name,category_id,location_id,created_at,updated_at) VALUES ('E1','Eq1',1,1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO equipments (reference,name,category_id,location_id,created_at,updated_at) VALUES ('E2','Eq2',1,1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO kit_equipments (kit_id,equipment_id,attached_at) VALUES (1,1,datetime('now'))");
d.exec("INSERT INTO members (code,first_name,last_name,created_at,updated_at) VALUES ('M1','Jean','Dupont',datetime('now'),datetime('now'))");
d.exec("INSERT INTO assignments (reference,equipment_id,beneficiary_member_id,assigned_at,created_by) VALUES ('ASG1',1,1,datetime('now'),1)");
d.exec("INSERT INTO manifests (number,equipment_id,origin_location_id,destination_location_id,created_at,created_by) VALUES ('MAN1',1,1,1,datetime('now'),1)");
d.exec("INSERT INTO manifest_lines (manifest_id,equipment_id,included) VALUES (1,1,1)");
d.exec("INSERT INTO manifest_lines (manifest_id,equipment_id,included) VALUES (1,2,1)");
d.exec("INSERT INTO manifest_exclusions (reference,manifest_id,equipment_id,reason,decided_by,decided_at) VALUES ('EXC1',1,2,'motif',1,datetime('now'))");
d.exec("INSERT INTO consumables (reference,name,quantity,min_quantity,location_id,created_at,updated_at) VALUES ('C1','Conso',10,2,1,datetime('now'),datetime('now'))");
d.exec("INSERT INTO inventories (reference,perimeter_location_id,status,started_at,responsible_id,created_at) VALUES ('INV1',1,'EN_COURS',datetime('now'),1,datetime('now'))");
d.exec("INSERT INTO inventory_lines (inventory_id,equipment_id,constat,observed_at) VALUES (1,1,'TROUVE',datetime('now'))");
d.exec("INSERT INTO maintenance_orders (reference,equipment_id,intervention_type,opened_at,created_by) VALUES ('MO1',1,'PREV',datetime('now'),1)");
d.exec("INSERT INTO returns (reference,assignment_id,equipment_id,returned_at,created_by) VALUES ('RET1',1,1,datetime('now'),1)");
d.exec("INSERT INTO return_lines (return_id,equipment_id,constat) VALUES (1,1,'ABSENT')");
d.exec("INSERT INTO disputes (reference,equipment_id,retour_composant_origine_id,constat,opened_at,opened_by) VALUES ('DISP1',1,1,'ABSENT',datetime('now'),1)");
d.exec("INSERT INTO audit_log (occurred_at,module,action,entity_type) VALUES (datetime('now'),'test','act','x')");
d.exec("INSERT INTO asset_movements (reference,type,equipment_id,occurred_at,recorded_at,recorded_by) VALUES ('MV1','ENTREE',1,datetime('now'),datetime('now'),1)");
d.exec("INSERT INTO component_resolutions (reference,retour_composant_origine_id,equipment_id,resolution_type,justification,decided_by,decided_at) VALUES ('RES1',1,1,'REGULARISATION','justification suffisante',1,datetime('now'))");

const views = ["v_equipment_overview","v_kit_composition","v_kit_completeness","v_active_assignments","v_manifest_summary","v_reception_summary","v_return_progress","v_open_disputes","v_stock_alerts","v_inventory_summary","v_maintenance_open","v_dashboard_kpis","v_audit_recent","v_equipment_history","v_reception_line_detail","v_resolution_pending"];
const viewResults = [];
for (const v of views) {
  try {
    const rows = d.prepare(`SELECT * FROM ${v}`).all();
    viewResults.push({ view: v, ok: true, rows: rows.length });
  } catch (e) {
    viewResults.push({ view: v, ok: false, err: String(e.message||e) });
  }
}

const scen = [];
function record(id, expected, actualOk, note) {
  scen.push({ id, expected, actual: actualOk ? "PASS" : "FAIL", note: note||"", ok: (expected==="refus") ? !actualOk : actualOk });
}

// S-01
d.exec("INSERT INTO manifests (number,equipment_id,origin_location_id,destination_location_id,created_at,created_by) VALUES ('MANE',1,1,1,datetime('now'),1)");
record("S-01", "refus", tryRun("UPDATE manifests SET status='SCELLE', seal_number='S1', sealed_at=datetime('now'), sealed_by=1 WHERE number='MANE'").ok, "");

// S-02: exclusion EN_ATTENTE -> refuse scellage
record("S-02", "refus", tryRun("UPDATE manifests SET status='SCELLE', seal_number='S2', sealed_at=datetime('now'), sealed_by=1 WHERE number='MAN1'").ok, "");

// Validate exclusion then seal (should succeed)
d.exec("UPDATE manifest_exclusions SET status='VALIDEE', validated_by=1, validated_at=datetime('now') WHERE reference='EXC1'");
const sealOk = tryRun("UPDATE manifests SET status='SCELLE', seal_number='S2', sealed_at=datetime('now'), sealed_by=1 WHERE number='MAN1'");
record("S-02b", "succès", sealOk.ok, sealOk.err||"");

// S-03
record("S-03", "refus", tryRun("INSERT INTO manifest_lines (manifest_id,equipment_id) VALUES (1,2)").ok, "");

// S-04
d.exec("INSERT INTO manifests (number,equipment_id,origin_location_id,destination_location_id,created_at,created_by) VALUES ('MANB',1,1,1,datetime('now'),1)");
record("S-04", "refus", tryRun("INSERT INTO departures (reference,manifest_id,departed_at,declared_by,seal_number) VALUES ('DEPB',3,datetime('now'),1,'X')").ok, "");

// S-05
record("S-05", "refus", tryRun("INSERT INTO receptions (reference,manifest_id,departure_id,type,received_at,agent_id,created_at) VALUES ('RECE',1,999,'RECU',datetime('now'),1,datetime('now'))").ok, "");

// S-07
d.exec("INSERT INTO departures (reference,manifest_id,departed_at,declared_by,seal_number,created_at) VALUES ('DEP1',1,datetime('now'),1,'S2',datetime('now'))");
d.exec("INSERT INTO receptions (reference,manifest_id,departure_id,type,received_at,agent_id,created_at) VALUES ('RECV',1,1,'RECU',datetime('now'),1,datetime('now'))");
record("S-07", "refus", tryRun("UPDATE receptions SET type='REFUSE' WHERE reference='RECV'").ok, "");

// S-08
const r8 = tryRun("UPDATE returns SET status='CLOTURE', closed_at=datetime('now') WHERE reference='RET1'");
record("S-08", "refus", r8.ok, r8.err||"");

// S-11
record("S-11", "refus", tryRun("UPDATE disputes SET status='CLOTURE', closed_at=datetime('now'), closed_by=1 WHERE reference='DISP1'").ok, "");

// S-12
d.exec("UPDATE users SET status='INACTIF' WHERE username='admin2'");
record("S-12", "refus", tryRun("UPDATE users SET status='INACTIF' WHERE username='admin'").ok, "");
d.exec("UPDATE users SET status='ACTIF' WHERE username='admin2'");

// S-16
record("S-16", "refus", tryRun("UPDATE equipments SET presence='PERDU', statut_gestion='DISPONIBLE' WHERE reference='E1'").ok, "");

// S-17
record("S-17", "refus", tryRun("INSERT INTO consumable_movements (consumable_id,type,quantity_delta,quantity_after,operator_id,created_at) VALUES (1,'ENTREE',5,999,1,datetime('now'))").ok, "");

// S-18
record("S-18", "refus", tryRun("UPDATE audit_log SET actor_id=2 WHERE id=1").ok, "");

const out = { views: viewResults, viewsOk: viewResults.every(v=>v.ok), scenarios: scen, scenariosOk: scen.every(s=>s.ok) };
const resDir = path.join(os.tmpdir(), "recipe");
fs.writeFileSync(path.join(resDir, "views_scenarios_results.json"), JSON.stringify(out, null, 2));
console.log("VIEWS_OK:", out.viewsOk);
console.log("SCENARIOS_OK:", out.scenariosOk);
for (const s of scen) console.log(s.id, s.ok?"OK":"FAIL", s.actual, s.note||"");
d.close();
