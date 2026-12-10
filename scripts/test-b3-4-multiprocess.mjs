/**
 * B3.4.1 — Tests de concurrence multi-processus (2+ processus Node indépendants).
 * Base SQLite de recette isolée uniquement. N'écrit pas sur .data/inventaire.db.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const projectRoot = process.cwd();
const dbFile = path.join(os.tmpdir(), `inventaire-b3-4-mp-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const { initDb, closeDb, applyTargetSchema, getDb } = await import("../src/backend/db.mjs");
const { seedRolesAndPermissions } = await import("../src/backend/roles.mjs");
const { createUser } = await import("../src/backend/sessions.mjs");

function setupDb() {
  initDb(dbFile);
  applyTargetSchema();
  seedRolesAndPermissions();
  // minimal users
  createUser({ username: "admin", password: "mot-de-passe-test", displayName: "Admin", roleId: getDb().prepare("select id from roles where code='ADMINISTRATEUR'").get().id });
  // seed data
  const now = new Date().toISOString();
  const insLoc = getDb().prepare("insert into locations (name, kind, note, created_at, updated_at) values (?, 'STOCK', '', ?, ?)");
  insLoc.run("Stock A", now, now);
  insLoc.run("Site B", now, now);
  const insCat = getDb().prepare("insert into categories (name, active, created_at, updated_at) values ('Instruments', 1, ?, ?)");
  insCat.run(now, now);
  const catId = getDb().prepare("select id from categories").get().id;
  const loc1 = getDb().prepare("select id from locations where name='Stock A'").get().id;
  const loc2 = getDb().prepare("select id from locations where name='Site B'").get().id;
  // equipment
  for (let i = 1; i <= 10; i++) {
    getDb().prepare("insert into equipments (reference, name, category_id, location_id, presence, etat_physique, statut_gestion, created_at, updated_at) values (?, ?, ?, ?, 'PRESENT', 'BON', 'DISPONIBLE', ?, ?)")
      .run(`EQ-${i}`, `Equipement ${i}`, catId, loc1, now, now);
  }
  // counter seed for references (best effort)
  try { getDb().prepare("insert into reference_counters(domain, current_value) values('manifest',0),('exclusion',0),('departure',0),('movement',0),('reception',0)").run(); } catch {}
  return { catId, loc1, loc2 };
}

closeDb();

function resetDb() {
  // recreate file
  for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}
  process.env.INVENTORY_B3_DB = dbFile;
  initDb(dbFile);
  applyTargetSchema();
  seedRolesAndPermissions();
  createUser({ username: "admin", password: "mot-de-passe-test", displayName: "Admin", roleId: getDb().prepare("select id from roles where code='ADMINISTRATEUR'").get().id });
  const now = new Date().toISOString();
  getDb().prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC1','Stock A','','STOCK',1,?,?)").run(now, now);
  getDb().prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC2','Site B','','STOCK',1,?,?)").run(now, now);
  getDb().prepare("insert into categories (code, name, is_active, created_at, updated_at) values ('CAT1','Instruments',1,?,?)").run(now, now);
  const catId = getDb().prepare("select id from categories").get().id;
  const loc1 = getDb().prepare("select id from locations where name='Stock A'").get().id;
  const loc2 = getDb().prepare("select id from locations where name='Site B'").get().id;
  for (let i = 1; i <= 10; i++) {
    getDb().prepare("insert into equipments (reference, name, category_id, location_id, presence, etat_physique, statut_gestion, created_at, updated_at) values (?, ?, ?, ?, 'PRESENT', 'BON', 'DISPONIBLE', ?, ?)")
      .run(`EQ-${i}`, `Equipement ${i}`, catId, loc1, now, now);
  }
  try { getDb().prepare("insert into reference_counters(domain, current_value) values('manifest',0),('exclusion',0),('departure',0),('movement',0),('reception',0)").run(); } catch {}
  return { catId, loc1, loc2 };
}

function openDb() { initDb(dbFile); }
function db() { return getDb(); }

async function runTwo(scenario, paramsA, paramsB) {
  const barrierDir = fs.mkdtempSync(path.join(os.tmpdir(), "b34mp-"));
  const pA = path.join(barrierDir, "params-a.json");
  const pB = path.join(barrierDir, "params-b.json");
  fs.writeFileSync(pA, JSON.stringify(paramsA));
  fs.writeFileSync(pB, JSON.stringify(paramsB));
  const childA = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, scenario, "A", barrierDir, pA], { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] });
  const childB = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, scenario, "B", barrierDir, pB], { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] });
  let outA="", errA="", outB="", errB="";
  childA.stdout.on("data", d=>outA+=d); childA.stderr.on("data", d=>errA+=d);
  childB.stdout.on("data", d=>outB+=d); childB.stderr.on("data", d=>errB+=d);
  // wait for both ready
  const start = Date.now();
  while (!(fs.existsSync(path.join(barrierDir, "ready-A")) && fs.existsSync(path.join(barrierDir, "ready-B")))) {
    if (Date.now() - start > 15000) throw new Error("children not ready");
    await new Promise(r=>setTimeout(r,10));
  }
  fs.writeFileSync(path.join(barrierDir, "go"), "1");
  const [codeA, codeB] = await Promise.all([
    new Promise(res => childA.on("close", res)),
    new Promise(res => childB.on("close", res)),
  ]);
  const rA = JSON.parse(fs.readFileSync(path.join(barrierDir, "result-A.json"), "utf8"));
  const rB = JSON.parse(fs.readFileSync(path.join(barrierDir, "result-B.json"), "utf8"));
  return { rA, rB, codeA, codeB, outA, errA, outB, errB, barrierDir };
}

function createManifestForEquipment(equipmentId, loc1, loc2) {
  const now = new Date().toISOString();
  db().prepare("insert into manifests (number, equipment_id, origin_location_id, destination_location_id, status, created_at, created_by) values (?,?,?,?, 'BROUILLON', ?, 1)")
    .run(`MAN-${Date.now()}-${Math.random()}`.slice(0,40), equipmentId, loc1, loc2, now);
  const m = db().prepare("select * from manifests order by id desc limit 1").get();
  db().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?, ?, 1)").run(m.id, equipmentId);
  return m;
}

function sealManifest(manifestId, seal) {
  const now = new Date().toISOString();
  db().prepare("update manifests set status='SCELLE', seal_number=?, sealed_at=?, sealed_by=1 where id=? and status='BROUILLON'").run(seal, now, manifestId);
}

function departManifest(manifestId, seal, departedAt) {
  const depRef = `DEP-${Date.now()}-${Math.random()}`.slice(0,40);
  const now = new Date().toISOString();
  db().prepare("insert into departures (reference, manifest_id, departed_at, declared_by, seal_number, status, created_at) values (?,?,?,?,?,'A_DEPART',?)")
    .run(depRef, manifestId, departedAt, 1, seal, now);
  db().prepare("update manifests set status='EN_TRANSIT' where id=?").run(manifestId);
  const lines = db().prepare("select equipment_id from manifest_lines where manifest_id=? and included=1").all(manifestId);
  for (const l of lines) {
    db().prepare("update equipments set statut_gestion='EN_TRANSIT', updated_at=? where id=?").run(now, l.equipment_id);
  }
  return db().prepare("select * from departures where manifest_id=?").get(manifestId);
}

const report = [];

async function scenarioSealSame() {
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq = db().prepare("select id from equipments where reference='EQ-1'").get().id;
    const m = createManifestForEquipment(eq, loc1, loc2);
    closeDb();
    const { rA, rB } = await runTwo("seal", { manifestId: m.id, sealNumber: "SEAL-SAME", actorId: 1 }, { manifestId: m.id, sealNumber: "SEAL-SAME", actorId: 1 });
    openDb();
    const manifest = db().prepare("select * from manifests where id=?").get(m.id);
    const sealCount = db().prepare("select count(*) as n from manifests where seal_number='SEAL-SAME'").get().n;
    const ok = manifest.status === "SCELLE" && manifest.seal_number === "SEAL-SAME" && sealCount === 1 && (rA.ok || rB.ok);
    if (ok) okCount++;
    report.push({ scenario: "seal_same", run: i+1, rA, rB, final: { status: manifest.status, seal: manifest.seal_number, sealCount } });
    closeDb();
  }
  return { name: "Scellement simultané même manifeste/même numéro", runs, okCount };
}

async function scenarioDepartureSame() {
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq = db().prepare("select id from equipments where reference='EQ-2'").get().id;
    const m = createManifestForEquipment(eq, loc1, loc2);
    sealManifest(m.id, "SEAL-D");
    const departedAt = new Date().toISOString();
    closeDb();
    const { rA, rB } = await runTwo("departure", { manifestId: m.id, sealNumber: "SEAL-D", departedAt, actorId: 1 }, { manifestId: m.id, sealNumber: "SEAL-D", departedAt, actorId: 1 });
    openDb();
    const depCount = db().prepare("select count(*) as n from departures where manifest_id=?").get(m.id).n;
    const manifest = db().prepare("select * from manifests where id=?").get(m.id);
    const mvCount = db().prepare("select count(*) as n from asset_movements where manifest_id=?").get(m.id).n;
    const ok = depCount === 1 && manifest.status === "EN_TRANSIT" && mvCount === 1 && ((rA.ok && !rB.ok) || (!rA.ok && rB.ok) || (rA.ok && rB.ok /* idempotent not implemented but should not happen; treat as fail */ ? false : false));
    // Accept: exactly one success and one error/conflict, OR both error? no.
    const ok2 = depCount === 1 && mvCount === 1 && ( (rA.ok !== rB.ok) );
    if (ok2) okCount++;
    report.push({ scenario: "departure_same", run: i+1, rA, rB, final: { depCount, manifestStatus: manifest.status, mvCount } });
    closeDb();
  }
  return { name: "Départ physique simultané même manifeste", runs, okCount };
}

