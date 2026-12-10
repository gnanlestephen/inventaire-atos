/**
 * ATOS INVENTORY — tests de sécurité backend (environnement isolé).
 *
 * Exécution : `node --disable-warning=ExperimentalWarning scripts/test-security.mjs`
 * Base SQLite temporaire : la base réelle n'est jamais touchée.
 */

import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-sec-${Date.now()}.db`);
process.env.INVENTORY_DB = dbFile;

const { start } = await import("../src/server.mjs");
const { get, run } = await import("../src/db.mjs");

const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let adminCookie = "";
let operatorCookie = "";

async function call(route, { method = "GET", body, cookie = adminCookie, headers = {} } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      "content-type": "application/json",
      origin: base,
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text };
}

function setCookieFrom(res) {
  const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
}

let checks = 0;
async function check(label, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

try {
  await check("setup admin", async () => {
    const res = await fetch(base + "/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ username: "sec.admin", password: "mot-de-passe-test", displayName: "Sec Admin" }),
    });
    assert.equal(res.status, 201);
    adminCookie = setCookieFrom(res);
    assert.ok(adminCookie);
  });

  await check("admin crée un opérateur", async () => {
    const r = await call("/api/users", { method: "POST", body: { username: "sec.oper", password: "mot-de-passe-test", role: "operateur" } });
    assert.equal(r.status, 201);
  });

  await check("login opérateur", async () => {
    const res = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ username: "sec.oper", password: "mot-de-passe-test" }),
    });
    assert.equal(res.status, 200);
    operatorCookie = setCookieFrom(res);
    assert.ok(operatorCookie);
  });

  await check("sans session → 401", async () => {
    const res = await fetch(base + "/api/items");
    assert.equal(res.status, 401);
  });

  await check("opérateur lecture → 200", async () => {
    const r = await call("/api/items", { cookie: operatorCookie });
    assert.equal(r.status, 200);
  });

  await check("opérateur écriture → 403", async () => {
    const r = await call("/api/items", { method: "POST", cookie: operatorCookie, body: { name: "Tentative" } });
    assert.equal(r.status, 403);
  });

  await check("admin création → 201", async () => {
    const r = await call("/api/items", { method: "POST", body: { name: "Item admin", quantity: 1 } });
    assert.equal(r.status, 201);
  });

  await check("reset désactivé → 403 et aucune modification", async () => {
    const before = get("select count(*) as n from items").n;
    const r = await call("/api/reset", { method: "POST", body: { mode: "empty" } });
    assert.equal(r.status, 403);
    assert.equal(get("select count(*) as n from items").n, before);
  });

  await check("reset par opérateur → 403", async () => {
    const r = await call("/api/reset", { method: "POST", cookie: operatorCookie, body: { mode: "empty" } });
    assert.equal(r.status, 403);
  });

  await check("reset sans session → 401", async () => {
    const res = await fetch(base + "/api/reset", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ mode: "empty" }) });
    assert.equal(res.status, 401);
  });

  await check("module PUT par opérateur → 403", async () => {
    const r = await call("/api/modules/assignments", { method: "PUT", cookie: operatorCookie, body: { rows: [{ id: 1 }] } });
    assert.equal(r.status, 403);
  });

  await check("module PUT par admin avec données invalides → 400", async () => {
    const r = await call("/api/modules/assignments", { method: "PUT", body: { rows: "not-an-array" } });
    assert.equal(r.status, 400);
  });

  await check("users GET par opérateur → 403", async () => {
    const r = await call("/api/users", { cookie: operatorCookie });
    assert.equal(r.status, 403);
  });

  await check("users GET par admin → 200", async () => {
    const r = await call("/api/users");
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.users));
  });

  await check("delete par opérateur → 403", async () => {
    const created = await call("/api/items", { method: "POST", body: { name: "A supprimer" } });
    const id = created.data.item.id;
    const r = await call(`/api/items/${id}`, { method: "DELETE", cookie: operatorCookie });
    assert.equal(r.status, 403);
    const still = await call(`/api/items/${id}`, { cookie: operatorCookie });
    assert.equal(still.status, 200);
  });

  await check("bot actions par opérateur → 403", async () => {
    const r = await call("/api/bot/actions", { method: "POST", cookie: operatorCookie, body: { action: { kind: "CREATE_ITEM", payload: { name: "Bot item" } } } });
    assert.equal(r.status, 403);
  });

  await check("bot POST par opérateur → 403", async () => {
    const r = await call("/api/bot", { method: "POST", cookie: operatorCookie, body: { message: "bonjour" } });
    assert.equal(r.status, 403);
  });

  await check("origine non autorisée → 403", async () => {
    const r = await call("/api/items", { method: "POST", headers: { origin: "http://evil.test" }, body: { name: "CSRF" } });
    assert.equal(r.status, 403);
  });

  await check("origine absente → 403", async () => {
    const res = await fetch(base + "/api/items", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      body: JSON.stringify({ name: "NoOrigin" }),
    });
    assert.equal(res.status, 403);
  });

  await check("session expirée → 401", async () => {
    const user = get("select id from users where username = 'sec.admin'");
    const past = new Date(Date.now() - 3600000).toISOString();
    run("insert into sessions (id, user_id, created_at, expires_at) values ('sec-expired', ?, ?, ?)", user.id, past, past);
    const res = await fetch(base + "/api/items", { headers: { cookie: "inv_session=sec-expired", origin: base } });
    assert.equal(res.status, 401);
  });

  await check("catégorie POST par opérateur → 403", async () => {
    const r = await call("/api/categories", { method: "POST", cookie: operatorCookie, body: { name: "X" } });
    assert.equal(r.status, 403);
  });

  console.log(`\n${checks} vérifications de sécurité réussies.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.rmSync(dbFile + suffix, { force: true }); } catch { /* absent */ }
  }
}
