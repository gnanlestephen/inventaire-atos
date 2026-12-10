/**
 * Inventaire Atos Africa — couche d'accès PostgreSQL (asynchrone).
 *
 * Activée uniquement si `DATABASE_URL` est défini. Le serveur SQLite reste le
 * mode par défaut tant que la migration n'est pas validée.
 */

import pg from "pg";

const { Pool } = pg;

export const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 })
  : null;

export function requirePool() {
  if (!pool) throw new Error("DATABASE_URL manquant : base PostgreSQL non configurée.");
  return pool;
}

/** Convertit les `?` de style SQLite en `$1..$n` de style PostgreSQL. */
export function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

export async function all(sql, ...params) {
  const result = await requirePool().query(toPg(sql), params);
  return result.rows;
}

export async function get(sql, ...params) {
  const result = await requirePool().query(toPg(sql), params);
  return result.rows[0] ?? null;
}

export async function run(sql, ...params) {
  return requirePool().query(toPg(sql), params);
}

/** Applique un script SQL complet (schéma) : rien à retourner. */
export async function exec(text) {
  return requirePool().query(text);
}

export async function closePool() {
  if (pool) await pool.end();
}