async function scenarioReceptionSame() {
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq = db().prepare("select id from equipments where reference='EQ-3'").get().id;
    const m = createManifestForEquipment(eq, loc1, loc2);
    sealManifest(m.id, "SEAL-R");
    departManifest(m.id, "SEAL-R", new Date().toISOString());
    const receivedAt = new Date().toISOString();
    closeDb();
    const payload = { manifestId: m.id, type: "RECU", locationId: loc2, lines: [{ equipment_id: eq, constat: "RECU" }], receivedAt, actorId: 1 };
    const { rA, rB } = await runTwo("reception", payload, payload);
    openDb();
    const recCount = db().prepare("select count(*) as n from receptions where manifest_id=?").get(m.id).n;
    const recLines = db().prepare("select count(*) as n from reception_lines rl join receptions r on r.id=rl.reception_id where r.manifest_id=?").get(m.id).n;
    const manifest = db().prepare("select * from manifests where id=?").get(m.id);
    const ok2 = recCount === 1 && recLines === 1 && manifest.status === "RECEPTIONNE" && (rA.ok !== rB.ok);
    if (ok2) okCount++;
    report.push({ scenario: "reception_same", run: i+1, rA, rB, final: { recCount, recLines, manifestStatus: manifest.status } });
    closeDb();
  }
  return { name: "Réception concurrente même manifeste", runs, okCount };
}

