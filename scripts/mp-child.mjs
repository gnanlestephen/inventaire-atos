import fs from "node:fs";
import path from "node:path";
import { initDb, closeDb } from "../src/backend/db.mjs";

const dbPath = process.argv[2];
const scenario = process.argv[3];
const procId = process.argv[4];
const barrierDir = process.argv[5];
const paramsFile = process.argv[6];

if (!dbPath || !scenario || !procId || !barrierDir || !paramsFile) {
  console.error("usage: mp-child.mjs <dbPath> <scenario> <procId> <barrierDir> <paramsFile>");
  process.exit(2);
}

const params = JSON.parse(fs.readFileSync(paramsFile, "utf8"));
initDb(dbPath);

const manifests = await import("../src/backend/manifests.mjs");

const readyFile = path.join(barrierDir, `ready-${procId}`);
const goFile = path.join(barrierDir, "go");
const resultFile = path.join(barrierDir, `result-${procId}.json`);

fs.writeFileSync(readyFile, String(Date.now()));

// wait for go
const startWait = Date.now();
while (!fs.existsSync(goFile)) {
  if (Date.now() - startWait > 30000) {
    fs.writeFileSync(resultFile, JSON.stringify({ procId, error: "timeout waiting for go" }));
    closeDb();
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 10));
}

let result;
const t0 = Date.now();
try {
  if (scenario === "seal") {
    const row = manifests.sealManifest(params.manifestId, { seal_number: params.sealNumber }, params.actorId);
    result = { procId, ok: true, status: "OK", manifestStatus: row.status, sealNumber: row.seal_number, ms: Date.now() - t0 };
  } else if (scenario === "departure") {
    const row = manifests.declareDeparture(params.manifestId, { seal_number: params.sealNumber, departed_at: params.departedAt }, params.actorId);
    result = { procId, ok: true, status: "OK", manifestStatus: row.status, ms: Date.now() - t0 };
  } else if (scenario === "reception") {
    const row = manifests.recordReception(params.manifestId, {
      type: params.type,
      location_id: params.locationId,
      lines: params.lines,
      received_at: params.receivedAt,
    }, params.actorId);
    result = { procId, ok: true, status: "OK", manifestStatus: row.status, receptionCount: row.receptions?.length, ms: Date.now() - t0 };
  } else if (scenario === "confirm") {
    const row = manifests.recordReception(params.manifestId, {
      type: "RECU",
      parent_reception_id: params.parentReceptionId,
      location_id: params.locationId,
      lines: params.lines,
      received_at: params.receivedAt,
    }, params.actorId);
    result = { procId, ok: true, status: "OK", manifestStatus: row.status, receptionCount: row.receptions?.length, ms: Date.now() - t0 };
  } else if (scenario === "exclusion") {
    const row = manifests.addExclusion(params.manifestId, { equipment_id: params.equipmentId, reason: params.reason }, params.actorId);
    result = { procId, ok: true, status: "OK", exclusionCount: row.exclusions?.length, ms: Date.now() - t0 };
  } else {
    result = { procId, ok: false, status: "UNKNOWN_SCENARIO", scenario };
  }
} catch (e) {
  result = { procId, ok: false, status: "ERROR", message: e?.message ?? String(e), code: e?.code, ms: Date.now() - t0 };
}

fs.writeFileSync(resultFile, JSON.stringify(result));
closeDb();
process.exit(0);