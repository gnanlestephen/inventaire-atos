/**
 * Migration SQLite → PostgreSQL.
 *
 * Usage :
 *   DATABASE_URL=postgres://user:pass@127.0.0.1:5432/inventaire node scripts/migrate-pg.mjs
 *
 * Le schéma PostgreSQL (db/schema.pg.sql) est appliqué avant la copie.
 * La source SQLite est lue en lecture seule.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import pg from "pg";

const { Pool } = pg;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sqlitePath = process.env.INVENTORY_DB || path.join(rootDir, ".data", "inventaire.db");
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("DATABASE_URL est requis (ex. postgres://atos:motdepasse@127.0.0.1:5432/inventaire).");
  process.exit(1);
}

const src = new DatabaseSync(sqlitePath);
const pool = new Pool({ connectionString: databaseUrl });

/* Colonnes par table, dans l'ordre du schéma PostgreSQL. */
const TABLES = {
  categories: ["id", "name"],
  locations: ["id", "name", "city"],
  operators: ["id", "name", "role"],
  items: [
    "id", "reference", "name", "kind", "category_id", "location_id", "quantity", "min_quantity",
    "unit", "serial", "status", "condition", "holder", "supplier", "purchase_date",
    "purchase_price", "notes", "created_at", "updated_at",
  ],
  kit_components: ["id", "kit_id", "component_id", "quantity"],
  movements: [
    "id", "item_id", "type", "quantity_delta", "quantity_after", "from_location", "to_location",
    "status_before", "status_after", "reason", "operator", "created_at",
  ],
  recaps: ["id", "scope", "item_id", "period_start", "period_end", "body", "created_at"],
  users: ["id", "username", "display_name", "password_hash", "role", "created_at"],
  sessions: ["id", "user_id", "created_at", "expires_at"],
  bot_messages: ["id", "role", "body", "intent", "item_id", "created_at"],
};

/* Tables à colonne d'identité (besoin de OVERRIDING SYSTEM VALUE + reset de séquence). */
const IDENTITY_TABLES = new Set(Object.keys(TABLES).filter((t) => !["sessions"].includes(t)));

const DATE_COLUMNS = new Set(["purchase_date", "date", "sealed_at"]);

function normalize(column, value) {
  if (value === undefined) return null;
  if (DATE_COLUMNS.has(column) && value === "") return null;
  return value;
}

async function copyTable(client, table, columns) {
  const rows = src.prepare(`select ${columns.join(", ")} from ${table}`).all();
  if (!rows.length) return 0;
  const colList = columns.join(", ");
  const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
  const override = IDENTITY_TABLES.has(table) ? "overriding system value " : "";
  const sql = `insert into ${table} (${colList}) ${override}values (${placeholders}) on conflict do nothing`;
  for (const row of rows) {
    const values = columns.map((c) => normalize(c, row[c]));
    await client.query(sql, values);
  }
  if (IDENTITY_TABLES.has(table)) {
    await client.query(
      `select setval(pg_get_serial_sequence('${table}', 'id'), coalesce((select max(id) from ${table}), 0) + 1, false)`,
    );
  }
  return rows.length;
}

/* Colonnes des modules opérationnels (et clé JSON source dans settings). */
const MODULES = {
  "kit-templates": { table: "kit_templates", columns: ["reference", "model", "category", "components", "quantity"] },
  assignments: { table: "assignments", columns: ["equipment", "holder", "location", "status", "date"] },
  manifests: { table: "manifests", columns: ["number", "kit", "destination", "status", "sealed_at"] },
  receptions: { table: "receptions", columns: ["date", "reference", "equipment", "condition", "finding"] },
  returns: { table: "returns", columns: ["date", "equipment", "reason", "quantity", "status"] },
  disputes: { table: "disputes", columns: ["reference", "subject", "type", "status", "priority", "date"] },
  maintenance: { table: "maintenance", columns: ["date", "equipment", "intervention", "operator", "status"] },
  inventories: { table: "inventories", columns: ["reference", "date", "location", "status", "gaps"] },
  consumables: { table: "consumables", columns: ["reference", "name", "category", "quantity", "threshold", "status"] },
  teams: { table: "teams", columns: ["name", "lead", "members"] },
};

// Le front utilise `sealedAt`/`date` etc. ; on mappe certains noms JSON vers la colonne SQL.
const JSON_ALIASES = { sealed_at: "sealedAt", sealedAt: "sealedAt", gaps: "gaps" };

async function copyModules(client) {
  let total = 0;
  for (const [name, config] of Object.entries(MODULES)) {
    const row = src.prepare("select value from settings where key = ?").get(`module:${name}`);
    if (!row || !row.value) continue;
    let items;
    try {
      items = JSON.parse(row.value);
    } catch {
      continue;
    }
    if (!Array.isArray(items) || !items.length) continue;
    const { table, columns } = config;
    const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
    const sql = `insert into ${table} (${columns.join(", ")}) values (${placeholders}) on conflict do nothing`;
    for (const item of items) {
      const values = columns.map((c) => {
        const key = JSON_ALIASES[c] || c;
        return normalize(c, item[key] ?? item[c] ?? null);
      });
      await client.query(sql, values);
      total += 1;
    }
  }
  return total;
}

async function main() {
  const schema = readFileSync(path.join(rootDir, "db", "schema.pg.sql"), "utf8");
  const client = await pool.connect();
  try {
    await client.query(schema);
    console.log("Schéma PostgreSQL appliqué.");

    let copied = 0;
    for (const [table, columns] of Object.entries(TABLES)) {
      const n = await copyTable(client, table, columns);
      copied += n;
      if (n) console.log(`  ${table}: ${n} ligne(s)`);
    }

    const settingsRows = src.prepare("select key, value from settings where key not like 'module:%'").all();
    for (const row of settingsRows) {
      await client.query(
        "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
        [row.key, row.value],
      );
    }

    const modules = await copyModules(client);
    copied += modules;
    if (modules) console.log(`  modules opérationnels: ${modules} ligne(s)`);

    console.log(`Migration terminée : ${copied} ligne(s) copiée(s) depuis ${sqlitePath}.`);
  } finally {
    client.release();
    await pool.end();
    src.close();
  }
}

main().catch((error) => {
  console.error("Échec de la migration :", error.message);
  process.exit(1);
});
