/**
 * Contrôle navigateur : le bouton « Supprimer » de la fiche équipement efface bien la fiche.
 * Le script démarre son propre serveur sur une COPIE de la base de recette (port 3213),
 * crée un équipement libre par l'API, clique « Supprimer » puis contrôle le retour à la liste.
 * Aucune écriture sur la base réelle.
 *
 * Usage : node scripts/check-delete-equipment.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SOURCE_DB = process.env.SOURCE_DB || ".data/b4-recette.db";
const PORT = Number(process.env.CHECK_PORT) || 3213;
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const CDP_PORT = 9334;
const USERNAME = "recette.admin";
const PASSWORD = "Recette-B4!2026";
const OUT = path.resolve("docs/B4");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "delcheck-"));
const dbCopy = path.join(tmp, "check.db");
fs.copyFileSync(SOURCE_DB, dbCopy);
for (const suffix of ["-wal", "-shm"]) {
  if (fs.existsSync(SOURCE_DB + suffix)) fs.copyFileSync(SOURCE_DB + suffix, dbCopy + suffix);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/backend/server.mjs"], {
  env: { ...process.env, PORT: String(PORT), INVENTORY_B3_DB: dbCopy },
  stdio: "ignore",
});

async function waitHealth(tries = 80) {
  for (let i = 0; i < tries; i += 1) {
    try { const res = await fetch(`${BASE}/health`); if (res.ok) return; } catch { /* pas prêt */ }
    await sleep(250);
  }
  throw new Error("Serveur de contrôle indisponible.");
}

async function api(pathname, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${BASE}/api/v1${pathname}`, {
    method,
    headers: { accept: "application/json", origin: BASE, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* texte brut */ }
  return { status: res.status, data, headers: res.headers };
}

let chrome;
let cdp;
const results = { checkedAt: new Date().toISOString(), steps: [], errors: [] };
let failure = null;

try {
  await waitHealth();
  const login = await api("/auth/login", { method: "POST", body: { username: USERNAME, password: PASSWORD } });
  if (login.status !== 200) throw new Error(`Connexion API impossible (${login.status}).`);
  const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  results.steps.push({ step: "login-api", status: login.status });

  const cats = await api("/categories?limit=1", { cookie });
  const categoryId = cats.data?.items?.[0]?.id;
  if (!categoryId) throw new Error("Aucune catégorie pour créer l'équipement de test.");
  const serial = `CHECK-DEL-${Date.now()}`;
  const created = await api("/equipments", { method: "POST", cookie, body: { name: "Équipement de contrôle suppression", category_id: categoryId, serial } });
  if (created.status !== 201) throw new Error(`Création impossible (${created.status}).`);
  const id = created.data.equipment.id;
  results.steps.push({ step: "creation", id, serial, status: created.status });

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "delcheck-chrome-"));
  chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });

  async function waitJson(url, tries = 60) {
    for (let i = 0; i < tries; i += 1) {
      try { const res = await fetch(url); if (res.ok) return await res.json(); } catch { /* pas encore prêt */ }
      await sleep(250);
    }
    throw new Error(`CDP indisponible: ${url}`);
  }

  await waitJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
  let target;
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: "PUT" });
  target = await res.json();
  if (!target.webSocketDebuggerUrl) {
    const list = await waitJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
    target = list.find((t) => t.type === "page");
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    } else {
      for (const fn of listeners.get(msg.method) || []) fn(msg.params);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const on = (method, fn) => { const arr = listeners.get(method) || []; arr.push(fn); listeners.set(method, arr); };
  const evaluate = async (expression) => {
    const out = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text);
    return out.result?.value;
  };
  const waitFor = async (expression, label, timeout = 15000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(expression).catch(() => false)) return;
      await sleep(150);
    }
    throw new Error(`Timeout : ${label} — ${await evaluate("location.href").catch(() => "?")}`);
  };
  const boxOf = (expression) => evaluate(`(() => { const el = ${expression}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const click = async (box) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y, button: "none", clickCount: 0 });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
  };
  const screenshot = async (name) => {
    const metrics = await send("Page.getLayoutMetrics");
    const height = Math.min(Math.ceil(metrics.cssContentSize?.height ?? 900), 900);
    const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1440, height, scale: 1 } });
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  on("Runtime.exceptionThrown", (p) => results.errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
  on("Log.entryAdded", (p) => { if (p.entry?.level === "error") results.errors.push(p.entry.text); });

  await send("Page.navigate", { url: `${BASE}/login` });
  await waitFor("document.body.dataset.loginReady === '1' && !!document.querySelector('#loginForm')", "page de connexion");
  await evaluate(`(() => {
    const f = document.querySelector('#loginForm');
    f.querySelector('[name="username"]').value = ${JSON.stringify(USERNAME)};
    f.querySelector('[name="password"]').value = ${JSON.stringify(PASSWORD)};
    f.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await waitFor("location.pathname === '/' && !!document.querySelector('#nav .nav-item')", "accueil");
  results.steps.push({ step: "login-navigateur", ok: true });

  await send("Page.navigate", { url: `${BASE}/#/equipments/${id}` });
  await waitFor(`location.hash === '#/equipments/${id}'`, "fiche équipement");
  await waitFor("!!document.querySelector('#deleteEq')", "bouton Supprimer");
  const label = await evaluate("document.querySelector('#deleteEq').textContent.trim()");
  results.steps.push({ step: "bouton", label });
  await screenshot("04-fiche-avant-suppression");

  await click(await boxOf("document.querySelector('#deleteEq')"));
  await waitFor("!!document.querySelector('#confirmForm button[value=\"ok\"]')", "confirmation");
  results.steps.push({ step: "confirmation", message: await evaluate("document.querySelector('#confirmForm .modal-body p')?.textContent.trim()") });

  await click(await boxOf("document.querySelector('#confirmForm button[value=\"ok\"]')"));
  await waitFor("location.hash === '#/equipments'", "retour à la liste", 10000);
  await waitFor("!document.querySelector('#view .loading-block')", "liste chargée");
  results.steps.push({ step: "retour-liste", hash: await evaluate("location.hash"), toast: await evaluate("document.querySelector('.toast')?.textContent.trim() || ''") });
  await screenshot("05-liste-apres-suppression");

  const after = await api(`/equipments/${id}`, { cookie });
  results.steps.push({ step: "relecture-api", status: after.status });
  if (after.status !== 404) throw new Error(`La fiche existe encore (${after.status}).`);
} catch (err) {
  failure = err.message;
} finally {
  results.failure = failure;
  results.errors = results.errors.filter(Boolean);
  try { fs.writeFileSync(path.join(OUT, "delete-check.json"), JSON.stringify(results, null, 2)); } catch { /* ignoré */ }
  chrome?.kill("SIGKILL");
  server.kill("SIGKILL");
  await sleep(800);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10 }); } catch { /* profil ou base verrouillés : nettoyage non bloquant */ }
  console.log(JSON.stringify(results, null, 2));
  process.exit(failure ? 1 : 0);
}
