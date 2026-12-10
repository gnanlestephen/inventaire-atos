/**
 * Inventaire Atos Africa — accès base de données.
 *
 * Deux backends derrière la même interface **synchrone** `all`/`get`/`run` :
 *   • PostgreSQL si `DATABASE_URL` est défini (pont synchrone vers un worker `pg`) ;
 *   • sinon SQLite natif (`node:sqlite`), fichier `.data/inventaire.db`.
 *
 * Le repli SQLite reste le défaut : sans `DATABASE_URL`, rien ne change.
 */

import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(rootDir, ".data");
mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.INVENTORY_DB || path.join(dataDir, "inventaire.db");
const databaseUrl = process.env.DATABASE_URL;

export const backend = databaseUrl ? "postgres" : "sqlite";

export const nowIso = () => new Date().toISOString();

/** Date ISO décalée de `days` jours (négatif = passé). */
export function isoDaysFromNow(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

/* ---------------- Pont Postgres synchrone ---------------- */

function createPgBridge(url) {
  const controlBuf = new SharedArrayBuffer(8);
  const dataBuf = new SharedArrayBuffer(32 * 1024 * 1024);
  const control = new Int32Array(controlBuf);
  const data = new Uint8Array(dataBuf);
  const view = new DataView(dataBuf);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const worker = new Worker(new URL("./pg-worker.mjs", import.meta.url), {
    workerData: { url, control: controlBuf, data: dataBuf },
  });
  worker.unref();

  function query(sql, params = []) {
    const bytes = encoder.encode(JSON.stringify({ sql, params }));
    if (bytes.length + 4 > data.length) throw new Error("Requête trop volumineuse pour le pont Postgres.");
    view.setUint32(0, bytes.length, true);
    data.set(bytes, 4);
    Atomics.store(control, 0, 1);
    Atomics.notify(control, 0);
    while (Atomics.load(control, 1) === 0) {
      const status = Atomics.wait(control, 1, 0, 60_000);
      if (status === "timed-out") throw new Error("Postgres : délai dépassé (worker bloqué).");
    }
    const length = view.getUint32(0, true);
    const response = JSON.parse(decoder.decode(data.subarray(4, 4 + length)));
    Atomics.store(control, 1, 0);
    if (response.error) throw new Error(response.error);
    return response.rows;
  }

  // Applique le schéma PostgreSQL (idempotent) au démarrage.
  query(readFileSync(path.join(rootDir, "db", "schema.pg.sql"), "utf8"), []);

  return { query };
}

/* ---------------- Backend sélectionné ---------------- */

let sqlite = null;
let bridge = null;

if (databaseUrl) {
  bridge = createPgBridge(databaseUrl);
} else {
  sqlite = new DatabaseSync(dbPath);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(readFileSync(path.join(rootDir, "db", "schema.sql"), "utf8"));

  const ensureColumn = (table, column, ddl) => {
    const columns = sqlite.prepare(`pragma table_info(${table})`).all();
    if (!columns.some((c) => c.name === column)) sqlite.exec(`alter table ${table} add column ${ddl}`);
  };
  ensureColumn("items", "kind", "kind text not null default 'COMPOSANT'");
  sqlite.exec("create index if not exists items_kind_idx on items (kind)");
}

export const all = (sql, ...params) => (bridge ? bridge.query(sql, params) : sqlite.prepare(sql).all(...params));

export const get = (sql, ...params) => {
  if (bridge) {
    const rows = bridge.query(sql, params);
    return rows[0] ?? null;
  }
  return sqlite.prepare(sql).get(...params);
};

export const run = (sql, ...params) => (bridge ? bridge.query(sql, params) : sqlite.prepare(sql).run(...params));

/** Vide toutes les données métier (les référentiels restent). */
function clearData() {
  run("delete from bot_messages");
  run("delete from recaps");
  run("delete from movements");
  run("delete from items");
}

export function emptyDatabase() {
  clearData();
  run("delete from operators");
  run("delete from locations");
  run("delete from categories");
}
