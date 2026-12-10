/**
 * B3.1 - Gestion des transactions.
 * BEGIN IMMEDIATE pour sérialiser les écritures (cf. B2.2).
 */
import { getDb } from "./db.mjs";
import { Errors } from "./errors.mjs";

export function txBegin() {
  getDb().exec("BEGIN IMMEDIATE;");
}

export function txCommit() {
  getDb().exec("COMMIT;");
}

export function txRollback() {
  try { getDb().exec("ROLLBACK;"); } catch {}
}

/**
 * Exécute une fonction dans une transaction.
 * @param {function} fn - fonction synchrone ou asynchrone; reçoit la db.
 * @returns {any} résultat de fn
 */
export function transaction(fn) {
  const db = getDb();
  txBegin();
  try {
    const result = fn(db);
    // supporte promise
    if (result && typeof result.then === "function") {
      return result.then((r) => {
        txCommit();
        return r;
      }).catch((e) => {
        txRollback();
        throw e;
      });
    }
    txCommit();
    return result;
  } catch (e) {
    txRollback();
    throw e;
  }
}

/**
 * Wrapper pour appeler des services transactionnels et normaliser les erreurs.
 */
export function runInTransaction(fn) {
  try {
    return transaction(fn);
  } catch (e) {
    if (e && e.code) throw e;
    throw Errors.internal(e?.message ?? "Erreur transactionnelle");
  }
}
