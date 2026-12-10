/**
 * Contrôle du rendu mobile 390x844 : tableau de bord et pages ouvertes par les cartes.
 * Prérequis : serveur sur http://127.0.0.1:3210 avec la base de recette.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://127.0.0.1:3210";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333;
const PASSWORD = "Recette-B4!2026";
const WIDTH = 390;
const HEIGHT = 844;
const OUT = path.resolve("docs/B4/CAPTURES_MOBILE");
fs.mkdirSync(OUT, { recursive: true });

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mob-chrome-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", `--window-size=${WIDTH},${HEIGHT}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try { const res = await fetch(url); if (res.ok) return await res.json(); } catch { /* pas prêt */ }
    await sleep(250);
  }
  throw new Error(`CDP indisponible: ${url}`);
}

await waitJson(`http://127.0.0.1:${PORT}/json/version`);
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
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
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
await cdp.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

const errors = [];
cdp.on("Runtime.exceptionThrown", (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
cdp.on("Log.entryAdded", (p) => { if (p.entry?.level === "error") errors.push(p.entry.text); });
cdp.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") errors.push((p.args || []).map((a) => a.value ?? a.description).join(" ")); });

async function evaluate(expression) {
  const res = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text + " " + (res.exceptionDetails.exception?.description || ""));
  return res.result?.value;
}
async function navigate(url) {
  await cdp.send("Page.navigate", { url });
  for (let i = 0; i < 80; i += 1) {
    await sleep(120);
    if (["complete", "interactive"].includes(await evaluate("document.readyState").catch(() => "loading"))) break;
  }
}
async function waitFor(expression, labelText, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(150);
  }
  throw new Error(`Timeout: ${labelText}`);
}
async function shot(name, { viewport = false } = {}) {
  let params = { format: "png" };
  if (!viewport) {
    const metrics = await cdp.send("Page.getLayoutMetrics");
    const height = Math.ceil(metrics.cssContentSize?.height ?? HEIGHT);
    params = { ...params, captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 } };
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, "base64"));
}
async function tapAt(x, y) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
const overflow = () => evaluate(`(() => {
  const de = document.documentElement;
  // Un conteneur dont scrollWidth dépasse clientWidth laisse du contenu sortir de sa boîte.
  const spill = Array.from(document.querySelectorAll('#view .card, #view .toolbar')).filter((el) => el.scrollWidth > el.clientWidth + 1)
    .slice(0, 5).map((el) => ({ cls: String(el.className).slice(0, 30), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, spill };
})()`);

const results = { checkedAt: new Date().toISOString(), viewport: `${WIDTH}x${HEIGHT}`, pages: [], errors: [] };
try {
  await navigate(`${BASE}/login`);
  await waitFor("document.body.dataset.loginReady === '1' && !!document.querySelector('#loginForm')", "login");
  await evaluate(`(() => {
    const f = document.querySelector('#loginForm');
    f.querySelector('[name="username"]').value = 'recette.admin';
    f.querySelector('[name="password"]').value = ${JSON.stringify(PASSWORD)};
    f.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await waitFor("location.pathname === '/' && !!document.querySelector('#nav .nav-item')", "accueil");
  await waitFor("document.querySelector('#view')?.dataset.route === 'dashboard' && !document.querySelector('#view .loading-block')", "tableau de bord");
  await sleep(600);
  await shot("01-dashboard");
  results.pages.push({ page: "dashboard", ...(await overflow()) });

  // Menu mobile : ouverture au bouton, fermeture après un clic sur un lien.
  const menuBtn = await evaluate(`(() => { const r = document.querySelector('#menuBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await tapAt(menuBtn.x, menuBtn.y);
  await sleep(450);
  await shot("02-menu-ouvert", { viewport: true });
  const menuOpen = await evaluate("!document.querySelector('#sidebar').classList.contains('open') ? false : (() => { const r = document.querySelector('#sidebar').getBoundingClientRect(); return r.x >= 0 && Math.round(r.width); })()");
  const scrimVisible = await evaluate("!document.querySelector('#scrim').hidden");
  results.menu = { menuBtnVisible: await evaluate("getComputedStyle(document.querySelector('#menuBtn')).display !== 'none'"), open: menuOpen, scrimVisible };
  await evaluate("document.querySelector('#scrim').click()");
  await sleep(350);

  // Chaque carte : ouverture par tap, un écran par page.
  const kpis = await evaluate(`Array.from(document.querySelectorAll('#view a.kpi')).map((a) => ({ label: a.querySelector('.kpi-label').textContent.trim(), href: a.getAttribute('href') }))`);
  results.kpis = kpis;
  const first = await evaluate(`(() => { const r = document.querySelector('#view a.kpi').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await tapAt(first.x, first.y);
  await waitFor("document.querySelector('#view')?.dataset.route === 'equipments'", "tap équipements");
  await waitFor("!document.querySelector('#view .loading-block')", "contenu équipements");
  await sleep(500);
  await shot("03-equipements");
  results.pages.push({ page: "equipements (tap carte 1)", ...(await overflow()) });

  const screens = [
    ["non-localises", "#/equipments?presence=NON_LOCALISE", "equipments"],
    ["kits", "#/kits", "kits"],
    ["categories", "#/categories", "categories"],
    ["consommables", "#/consumables", "consumables"],
    ["modeles", "#/kit-models", "kit-models"],
  ];
  for (const [name, hash, route] of screens) {
    await navigate(`${BASE}/${hash}`);
    await waitFor(`document.querySelector('#view')?.dataset.route === ${JSON.stringify(route)}`, name);
    await waitFor("!document.querySelector('#view .loading-block')", `contenu ${name}`);
    await sleep(500);
    await shot(`0${screens.findIndex((s) => s[0] === name) + 4}-${name}`);
    results.pages.push({ page: name, ...(await overflow()) });
  }
} catch (err) {
  results.failure = err.message;
} finally {
  results.errors = errors;
  chrome.kill("SIGKILL");
  fs.writeFileSync(path.resolve("docs/B4/mobile-check.json"), JSON.stringify(results, null, 2));
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* ignoré */ }
  console.log(JSON.stringify(results, null, 2));
  process.exit(results.failure ? 1 : 0);
}
