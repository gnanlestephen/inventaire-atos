import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dir = path.join(os.tmpdir(), "recipe");
fs.mkdirSync(dir, { recursive: true });
const dbFile = path.join(dir, "recipe.db");
for (const s of ["", "-wal", "-shm"]) try { fs.rmSync(dbFile + s, { force: true }); } catch {}

const { DatabaseSync } = await import("node:sqlite");
const sql = fs.readFileSync("docs/architecture/schema.cible.proposition.sql", "utf8");
const d = new DatabaseSync(dbFile);
d.exec("PRAGMA foreign_keys=ON;");
try { d.exec(sql); console.log("COMPILE OK"); }
catch (e) { console.log("COMPILE FAIL:", e.message); }
const t = d.prepare("select count(*) c from sqlite_master where type='table' and name not like 'sqlite_%'").get();
const v = d.prepare("select count(*) c from sqlite_master where type='view'").get();
const i = d.prepare("select count(*) c from sqlite_master where type='index' and name not like 'sqlite_%'").get();
const tr = d.prepare("select count(*) c from sqlite_master where type='trigger'").get();
console.log("tables", t.c, "views", v.c, "indexes", i.c, "triggers", tr.c);
// list tables
const tables = d.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").all().map(r=>r.name);
console.log("TABLE_LIST:", tables.join(","));
d.close();
console.log("DBFILE:", dbFile);
