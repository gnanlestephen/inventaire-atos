/**
 * Worker PostgreSQL du pont synchrone.
 *
 * Le thread principal (db.mjs) écrit une requête JSON dans une mémoire
 * partagée puis bloque avec Atomics.wait ; ce worker exécute la requête via
 * `pg` et écrit la réponse, ce qui permet de garder des appels
 * synchrones (`all`/`get`/`run`) tout en utilisant PostgreSQL.
 */

import { workerData } from "node:worker_threads";
import pg from "pg";

const { Pool, types } = pg;

// Les agrégats PostgreSQL (count → int8, sum → numeric) arrivent en texte par
// défaut ; on les convertit en nombres pour rester compatible avec le code.
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const pool = new Pool({ connectionString: workerData.url, max: 4 });
const control = new Int32Array(workerData.control);
const data = new Uint8Array(workerData.data);
const view = new DataView(workerData.data);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Convertit les `?` de style SQLite en `$1..$n` PostgreSQL. */
function toPg(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function handleOnce() {
  const length = view.getUint32(0, true);
  const request = JSON.parse(decoder.decode(data.subarray(4, 4 + length)));
  let response;
  try {
    let rows;
    if (request.params && request.params.length > 0) {
      const result = await pool.query(toPg(request.sql), request.params);
      rows = result.rows;
    } else {
      const result = await pool.query(request.sql);
      rows = Array.isArray(result) ? (result[result.length - 1]?.rows ?? []) : result.rows;
    }
    response = { rows };
  } catch (error) {
    response = { error: error.message };
  }
  const bytes = encoder.encode(JSON.stringify(response));
  view.setUint32(0, bytes.length, true);
  data.set(bytes, 4);
  Atomics.store(control, 0, 0);
  Atomics.store(control, 1, 1);
  Atomics.notify(control, 1);
}

while (true) {
  while (Atomics.load(control, 0) === 0) {
    Atomics.wait(control, 0, 0);
  }
  await handleOnce();
}
