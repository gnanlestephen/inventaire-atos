/**
 * B3.5.1 — Campagne de concurrence multi-processus (2 processus Node indépendants).
 * Base SQLite de recette isolée uniquement. Ne touche jamais .data/inventaire.db.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const projectRoot = process.cwd();
const dbFile = path.join(os.tmpdir(), `inventaire-b3-5-mp-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { initDb, closeDb, applyTargetSchema, getDb, dbAll, dbGet } = await import("../src/backend/db.mjs");
const { seedRolesAndPermissions } = await import("../src/backend/roles.mjs");
const { createUser } = await import("../src/backend/sessions.mjs");
const assignments = await import("../src/backend/assignments.mjs");
const returns = await import("../src/backend/returns.mjs");
const maintenance = await import("../src/backend/maintenance.mjs");
const inventories = await import("../src/backend/inventories.mjs");

const now = () => new Date().toISOString();
const report = [];

function destroyDb() {
  closeDb();
  for (const s of ["", "-wal", "-shm"]) { try { fs.rmSync(dbFile + s, { force: true }); } catch {} }
}

function openDb() {
  process.env.INVENTORY_B3_DB = dbFile;
  initDb(dbFile);
}

function setupBase() {
  openDb();
  applyTargetSchema();
  seedRolesAndPermissions();
  createUser({ username: "admin", password: "mot-de-passe-test", displayName: "Admin", roleId: getDb().prepare("select id from roles where code='ADMINISTRATEUR'").get().id });
  const t = now();
  getDb().prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC1','Stock A','','STOCK',1,?,?)").run(t, t);
  getDb().prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC2','Site B','','STOCK',1,?,?)").run(t, t);
  getDb().prepare("insert into categories (code, name, is_active, created_at, updated_at) values ('CAT1','Instruments',1,?,?)").run(t, t);
  getDb().prepare("insert into members (code, first_name, last_name, function, phone, status, created_at, updated_at) values ('MEM1','Ada','Lovelace','','','ACTIF',?,?)").run(t, t);
  const loc1 = dbGet("select id from locations where code='LOC1'").id;
  const loc2 = dbGet("select id from locations where code='LOC2'").id;
  const cat = dbGet("select id from categories where code='CAT1'").id;
  const member = dbGet("select id from members where code='MEM1'").id;
  const eq = getDb().prepare("insert into equipments (reference, name, category_id, location_id, presence, etat_physique, statut_gestion, created_at, updated_at) values ('EQ-MP-1','Equipement MP',?,?,'PRESENT','BON','DISPONIBLE',?,?)").run(cat, loc1, t, t);
  return { loc1, loc2, cat, member, equipmentId: Number(eq.lastInsertRowid), actorId: 1 };
}

function setupAssignment() {
  const base = setupBase();
  const asg = assignments.createAssignment({ equipment_id: base.equipmentId, beneficiary_member_id: base.member }, 1);
  return { ...base, assignmentId: asg.id };
}

function setupReturnLine() {
  const ctx = setupAssignment();
  const ret = returns.createReturn({ assignment_id: ctx.assignmentId, location_id: ctx.loc1 }, 1);
  returns.addReturnLine(ret.id, { equipment_id: ctx.equipmentId, constat: "ABSENT" }, 1);
  const line = dbGet("select id from return_lines where return_id=? and equipment_id=?", ret.id, ctx.equipmentId);
  return { ...ctx, returnId: ret.id, returnLineId: line.id };
}

async function runTwo(scenarioA, paramsA, scenarioB, paramsB) {
  const barrierDir = fs.mkdtempSync(path.join(os.tmpdir(), "b35mp-"));
  const pA = path.join(barrierDir, "params-a.json");
  const pB = path.join(barrierDir, "params-b.json");
  fs.writeFileSync(pA, JSON.stringify(paramsA));
  fs.writeFileSync(pB, JSON.stringify(paramsB));
  const spawnChild = (scenario, procId, paramsFile) => spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-b35-child.mjs", dbFile, scenario, procId, barrierDir, paramsFile], { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] });
  const childA = spawnChild(scenarioA, "A", pA);
  const childB = spawnChild(scenarioB, "B", pB);
  let errA = "", errB = "";
  childA.stderr.on("data", (d) => errA += d);
  childB.stderr.on("data", (d) => errB += d);
  const start = Date.now();
  while (!(fs.existsSync(path.join(barrierDir, "ready-A")) && fs.existsSync(path.join(barrierDir, "ready-B")))) {
    if (Date.now() - start > 15000) throw new Error(`children not ready: A=${errA.slice(-500)} B=${errB.slice(-500)}`);
    await new Promise((r) => setTimeout(r, 10));
  }
  fs.writeFileSync(path.join(barrierDir, "go"), "1");
  return Promise.all([
    new Promise((resolve) => childA.on("close", resolve)),
    new Promise((resolve) => childB.on("close", resolve)),
  ]).then(([codeA, codeB]) => {
    const rA = JSON.parse(fs.readFileSync(path.join(barrierDir, "result-A.json"), "utf8"));
    const rB = JSON.parse(fs.readFileSync(path.join(barrierDir, "result-B.json"), "utf8"));
    return { rA, rB, codeA, codeB, errA, errB };
  });
}

function integrity() {
  return { integrity: dbAll("PRAGMA integrity_check"), fk: dbAll("PRAGMA foreign_key_check") };
}

async function runScenario(name, runs, setup, scenarioA, paramsA, scenarioB, paramsB, verify) {
  let okCount = 0;
  for (let i = 0; i < runs; i++) {
    destroyDb();
    const ctx = setup();
    closeDb();
    const out = await runTwo(scenarioA, typeof paramsA === "function" ? paramsA(ctx) : paramsA, scenarioB, typeof paramsB === "function" ? paramsB(ctx) : paramsB);
    openDb();
    const state = verify(ctx, out);
    report.push({ scenario: name, run: i + 1, results: { A: out.rA, B: out.rB }, state, errors: { A: out.errA.slice(-500), B: out.errB.slice(-500) } });
    if (state.ok) okCount += 1;
    closeDb();
  }
  return { name, runs, okCount };
}

const summaries = [];

summaries.push(await runScenario(
  "return_same_component",
  5,
  setupAssignment,
  "return_same_component",
  (ctx) => ({ assignmentId: ctx.assignmentId, equipmentId: ctx.equipmentId, locationId: ctx.loc1, actorId: 1 }),
  "return_same_component",
  (ctx) => ({ assignmentId: ctx.assignmentId, equipmentId: ctx.equipmentId, locationId: ctx.loc1, actorId: 1 }),
  (ctx, out) => {
    const lines = dbGet("select count(*) n from return_lines where equipment_id=?", ctx.equipmentId).n;
    const openReturns = dbGet("select count(*) n from returns where assignment_id=? and status<>'CLOTURE'", ctx.assignmentId).n;
    const audit = dbGet("select count(*) n from audit_log where module='returns' and action='add_line' and entity_id=?", ctx.equipmentId).n;
    const int = integrity();
    const exactlyOne = (out.rA.ok !== out.rB.ok);
    const ok = exactlyOne && lines === 1 && audit === 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, lines, openReturns, audit, ...int };
  }
));

summaries.push(await runScenario(
  "resolution_same_constat",
  5,
  setupReturnLine,
  "resolution_same_constat",
  (ctx) => ({ equipmentId: ctx.equipmentId, returnLineId: ctx.returnLineId, actorId: 1 }),
  "resolution_same_constat",
  (ctx) => ({ equipmentId: ctx.equipmentId, returnLineId: ctx.returnLineId, actorId: 1 }),
  (ctx, out) => {
    const terminal = dbGet("select count(*) n from component_resolutions where retour_composant_origine_id=? and status='RESOLU'", ctx.returnLineId).n;
    const total = dbGet("select count(*) n from component_resolutions where retour_composant_origine_id=?", ctx.returnLineId).n;
    const audit = dbGet("select count(*) n from audit_log where module='resolutions' and action='create'").n;
    const int = integrity();
    const ok = (out.rA.ok !== out.rB.ok) && terminal === 1 && total === 1 && audit >= 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, terminal, total, audit, ...int };
  }
));

summaries.push(await runScenario(
  "dispute_same_equipment",
  5,
  setupReturnLine,
  "dispute_same_equipment",
  (ctx) => ({ equipmentId: ctx.equipmentId, returnLineId: ctx.returnLineId, actorId: 1 }),
  "dispute_same_equipment",
  (ctx) => ({ equipmentId: ctx.equipmentId, returnLineId: ctx.returnLineId, actorId: 1 }),
  (ctx, out) => {
    const open = dbGet("select count(*) n from disputes where equipment_id=? and status<>'CLOTURE'", ctx.equipmentId).n;
    const events = dbGet("select count(*) n from dispute_events").n;
    const int = integrity();
    const ok = (out.rA.ok !== out.rB.ok) && open === 1 && events === 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, open, events, ...int };
  }
));

function setupMaintenanceOpen() {
  const base = setupBase();
  const order = maintenance.createMaintenanceOrder({ equipment_id: base.equipmentId, intervention_type: "Révision" }, 1);
  return { ...base, orderId: order.id };
}
function setupMaintenanceStarted() {
  const ctx = setupMaintenanceOpen();
  maintenance.startMaintenance(ctx.orderId, 1);
  return ctx;
}
function setupMaintenanceVerified() {
  const ctx = setupMaintenanceStarted();
  maintenance.returnMaintenance(ctx.orderId, 1);
  maintenance.verifyMaintenance(ctx.orderId, { etat_physique: "BON", note: "concurrence" }, 1);
  return ctx;
}

summaries.push(await runScenario(
  "maintenance_start",
  5,
  setupMaintenanceOpen,
  "maintenance_start",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  "maintenance_start",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  (ctx, out) => {
    const order = dbGet("select * from maintenance_orders where id=?", ctx.orderId);
    const moves = dbGet("select count(*) n from asset_movements where maintenance_id=? and type='TRANSFERT_MAINTENANCE'", ctx.orderId).n;
    const int = integrity();
    const ok = (out.rA.ok !== out.rB.ok) && order.status === "EN_COURS" && moves === 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, status: order.status, moves, ...int };
  }
));

summaries.push(await runScenario(
  "maintenance_return",
  5,
  setupMaintenanceStarted,
  "maintenance_return",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  "maintenance_return",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  (ctx, out) => {
    const order = dbGet("select * from maintenance_orders where id=?", ctx.orderId);
    const moves = dbGet("select count(*) n from asset_movements where maintenance_id=? and type='RETOUR_MAINTENANCE'", ctx.orderId).n;
    const int = integrity();
    const ok = (out.rA.ok !== out.rB.ok) && order.returned_at !== null && moves === 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, returnedAt: order.returned_at, moves, ...int };
  }
));

summaries.push(await runScenario(
  "maintenance_close",
  5,
  setupMaintenanceVerified,
  "maintenance_close",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  "maintenance_close",
  (ctx) => ({ orderId: ctx.orderId, actorId: 1 }),
  (ctx, out) => {
    const order = dbGet("select * from maintenance_orders where id=?", ctx.orderId);
    const eq = dbGet("select * from equipments where id=?", ctx.equipmentId);
    const int = integrity();
    const ok = (out.rA.ok !== out.rB.ok) && order.status === "CLOTURE" && order.closed_at !== null && eq.statut_gestion === "DISPONIBLE" && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, status: order.status, equipmentStatus: eq.statut_gestion, ...int };
  }
));

function setupInventory() {
  const base = setupBase();
  const inv = inventories.createInventory({ perimeter_location_id: base.loc1, responsible_id: 1 }, 1);
  return { ...base, inventoryId: inv.id };
}

function setupInventoryWithLine() {
  const ctx = setupInventory();
  inventories.addInventoryLine(ctx.inventoryId, { equipment_id: ctx.equipmentId, constat: "TROUVE" }, 1);
  const line = dbGet("select id from inventory_lines where inventory_id=? and equipment_id=?", ctx.inventoryId, ctx.equipmentId);
  return { ...ctx, lineId: line.id };
}

summaries.push(await runScenario(
  "inventory_line_vs_close",
  5,
  setupInventory,
  "inventory_line",
  (ctx) => ({ inventoryId: ctx.inventoryId, equipmentId: ctx.equipmentId, actorId: 1 }),
  "inventory_close",
  (ctx) => ({ inventoryId: ctx.inventoryId, actorId: 1 }),
  (ctx, out) => {
    const inv = dbGet("select * from inventories where id=?", ctx.inventoryId);
    const lines = dbGet("select count(*) n from inventory_lines where inventory_id=?", ctx.inventoryId).n;
    const audit = dbGet("select count(*) n from audit_log where module='inventories'").n;
    const int = integrity();
    // A line is allowed only if it committed before close; T-19 blocks after close.
    // Both outcomes are valid: close-wins => 0 lines, line-wins => 1 line and close.
    const coherent = (out.rA.ok && out.rB.ok && lines === 1 && inv.status === "CLOTURE")
      || (!out.rA.ok && out.rB.ok && lines === 0 && inv.status === "CLOTURE")
      || (out.rA.ok && !out.rB.ok && lines === 1 && inv.status === "EN_COURS");
    const ok = coherent && audit >= 1 && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, lines, status: inv.status, audit, ...int };
  }
));

summaries.push(await runScenario(
  "inventory_update_vs_close",
  5,
  setupInventoryWithLine,
  "inventory_update",
  (ctx) => ({ inventoryId: ctx.inventoryId, lineId: ctx.lineId, observedLocationId: ctx.loc2, actorId: 1 }),
  "inventory_close",
  (ctx) => ({ inventoryId: ctx.inventoryId, actorId: 1 }),
  (ctx, out) => {
    const inv = dbGet("select * from inventories where id=?", ctx.inventoryId);
    const line = dbGet("select * from inventory_lines where id=?", ctx.lineId);
    const int = integrity();
    // update-then-close: ECART_LOCALISATION; close-then-update: update refused, TROUVE remains.
    const coherent = out.rB.ok && inv.status === "CLOTURE" && (
      (out.rA.ok && line.constat === "ECART_LOCALISATION") ||
      (!out.rA.ok && line.constat === "TROUVE")
    );
    const ok = coherent && int.integrity?.[0]?.integrity_check === "ok" && int.fk.length === 0;
    return { ok, status: inv.status, constat: line.constat, ...int };
  }
));

const reportFile = path.join(os.tmpdir(), "b3-5-mp-report.json");
fs.writeFileSync(reportFile, JSON.stringify({ summaries, report }, null, 2));
console.log(JSON.stringify(summaries, null, 2));
console.log("report saved to", reportFile);
destroyDb();
