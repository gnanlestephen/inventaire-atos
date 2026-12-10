/**
 * Inventaire Atos Africa — vérification des cas limites HTTP.
 *
 * Exécution : `npm run test:api`
 * Serveur et base temporaires : la base réelle n'est pas touchée.
 */

import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const dbFile = path.join(os.tmpdir(), `inventaire-api-${Date.now()}.db`);
process.env.INVENTORY_DB = dbFile;

const { start } = await import("../src/server.mjs");
const { get, run } = await import("../src/db.mjs");

const server = await start(0);
const base = `http://127.0.0.1:${server.address().port}`;

let sessionCookie = "";

async function call(route, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      "content-type": "application/json",
      origin: base,
      ...(sessionCookie ? { cookie: sessionCookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}

let checks = 0;
async function check(label, fn) {
  await fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

let item;
try {
  await check("API sans session refusée (401)", async () => {
    const res = await fetch(base + "/api/items");
    assert.equal(res.status, 401);
  });

  await check("page de connexion servie sans session", async () => {
    const res = await fetch(base + "/login");
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Connexion|compte administrateur/i);
  });

  await check("création du premier compte administrateur", async () => {
    const res = await fetch(base + "/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ username: "test.admin", password: "mot-de-passe-test", displayName: "Test Admin" }),
    });
    assert.equal(res.status, 201);
    const raw = res.headers.getSetCookie?.()[0] ?? res.headers.get("set-cookie");
    assert.ok(raw, "cookie de session attendu");
    sessionCookie = raw.split(";")[0];
  });

  await check("un second compte est refusé (409)", async () => {
    const res = await fetch(base + "/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ username: "autre.admin", password: "mot-de-passe-test" }),
    });
    assert.equal(res.status, 409);
  });

  await check("mauvais mot de passe refusé (401)", async () => {
    const res = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ username: "test.admin", password: "mauvais-mot-de-passe" }),
    });
    assert.equal(res.status, 401);
  });

  await check("session expirée refusée (401)", async () => {
    const user = get("select id from users limit 1");
    const past = new Date(Date.now() - 3600000).toISOString();
    run(
      "insert into sessions (id, user_id, created_at, expires_at) values ('session-expiree', ?, ?, ?)",
      user.id,
      past,
      past,
    );
    const res = await fetch(base + "/api/items", { headers: { cookie: "inv_session=session-expiree" } });
    assert.equal(res.status, 401);
  });

  await check("un nom vide est refusé (400)", async () => {
    const r = await call("/api/items", { method: "POST", body: { name: "   " } });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /nom/i);
  });

  await check("une catégorie inexistante est refusée (400, pas 500)", async () => {
    const r = await call("/api/items", { method: "POST", body: { name: "Objet test", categoryId: 999999 } });
    assert.equal(r.status, 400);
  });

  await check("un emplacement inexistant est refusé (400)", async () => {
    const r = await call("/api/items", { method: "POST", body: { name: "Objet test", locationId: 999999 } });
    assert.equal(r.status, 400);
  });

  await check("création avec stock initial → mouvement ENTREE", async () => {
    const r = await call("/api/items", {
      method: "POST",
      body: { name: "Valise de test", quantity: 3, minQuantity: 1, unit: "unité", purchasePrice: 1000 },
    });
    assert.equal(r.status, 201);
    item = r.data.item;
    assert.equal(item.quantity, 3);
    const detail = await call(`/api/items/${item.id}`);
    assert.equal(detail.data.movements.length, 1);
    assert.equal(detail.data.movements[0].type, "ENTREE");
  });

  await check("référence en doublon refusée (400)", async () => {
    const r = await call("/api/items", { method: "POST", body: { name: "Doublon", reference: item.reference } });
    assert.equal(r.status, 400);
  });

  await check("sortie supérieure au stock refusée (400)", async () => {
    const r = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "SORTIE", quantity: 5 } });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /Stock insuffisant/);
  });

  await check("sortie totale autorisée → stock 0", async () => {
    const r = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "SORTIE", quantity: 3 } });
    assert.equal(r.status, 201);
    assert.equal(r.data.item.quantity, 0);
  });

  await check("sortie sur stock 0 refusée", async () => {
    const r = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "SORTIE", quantity: 1 } });
    assert.equal(r.status, 400);
  });

  await check("ajustement sans quantité refusé", async () => {
    const r = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "AJUSTEMENT" } });
    assert.equal(r.status, 400);
  });

  await check("ajustement à 2 puis entrée à 4", async () => {
    const a = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "AJUSTEMENT", quantity: 2 } });
    assert.equal(a.data.item.quantity, 2);
    const e = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "ENTREE", quantity: 2 } });
    assert.equal(e.data.item.quantity, 4);
  });

  await check("transfert sans destination refusé", async () => {
    const r = await call(`/api/items/${item.id}/movements`, { method: "POST", body: { type: "TRANSFERT" } });
    assert.equal(r.status, 400);
  });

  await check("transfert valide → emplacement et journal mis à jour", async () => {
    const meta = await call("/api/meta");
    const target = meta.data.locations.find((l) => l.id !== item.location_id);
    const r = await call(`/api/items/${item.id}/movements`, {
      method: "POST",
      body: { type: "TRANSFERT", toLocationId: target.id, reason: "Déménagement de test", operator: "Testeur" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.item.location_id, target.id);
    assert.equal(r.data.movement.type, "TRANSFERT");
    assert.equal(r.data.movement.to_location, target.name);
  });

  await check("changement d'état depuis la fiche → trace au journal", async () => {
    const r = await call(`/api/items/${item.id}`, { method: "PATCH", body: { status: "REFORME" } });
    assert.equal(r.status, 200);
    const detail = await call(`/api/items/${item.id}`);
    assert.ok(detail.data.movements.some((m) => m.type === "CHANGEMENT_ETAT" && m.status_after === "REFORME"));
  });

  await check("changement d'emplacement depuis la fiche → transfert tracé", async () => {
    const meta = await call("/api/meta");
    const other = meta.data.locations.find((l) => l.id !== item.location_id);
    const r = await call(`/api/items/${item.id}`, { method: "PATCH", body: { locationId: other.id } });
    assert.equal(r.status, 200);
    const detail = await call(`/api/items/${item.id}`);
    assert.ok(detail.data.movements.some((m) => m.type === "TRANSFERT" && m.to_location === other.name));
  });

  await check("statut invalide refusé", async () => {
    const r = await call(`/api/items/${item.id}`, { method: "PATCH", body: { status: "PERIME" } });
    assert.equal(r.status, 400);
  });

  await check("une composition n'est acceptée que sur un kit", async () => {
    const r = await call(`/api/items/${item.id}/components`, { method: "POST", body: { componentId: 1 } });
    assert.equal(r.status, 400);
  });

  await check("objet inconnu → 404 (lecture, modification, mouvement)", async () => {
    assert.equal((await call("/api/items/999999")).status, 404);
    assert.equal((await call("/api/items/999999", { method: "PATCH", body: { name: "X" } })).status, 404);
    assert.equal((await call("/api/items/999999/movements", { method: "POST", body: { type: "ENTREE", quantity: 1 } })).status, 404);
  });

  await check("le bot ne confond pas un objet inconnu avec une période", async () => {
    const r = await call("/api/bot", { method: "POST", body: { message: "Récap du grille-pain" } });
    assert.equal(r.status, 200);
    assert.equal(r.data.intent, "NOT_FOUND");
  });

  await check("reset désactivé par défaut (403) et aucune donnée modifiée", async () => {
    const before = get("select count(*) as n from items").n;
    const r = await call("/api/reset", { method: "POST", body: { mode: "nuke" } });
    assert.equal(r.status, 403);
    assert.equal(get("select count(*) as n from items").n, before);
  });

  await check("écriture d'une autre origine refusée (403)", async () => {
    const r = await call("/api/items", {
      method: "POST",
      headers: { origin: "http://evil.test" },
      body: { name: "CSRF" },
    });
    assert.equal(r.status, 403);
  });

  await check("export CSV : en-tête présent et formule neutralisée", async () => {
    await call("/api/items", { method: "POST", body: { name: '=HYPERLINK("http://evil.test")', quantity: 0 } });
    const csv = (await call("/api/export.csv")).text;
    assert.match(csv, /Référence;Objet/);
    assert.match(csv, /'=HYPERLINK/);
    assert.doesNotMatch(csv, /;=HYPERLINK/);
  });

  await check("HEAD renvoie 200 sans corps", async () => {
    const res = await fetch(base + "/", { method: "HEAD", headers: { cookie: sessionCookie } });
    assert.equal(res.status, 200);
    assert.equal((await res.text()).length, 0);
  });

  await check("composition d'un kit : ajout, quantité, refus d'un kit, retrait", async () => {
    const kit = await call("/api/items", { method: "POST", body: { name: "Kit de test", kind: "KIT", quantity: 1 } });
    assert.equal(kit.status, 201);
    assert.equal(kit.data.item.kind, "KIT");
    assert.match(kit.data.item.reference, /^KIT-/);

    const component = await call("/api/items", { method: "POST", body: { name: "Composant de test", quantity: 2 } });
    const componentId = component.data.item.id;

    const added = await call(`/api/items/${kit.data.item.id}/components`, {
      method: "POST",
      body: { componentId, quantity: 1 },
    });
    assert.equal(added.status, 200);
    assert.equal(added.data.components.length, 1);

    const updated = await call(`/api/items/${kit.data.item.id}/components`, {
      method: "POST",
      body: { componentId, quantity: 2 },
    });
    assert.equal(updated.data.components[0].per_kit, 2);

    const self = await call(`/api/items/${kit.data.item.id}/components`, {
      method: "POST",
      body: { componentId: kit.data.item.id },
    });
    assert.equal(self.status, 400);

    const removed = await call(`/api/items/${kit.data.item.id}/components/${componentId}`, { method: "DELETE" });
    assert.equal(removed.data.components.length, 0);
  });

  await check("suppression : objet supprimé et historique effacé", async () => {
    const r = await call(`/api/items/${item.id}`, { method: "DELETE" });
    assert.equal(r.status, 200);
    assert.equal((await call(`/api/items/${item.id}`)).status, 404);
    assert.equal(get("select count(*) as n from movements where item_id = ?", item.id).n, 0);
  });

  console.log(`\n${checks} vérifications HTTP réussies.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      fs.rmSync(dbFile + suffix, { force: true });
    } catch {
      /* fichier déjà absent */
    }
  }
}
