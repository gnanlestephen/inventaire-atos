import fs from "node:fs";
import path from "node:path";
import { initDb, closeDb } from "../src/backend/db.mjs";

const [dbPath, scenario, procId, barrierDir, paramsFile] = process.argv.slice(2);
if (!dbPath || !scenario || !procId || !barrierDir || !paramsFile) {
  console.error("usage: mp-b35-child.mjs <dbPath> <scenario> <procId> <barrierDir> <paramsFile>");
  process.exit(2);
}
const params = JSON.parse(fs.readFileSync(paramsFile, "utf8"));
// PRAGMA journal_mode=WAL can return SQLITE_BUSY while the other child is opening.
// Retry briefly; this is connection setup, not a business retry.
for (let attempt = 0; ; attempt += 1) {
  try { initDb(dbPath); break; }
  catch (e) {
    if (attempt >= 100 || !/database is locked/i.test(String(e?.message ?? e))) throw e;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const returns = await import("../src/backend/returns.mjs");
const resolutions = await import("../src/backend/resolutions.mjs");
const disputes = await import("../src/backend/disputes.mjs");
const maintenance = await import("../src/backend/maintenance.mjs");
const inventories = await import("../src/backend/inventories.mjs");

const readyFile = path.join(barrierDir, `ready-${procId}`);
const goFile = path.join(barrierDir, "go");
const resultFile = path.join(barrierDir, `result-${procId}.json`);
fs.writeFileSync(readyFile, String(Date.now()));
const startWait = Date.now();
while (!fs.existsSync(goFile)) {
  if (Date.now() - startWait > 30000) {
    fs.writeFileSync(resultFile, JSON.stringify({ procId, ok: false, status: "TIMEOUT" }));
    closeDb();
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 10));
}

const t0 = Date.now();
let result;
try {
  if (scenario === "return_same_component") {
    const ret = returns.createReturn({ assignment_id: params.assignmentId, location_id: params.locationId }, params.actorId);
    const updated = returns.addReturnLine(ret.id, { equipment_id: params.equipmentId, constat: "ABSENT" }, params.actorId);
    result = { procId, ok: true, status: "OK", returnId: ret.id, lineCount: updated.lines.length, ms: Date.now() - t0 };
  } else if (scenario === "resolution_same_constat") {
    const row = resolutions.createResolution({
      equipment_id: params.equipmentId,
      return_line_id: params.returnLineId,
      resolution_type: "REGULARISATION",
      justification: "justification concurrente détaillée",
      status: "RESOLU",
    }, params.actorId);
    result = { procId, ok: true, status: "OK", resolutionId: row.id, resolved: row.status, ms: Date.now() - t0 };
  } else if (scenario === "dispute_same_equipment") {
    const row = disputes.createDispute({
      equipment_id: params.equipmentId,
      return_line_id: params.returnLineId,
      constat: "ABSENT",
      comment: "concurrence",
    }, params.actorId);
    result = { procId, ok: true, status: "OK", disputeId: row.id, ms: Date.now() - t0 };
  } else if (scenario === "maintenance_start") {
    const row = maintenance.startMaintenance(params.orderId, params.actorId);
    result = { procId, ok: true, status: "OK", orderStatus: row.status, ms: Date.now() - t0 };
  } else if (scenario === "maintenance_return") {
    const row = maintenance.returnMaintenance(params.orderId, params.actorId);
    result = { procId, ok: true, status: "OK", returnedAt: row.returned_at, ms: Date.now() - t0 };
  } else if (scenario === "maintenance_close") {
    const row = maintenance.closeMaintenance(params.orderId, {}, params.actorId);
    result = { procId, ok: true, status: "OK", orderStatus: row.status, ms: Date.now() - t0 };
  } else if (scenario === "inventory_line") {
    const row = inventories.addInventoryLine(params.inventoryId, { equipment_id: params.equipmentId, constat: "TROUVE" }, params.actorId);
    result = { procId, ok: true, status: "OK", lineCount: row.lines.length, ms: Date.now() - t0 };
  } else if (scenario === "inventory_update") {
    const row = inventories.updateInventoryLine(params.inventoryId, params.lineId, { constat: "ECART_LOCALISATION", observed_location_id: params.observedLocationId }, params.actorId);
    result = { procId, ok: true, status: "OK", lineCount: row.lines.length, ms: Date.now() - t0 };
  } else if (scenario === "inventory_close") {
    const row = inventories.closeInventory(params.inventoryId, {}, params.actorId);
    result = { procId, ok: true, status: "OK", inventoryStatus: row.status, ms: Date.now() - t0 };
  } else {
    result = { procId, ok: false, status: "UNKNOWN_SCENARIO", scenario };
  }
} catch (e) {
  result = { procId, ok: false, status: "ERROR", code: e?.code, message: e?.message ?? String(e), details: e?.details, ms: Date.now() - t0 };
}
fs.writeFileSync(resultFile, JSON.stringify(result));
closeDb();
process.exit(0);
