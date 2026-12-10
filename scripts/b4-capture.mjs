/**
 * B4 — captures d'écran réelles via Chrome headless et CDP (sans dépendance).
 * Suppose le serveur B3 démarré avec la base de recette et le seed exécuté.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.B4_BASE || "http://127.0.0.1:3410";
const OUT = path.resolve("docs/B4/CAPTURES_ECRANS_B4");
const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9333;
const PASSWORD = "Recette-B4!2026";
const ids = JSON.parse(fs.readFileSync(path.resolve(".data/b4-seed-ids.json"), "utf8"));

fs.mkdirSync(OUT, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "b4-chrome-"));
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars",
  "--window-size=1440,900", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try { const res = await fetch(url); if (res.ok) return await res.json(); } catch { /* pas prêt */ }
    await sleep(250);
  }
  throw new Error(`CDP indisponible: ${url}`);
}

const version = await waitJson(`http://127.0.0.1:${PORT}/json/version`);
let target;
try {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" });
  target = await res.json();
} catch {
  target = await waitJson(`http://127.0.0.1:${PORT}/json/new?about:blank`);
}
if (!target.webSocketDebuggerUrl) {
  const list = await waitJson(`http://127.0.0.1:${PORT}/json/list`);
  target = list.find((t) => t.type === "page");
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message}`)); else p.resolve(msg.result);
      } else {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    };
  }
  on(method, fn) { const arr = this.listeners.get(method) || []; arr.push(fn); this.listeners.set(method, arr); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

const cdp = new CDP(target.webSocketDebuggerUrl);
await cdp.ready;
await cdp.send("Page.enable");
await cdp.send("Runtime.enable");
await cdp.send("Log.enable");
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const errors = [];
let currentScreen = "startup";
cdp.on("Runtime.exceptionThrown", (p) => errors.push({ screen: currentScreen, type: "exception", text: p.exceptionDetails?.exception?.description || p.exceptionDetails?.text }));
cdp.on("Log.entryAdded", (p) => { if (p.entry?.level === "error") errors.push({ screen: currentScreen, type: "log", text: p.entry.text, url: p.entry.url }); });
cdp.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") errors.push({ screen: currentScreen, type: "console", text: (p.args || []).map((a) => a.value ?? a.description).join(" ") }); });

async function evaluate(expression) {
  const res = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text + " " + (res.exceptionDetails.exception?.description || ""));
  return res.result?.value;
}

async function navigate(url) {
  await cdp.send("Page.navigate", { url });
  for (let i = 0; i < 80; i += 1) {
    await sleep(120);
    const state = await evaluate("document.readyState").catch(() => "loading");
    if (state === "complete" || state === "interactive") break;
  }
}

async function waitFor(expression, label, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(150);
  }
  const snapshot = await evaluate(`JSON.stringify({ loginReady: document.body.dataset.loginReady, href: location.href, hash: location.hash, path: location.pathname, route: document.querySelector('#view')?.dataset.route, text: document.querySelector('#view')?.innerText?.slice(0,200), title: document.querySelector('#pageTitle')?.textContent })`).catch((e) => String(e));
  throw new Error(`Timeout: ${label} — ${snapshot}`);
}

async function shot(name, { full = true } = {}) {
  currentScreen = name;
  let params = { format: "png" };
  if (full) {
    const metrics = await cdp.send("Page.getLayoutMetrics");
    const height = Math.min(Math.ceil(metrics.cssContentSize?.height ?? 900), 2600);
    params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height, scale: 1 } };
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, "base64"));
  const viewText = await evaluate("document.querySelector('#view')?.innerText?.slice(0,160) || ''").catch(() => "");
  const title = await evaluate("document.querySelector('#pageTitle')?.textContent || document.title").catch(() => "");
  console.log(`  capture ${name}.png — ${title} — ${String(viewText).replace(/\s+/g, " ").slice(0, 60)}`);
  return { name, title, chars: String(viewText).length };
}

const report = { base: BASE, chrome: version.Browser, generated_at: new Date().toISOString(), screens: [], errors: [] };

try {
  // Page de connexion (avant session)
  currentScreen = "login";
  await navigate(`${BASE}/login`);
  await waitFor("document.body.dataset.loginReady === '1' && !!document.querySelector('#loginForm')", "formulaire de connexion");
  await sleep(400);
  report.screens.push(await shot("01-connexion", { full: false }));

  // Connexion réelle via l'interface
  currentScreen = "login-submit";
  await evaluate(`(() => {
    const form = document.querySelector('#loginForm');
    form.querySelector('[name="username"]').value = 'recette.admin';
    form.querySelector('[name="password"]').value = ${JSON.stringify(PASSWORD)};
    form.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await waitFor("location.pathname === '/' && !!document.querySelector('#nav .nav-item')", "tableau de bord après connexion", 15000);
  await waitFor("!document.querySelector('#view .loading-block')", "chargement du tableau de bord");

  const screens = [
    ["02-tableau-de-bord", "/#/dashboard", true],
    ["03-equipements-liste", "/#/equipments", true],
    ["04-equipement-fiche", `/#/equipments/6`, true],
    ["05-kits-liste", "/#/kits", true],
    ["06-kit-fiche", `/#/kits/${ids.kit}`, true],
    ["07-affectations", "/#/assignments", true],
    ["08-manifeste-reception", `/#/manifests/${ids.manifestReceived}`, true],
    ["09-manifeste-brouillon", `/#/manifests/${ids.manifestDraft}`, true],
    ["10-retour-ouvert", `/#/returns/${ids.returnOpen}`, true],
    ["11-maintenance-verifiee", `/#/maintenance/${ids.maintenance}`, true],
    ["12-inventaire", `/#/inventories/${ids.inventory}`, true],
    ["13-consommables", "/#/consumables", true],
    ["14-consommable-fiche", `/#/consumables/${ids.consumable}`, true],
    ["15-rapports", "/#/reports", true],
    ["16-rapport-parc", "/#/reports/parc", true],
    ["17-equipes", "/#/teams", true],
    ["18-categories", "/#/categories", true],
    ["19-utilisateurs", "/#/users", true],
    ["20-audit", "/#/audit", true],
  ];
  for (const [name, hash, full] of screens) {
    const route = hash.replace(/^\/?#\//, "").split("/")[0] || "dashboard";
    const before = Number(await evaluate("document.body.dataset.render || 0"));
    const target = hash.replace(/^\//, "");
    const current = await evaluate("location.hash");
    if (current === target) await evaluate("window.dispatchEvent(new HashChangeEvent('hashchange'))");
    else await navigate(`${BASE}${hash}`);
    await waitFor(`Number(document.body.dataset.render || 0) > ${before} && document.querySelector('#view')?.dataset.route === ${JSON.stringify(route)} && !document.querySelector('#view .loading-block')`, name, 15000);
    await sleep(450);
    report.screens.push(await shot(name, { full }));
  }

  // Formulaire de création (modale réelle)
  await navigate(`${BASE}/#/equipments`);
  await waitFor("document.querySelector('#view')?.dataset.route === 'equipments' && !document.querySelector('#view .loading-block') && !!document.querySelector('#newEquipment')", "bouton nouvel équipement");
  await sleep(300);
  await evaluate("document.querySelector('#newEquipment').click()");
  await waitFor("!!document.querySelector('#modal[open] #modalForm')", "modale de création");
  await sleep(350);
  report.screens.push(await shot("21-formulaire-creation-equipement", { full: false }));
  await evaluate("document.querySelector('#modal').close()");

  // Responsive
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await navigate(`${BASE}/#/dashboard`);
  await waitFor("!document.querySelector('#view .loading-block')", "dashboard mobile");
  await sleep(450);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 1 } });
  fs.writeFileSync(path.join(OUT, "22-responsive-dashboard.png"), Buffer.from(data, "base64"));
  report.screens.push({ name: "22-responsive-dashboard", title: "Tableau de bord (390×844)" });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // Contrôle des permissions frontend avec un autre rôle (magasinier).
  currentScreen = "role-check";
  await evaluate("fetch('/api/v1/auth/logout', { method: 'POST' }).then(() => true)").catch(() => {});
  const loginStatus = await evaluate(`fetch('/api/v1/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'recette.mag', password: ${JSON.stringify(PASSWORD)} })
  }).then((r) => r.status)`);
  if (loginStatus !== 200) throw new Error(`connexion magasinier: HTTP ${loginStatus}`);
  await navigate(`${BASE}/`);
  await waitFor("location.pathname === '/' && !!document.querySelector('#nav .nav-item')", "connexion magasinier", 15000);
  await sleep(1500);
  const magCheck = await evaluate(`JSON.stringify({
    hasUsers: !!document.querySelector('[data-route="users"]'),
    hasAudit: !!document.querySelector('[data-route="audit"]'),
    hasConsumables: !!document.querySelector('[data-route="consumables"]'),
    role: document.querySelector('#userRole')?.textContent
  })`);
  report.roleCheck = JSON.parse(magCheck);
  await navigate(`${BASE}/#/reports/parc`);
  await waitFor("document.querySelector('#view')?.dataset.route === 'reports' && !document.querySelector('#view .loading-block')", "rapport magasinier", 15000);
  await sleep(400);
  report.exportButtonForMagasinier = await evaluate("!!document.querySelector('#exportBtn')");
  report.screens.push(await shot("23-rapport-magasinier", { full: false }));

  await navigate(`${BASE}/#/users`);
  await waitFor("document.querySelector('#pageTitle')?.textContent === 'Accès refusé'", "refus utilisateurs", 10000);
  report.accessDeniedShown = true;
  report.screens.push(await shot("24-acces-refuse-utilisateurs", { full: false }));

  report.errors = errors;
  fs.writeFileSync(path.resolve("docs/B4/CAPTURES_ECRANS_B4/browser-report.json"), JSON.stringify(report, null, 2));
  console.log(`\nCaptures: ${report.screens.length}. Erreurs JavaScript: ${errors.length}.`);
  if (errors.length) { console.error(errors); process.exitCode = 1; }
} catch (error) {
  console.error("CAPTURE FAIL", error);
  report.errors = errors;
  try { fs.writeFileSync(path.resolve("docs/B4/CAPTURES_ECRANS_B4/browser-report.json"), JSON.stringify(report, null, 2)); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  try { await cdp.send("Browser.close"); } catch { /* ignore */ }
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" });
  else chrome.kill("SIGKILL");
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}
