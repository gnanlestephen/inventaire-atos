/**
 * B3.1 - Références et identifiants métier.
 * Utilise la table reference_counters (scope, year, last_value).
 */
import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";

export function nextReference(scope, year = new Date().getFullYear()) {
  if (!scope) throw Errors.validation("scope requis pour la référence.");
  return transaction(() => {
    const db = getDb();
    const row = db.prepare("select last_value from reference_counters where scope = ? and year = ?").get(scope, year);
    let next;
    if (!row) {
      db.prepare("insert into reference_counters (scope, year, last_value) values (?, ?, 1)").run(scope, year);
      next = 1;
    } else {
      next = row.last_value + 1;
      db.prepare("update reference_counters set last_value = ? where scope = ? and year = ?").run(next, scope, year);
    }
    return `${scope}-${year}-${String(next).padStart(6, "0")}`;
  });
}

export function getCurrentCounter(scope, year = new Date().getFullYear()) {
  const row = getDb().prepare("select last_value from reference_counters where scope = ? and year = ?").get(scope, year);
  return row ? row.last_value : 0;
}