async function scenarioConfirmSame() {
  // expected behavior not fully defined; we document what happens.
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq = db().prepare("select id from equipments where reference='EQ-4'").get().id;
    const m = createManifestForEquipment(eq, loc1, loc2);
    sealManifest(m.id, "SEAL-CF");
    departManifest(m.id, "SEAL-CF", new Date().toISOString());
    // first reception A_CONFIRMER
    const recRef = `REC-${Date.now()}`;
    const now = new Date().toISOString();
    db().prepare("insert into receptions (reference, manifest_id, departure_id, type, received_at, location_id, agent_id, comment, created_at) values (?,?,?,?,?,?,?,?,?)")
      .run(recRef, m.id, db().prepare("select id from departures where manifest_id=?").get(m.id).id, "A_CONFIRMER", now, loc2, 1, "", now);
    const rec = db().prepare("select * from receptions where reference=?").get(recRef);
    db().prepare("insert into reception_lines (reception_id, equipment_id, constat, comment) values (?,?, 'A_CONFIRMER','')").run(rec.id, eq);
    // manifest stays EN_TRANSIT by our service logic? but we inserted directly; keep EN_TRANSIT
    db().prepare("update manifests set status='EN_TRANSIT' where id=?").run(m.id);
    const receivedAt = new Date().toISOString();
    closeDb();
    const payload = { manifestId: m.id, parentReceptionId: rec.id, locationId: loc2, lines: [{ equipment_id: eq, constat: "RECU" }], receivedAt, actorId: 1 };
    const { rA, rB } = await runTwo("confirm", payload, payload);
    openDb();
    const recCount = db().prepare("select count(*) as n from receptions where manifest_id=?").get(m.id).n;
    const linesCount = db().prepare("select count(*) as n from reception_lines rl join receptions r on r.id=rl.reception_id where r.manifest_id=?").get(m.id).n;
    // two confirmations possible? schema doesn't block multiple receptions; business expectation unclear
    const ok2 = (recCount >= 2); // at least original + one; duplicates show issue
    // we consider "no corruption" as ok; duplicates are a finding
    const noCorruption = (rA.status !== "ERROR" || rB.status !== "ERROR" || (rA.message && !/SQL logic error/.test(rA.message)));
    if (noCorruption) okCount++;
    report.push({ scenario: "confirm_same", run: i+1, rA, rB, final: { recCount, linesCount, note: recCount > 2 ? "DUPLICATE_CONFIRMATIONS" : "SINGLE_CONFIRMATION" } });
    closeDb();
  }
  return { name: "Confirmation concurrente même A_CONFIRMER (comportement observé)", runs, okCount };
}

