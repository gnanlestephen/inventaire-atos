/**
 * ATOS INVENTORY — tests B3.1 (fondations backend)
 * Base SQLite de recette isolée : jamais .data/inventaire.db.
 */
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-b3-${Date.now()}.db`);
process.env.INVENTORY_B3_DB = dbFile;

const dbmod = await import("../src/backend/db.mjs");
const { initDb, getDb, applyTargetSchema, closeDb } = dbmod;

initDb(dbFile);
applyTargetSchema();

const roles = await import("../src/backend/roles.mjs");
const sessions = await import("../src/backend/sessions.mjs");
const audit = await import("../src/backend/audit.mjs");
const refs = await import("../src/backend/refs.mjs");
const tx = await import("../src/backend/tx.mjs");
const validate = await import("../src/backend/validate.mjs");
const errors = await import("../src/backend/errors.mjs");

// seed roles
roles.seedRolesAndPermissions();

let checks = 0;
function check(label, fn) {
  fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}
async function acheck(label, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

// 1. Pragmas
check("PRAGMA foreign_keys = ON", () => {
  assert.equal(getDb().prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
});
check("PRAGMA busy_timeout = 5000", () => {
  assert.equal(getDb().prepare("PRAGMA busy_timeout").get().timeout, 5000);
});

// 2. Roles seeded
check("5 rôles présents", () => {
  assert.equal(getDb().prepare("select count(*) as n from roles").get().n, 5);
});

// 3. Permissions
check("ADMINISTRATEUR peut écrire users", () => {
  const rid = roles.getRoleId("ADMINISTRATEUR");
  const uid = seedUser(rid);
  assert.equal(roles.hasPermission(uid, "users", "write"), true);
});
check("LECTEUR ne peut pas écrire users", () => {
  const rid = roles.getRoleId("LECTEUR");
  const uid = seedUser(rid);
  assert.equal(roles.hasPermission(uid, "users", "write"), false);
});
check("MAGASINIER ne peut pas sceller (sensible)", () => {
  const rid = roles.getRoleId("MAGASINIER");
  const uid = seedUser(rid);
  assert.equal(roles.hasPermission(uid, "manifests", "seal"), false);
});
check("GESTIONNAIRE peut sceller", () => {
  const rid = roles.getRoleId("GESTIONNAIRE");
  const uid = seedUser(rid);
  assert.equal(roles.hasPermission(uid, "manifests", "seal"), true);
});

// 4. Last admin protection
await acheck("désactivation du dernier admin refusée (service)", async () => {
  const rid = roles.getRoleId("ADMINISTRATEUR");
  // ensure only one active admin
  const admins = getDb().prepare("select id from users where role_id = ? and status='ACTIF'").all(rid);
  // deactivate extras if any
  for (let i = 1; i < admins.length; i++) {
    sessions.updateUserRoleStatus(admins[i].id, { status: "INACTIF" }, admins[0].id);
  }
  const last = getDb().prepare("select id from users where role_id = ? and status='ACTIF'").get(rid);
  assert.throws(() => sessions.updateUserRoleStatus(last.id, { status: "INACTIF" }, last.id), (e) => e.code === "RULE_VIOLATION");
});

// 5. Audit append-only
await acheck("audit insert ok", async () => {
  const before = audit.auditCount();
  audit.writeAudit({ module: "test", action: "x", entityType: "t", entityId: 1 });
  assert.equal(audit.auditCount(), before + 1);
});
await acheck("audit update refusé (trigger)", async () => {
  assert.throws(() => getDb().exec("update audit_log set action='y' where id=1"), /ajout seul/i);
});
await acheck("audit delete refusé (trigger)", async () => {
  assert.throws(() => getDb().exec("delete from audit_log where id=1"), /ajout seul/i);
});

// 6. Transaction rollback
await acheck("rollback transaction échouée", async () => {
  const before = getDb().prepare("select count(*) as n from reference_counters").get().n;
  try {
    tx.transaction(() => {
      getDb().prepare("insert into reference_counters (scope, year, last_value) values (?, ?, ?)").run("TEST", 2026, 1);
      throw new Error("boom");
    });
  } catch {}
  const after = getDb().prepare("select count(*) as n from reference_counters").get().n;
  assert.equal(after, before);
});

// 7. Atomicity T-17 (consumable movement)
await acheck("T-17 atomicité consommable", async () => {
  const now = new Date().toISOString();
  // setup category/location/user
  getDb().exec("insert into categories (code,name,created_at,updated_at) values ('C','Cat',datetime('now'),datetime('now'))");
  getDb().exec("insert into locations (code,name,created_at,updated_at) values ('L','Loc',datetime('now'),datetime('now'))");
  const catId = getDb().prepare("select id from categories where code='C'").get().id;
  const locId = getDb().prepare("select id from locations where code='L'").get().id;
  // consumable
  getDb().prepare("insert into consumables (reference,name,category,unit,quantity,min_quantity,location_id,created_at,updated_at) values (?,?,?,?,?,?,?,?,?)")
    .run("CONS1","Conso","","unité",5,0,locId,now,now);
  const cid = getDb().prepare("select id from consumables where reference='CONS1'").get().id;
  const uid = getDb().prepare("select id from users limit 1").get().id;
  // incoherent movement should abort and not update quantity
  const beforeQty = getDb().prepare("select quantity from consumables where id=?").get(cid).quantity;
  assert.throws(() => {
    getDb().prepare("insert into consumable_movements (consumable_id,type,quantity_delta,quantity_after,operator_id,created_at) values (?,?,?,?,?,?)")
      .run(cid, "SORTIE", -1, 999, uid, now);
  });
  const afterQty = getDb().prepare("select quantity from consumables where id=?").get(cid).quantity;
  assert.equal(afterQty, beforeQty);
});

// 8. Sessions
await acheck("session create + read + revoke", async () => {
  const rid = roles.getRoleId("LECTEUR");
  const uid = seedUser(rid);
  const token = sessions.createSession(uid);
  const u = sessions.sessionUser(token);
  assert.ok(u);
  assert.equal(u.id, uid);
  sessions.deleteSession(token);
  assert.equal(sessions.sessionUser(token), null);
});

// 9. Validation
await acheck("validation invalide lève AppError", async () => {
  assert.throws(() => validate.V.int("abc", { label: "x" }), (e) => e.code === "VALIDATION_FAILED");
  assert.throws(() => validate.V.enum("Z", ["A","B"]), (e) => e.code === "VALIDATION_FAILED");
});

// 10. References
await acheck("nextReference incrémente", async () => {
  const r1 = refs.nextReference("MANIFEST", 2026);
  const r2 = refs.nextReference("MANIFEST", 2026);
  assert.notEqual(r1, r2);
  assert.equal(refs.getCurrentCounter("MANIFEST", 2026), 2);
});

console.log(`\n${checks} vérifications B3.1 réussies.`);
closeDb();
// cleanup
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}

// helper seed user
function seedUser(roleId) {
  const username = `u_${Math.random().toString(36).slice(2,8)}`;
  const u = sessions.createUser({ username, password: "mot-de-passe-test", displayName: username, roleId });
  return u.id;
}
