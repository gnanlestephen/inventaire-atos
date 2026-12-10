import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
const projectRoot = process.cwd();
const dbFile = path.join(os.tmpdir(), `inventaire-b3-4-mp-integrity-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;
const dbMod = await import("../src/backend/db.mjs");
const { initDb, closeDb, applyTargetSchema } = dbMod;
const dbAll = dbMod.dbAll; const dbGet = dbMod.dbGet;
const { seedRolesAndPermissions } = await import("../src/backend/roles.mjs");
const { createUser } = await import("../src/backend/sessions.mjs");
initDb(dbFile); applyTargetSchema(); seedRolesAndPermissions();
closeDb(); initDb(dbFile);
const roleId = (await import("../src/backend/db.mjs")).getDb().prepare("select id from roles where code='ADMINISTRATEUR'").get().id;
// recreate user if not exists
try { createUser({ username: "admin", password: "mot-de-passe-test", displayName: "Admin", roleId }); } catch {}
const now = new Date().toISOString();
const db = (await import("../src/backend/db.mjs")).getDb();
db.prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC1','Stock A','','STOCK',1,?,?)").run(now, now);
db.prepare("insert into locations (code, name, city, kind, is_active, created_at, updated_at) values ('LOC2','Site B','','STOCK',1,?,?)").run(now, now);
db.prepare("insert into categories (code, name, is_active, created_at, updated_at) values ('CAT1','Instruments',1,?,?)").run(now, now);
const catId = db.prepare("select id from categories").get().id;
const loc1 = db.prepare("select id from locations where name='Stock A'").get().id;
const loc2 = db.prepare("select id from locations where name='Site B'").get().id;
for (let i = 1; i <= 3; i++) db.prepare("insert into equipments (reference, name, category_id, location_id, presence, etat_physique, statut_gestion, created_at, updated_at) values (?,?,?,?, 'PRESENT','BON','DISPONIBLE',?,?)").run(`EQ-${i}`, `Equipement ${i}`, catId, loc1, now, now);
try { db.prepare("insert into reference_counters(domain, current_value) values('manifest',0),('exclusion',0),('departure',0),('movement',0),('reception',0)").run(); } catch {}
db.prepare("insert into manifests (number, equipment_id, origin_location_id, destination_location_id, status, created_at, created_by) values (?,?,?,?, 'BROUILLON', ?, 1)").run("MAN-INT", 1, loc1, loc2, now);
const m = db.prepare("select * from manifests order by id desc limit 1").get();
db.prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?,?,1)").run(m.id, 1);
closeDb();

const barrierDir = fs.mkdtempSync(path.join(os.tmpdir(), "b34mp-int-"));
const pA = path.join(barrierDir, "params-a.json");
const pB = path.join(barrierDir, "params-b.json");
fs.writeFileSync(pA, JSON.stringify({ manifestId: m.id, sealNumber: "SEAL-INT", actorId: 1 }));
fs.writeFileSync(pB, JSON.stringify({ manifestId: m.id, sealNumber: "SEAL-INT", actorId: 1 }));
const childA = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, "seal", "A", barrierDir, pA], { cwd: projectRoot, stdio: "ignore" });
const childB = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "scripts/mp-child.mjs", dbFile, "seal", "B", barrierDir, pB], { cwd: projectRoot, stdio: "ignore" });
const start = Date.now();
while (!(fs.existsSync(path.join(barrierDir, "ready-A")) && fs.existsSync(path.join(barrierDir, "ready-B")))) { if (Date.now()-start>15000) throw new Error("not ready"); await new Promise(r=>setTimeout(r,10)); }
fs.writeFileSync(path.join(barrierDir, "go"), "1");
await Promise.all([new Promise(res=>childA.on("close",res)), new Promise(res=>childB.on("close",res))]);

initDb(dbFile);
const integrity = dbAll("PRAGMA integrity_check");
const fk = dbAll("PRAGMA foreign_key_check");
const counts = {
  manifests: dbGet("select count(*) n from manifests").n,
  sealCount: dbGet("select count(*) n from manifests where seal_number='SEAL-INT'").n,
  status: dbGet("select status from manifests where id=?", m.id).status,
  auditCount: dbGet("select count(*) n from audit_log where entity_type='manifest' and action='seal'").n,
};
console.log(JSON.stringify({ integrity, fk, counts }, null, 2));
closeDb();
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}