async function scenarioExclusionVsSeal() {
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq1 = db().prepare("select id from equipments where reference='EQ-5'").get().id;
    const eq2 = db().prepare("select id from equipments where reference='EQ-6'").get().id;
    const m = createManifestForEquipment(eq1, loc1, loc2);
    // add second line so exclusion is meaningful
    db().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?,?,1)").run(m.id, eq2);
    closeDb();
    const { rA, rB } = await runTwo("seal", { manifestId: m.id, sealNumber: "SEAL-EX", actorId: 1 }, { manifestId: m.id, equipmentId: eq2, reason: "test", actorId: 1 }); // A seals, B excludes? wait scenario names differ
    // need custom: run seal vs exclusion
    openDb();
    closeDb();
    // handled below
    report.push({ scenario: "exclusion_vs_seal_placeholder", run: i+1, rA, rB });
  }
  return { name: "placeholder", runs, okCount };
}

async function runSealVsExclusion() {
  const runs = 5;
  let okCount = 0;
  for (let i=0;i<runs;i++) {
    resetDb();
    openDb();
    const loc1 = db().prepare("select id from locations where name='Stock A'").get().id;
    const loc2 = db().prepare("select id from locations where name='Site B'").get().id;
    const eq1 = db().prepare("select id from equipments where reference='EQ-5'").get().id;
    const eq2 = db().prepare("select id from equipments where reference='EQ-6'").get().id;
    const m = createManifestForEquipment(eq1, loc1, loc2);
    db().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?,?,1)").run(m.id, eq2);
    closeDb();
    // run seal in A, exclusion in B
    const barrierDir = fs.mkdtempSync(path.join(os.tmpdir(), "b34mp-"));
    const pA = path.join(barrierDir, "params-a.json");
    const pB = path.join(barrierDir, "params-b.json");
    fs.writeFileSync(pA, JSON.stringify({ manifestId: m.id, sealNumber: "SEAL-EX", actorId: 1 }));
    fs.writeFileSync(pB, JSON.stringify({ manifestId: m.id, equipmentId: eq2, reason: "excl", actorId: 1 }));
    const childA = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, "seal", "A", barrierDir, pA], { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] });
    const childB = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, "exclusion", "B", barrierDir, pB], { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] });
    let errA=""; let errB=""; childA.stderr.on("data",d=>errA+=d); childB.stderr.on("data",d=>errB+=d);
    const start = Date.now();
    while (!(fs.existsSync(path.join(barrierDir,"ready-A")) && fs.existsSync(path.join(barrierDir,"ready-B")))) { if (Date.now()-start>15000) throw new Error("not ready"); await new Promise(r=>setTimeout(r,10)); }
    fs.writeFileSync(path.join(barrierDir,"go"),"1");
    await Promise.all([new Promise(res=>childA.on("close",res)), new Promise(res=>childB.on("close",res))]);
    const rA = JSON.parse(fs.readFileSync(path.join(barrierDir,"result-A.json"),"utf8"));
    const rB = JSON.parse(fs.readFileSync(path.join(barrierDir,"result-B.json"),"utf8"));
    openDb();
    const manifest = db().prepare("select * from manifests where id=?").get(m.id);
    const exclusions = db().prepare("select count(*) as n from manifest_exclusions where manifest_id=?").get(m.id).n;
    // acceptable outcomes: seal wins (exclusion fails because sealed) OR exclusion wins then seal may fail due to pending exclusion -> but seal checks pending exclusions; OR exclusion created but seal also succeeded? that would be bad
    const bad = manifest.status === "SCELLE" && exclusions > 0 && db().prepare("select count(*) as n from manifest_exclusions where manifest_id=? and status='EN_ATTENTE'").get(m.id).n > 0;
    const ok2 = !bad;
    if (ok2) okCount++;
    report.push({ scenario: "exclusion_vs_seal", run: i+1, rA, rB, final: { status: manifest.status, exclusions, bad } });
    closeDb();
  }
  return { name: "Exclusion concurrente avec scellement", runs, okCount };
}

const summaries = [];
summaries.push(await scenarioSealSame());
summaries.push(await scenarioDepartureSame());
summaries.push(await scenarioReceptionSame());
summaries.push(await scenarioConfirmSame());
summaries.push(await runSealVsExclusion());

fs.writeFileSync(path.join(os.tmpdir(), "b3-4-mp-report.json"), JSON.stringify({ summaries, report }, null, 2));
console.log(JSON.stringify(summaries, null, 2));
console.log("report saved to", path.join(os.tmpdir(), "b3-4-mp-report.json"));

// cleanup
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}