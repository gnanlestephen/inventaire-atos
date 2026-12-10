/**
 * B3.1 - Adaptateur SQLite (base de recette isolée)
 * - Ne touche jamais à la base réelle du projet (.data/inventaire.db) sauf si explicitement fourni.
 * - Ouvre une DB SQLite fichier via chemin (ou INVENTORY_B3_DB / :memory: pour tests).
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const projectRoot = path.resolve(__dirname, "..", "..");

let _db = null;
let _dbPath = null;

/**
 * Initialise (ou réinitialise) la connexion DB B3.
 * @param {string} dbFilePath - chemin absolu vers le fichier .db (ou ":memory:")
 */
export function initDb(dbFilePath) {
  if (_db) {
    try { _db.close(); } catch {}
    _db = null;
  }
  _dbPath = dbFilePath;
  if (dbFilePath !== ":memory:") {
    mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }
  _db = new DatabaseSync(dbFilePath);
  _db.exec("PRAGMA journal_mode = WAL;");
  _db.exec("PRAGMA foreign_keys = ON;");
  _db.exec("PRAGMA busy_timeout = 5000;");
  return _db;
}

export function getDb() {
  if (!_db) {
    throw new Error("B3 DB not initialized. Call initDb(path) first.");
  }
  return _db;
}

export function getDbPath() {
  return _dbPath;
}

export function dbAll(sql, ...params) {
  return getDb().prepare(sql).all(...params);
}

export function dbGet(sql, ...params) {
  return getDb().prepare(sql).get(...params);
}

export function dbRun(sql, ...params) {
  return getDb().prepare(sql).run(...params);
}

export function dbExec(sql) {
  return getDb().exec(sql);
}

/**
 * Charge et applique le schéma cible (schema.cible.proposition.sql) sur la DB courante.
 * Idempotence non garantie par le fichier; à utiliser sur base vierge.
 */
export function applyTargetSchema() {
  const schemaPath = path.join(projectRoot, "docs", "architecture", "schema.cible.proposition.sql");
  const sql = readFileSync(schemaPath, "utf8");
  getDb().exec(sql);
}

/**
 * Ferme la DB.
 */
export function closeDb() {
  if (_db) {
    try { _db.close(); } catch {}
    _db = null;
    _dbPath = null;
  }
}
