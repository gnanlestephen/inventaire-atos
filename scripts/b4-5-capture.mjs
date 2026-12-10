import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = "http://127.0.0.1:3210";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333;
const PASSWORD = "Recette-B4!2026";
const ids4 = JSON.parse(fs.readFileSync(path.resolve(".data/b4-seed-ids.json"), "utf8"));
const ids5 = JSON.parse(fs.readFileSync(path.resolve(".data/b4-5-recette-ids.json"), "utf8"));

const FOLDERS = {
  kits: path.resolve("docs/B4/CAPTURES_PARCOURS_MANIFESTES_KITS"),
  litiges: path.resolve("docs/B4/CAPTURES_PARCOURS_LITIGES_RECEPTION"),
  confirmation: path.resolve("docs/B4/CAPTURES_PARCOURS_CONFIRMATION"),
};
for (const d of Object.values(FOLDERS)) fs.mkdirSync(d, { recursive: true });

let OUT = FOLDERS.kits;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "b45-chrome-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try { const res = await fetch(url); if (res.ok) return await res.json(); } catch {}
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
async function waitFor(expression, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(150);
  }
  const snapshot = await evaluate(`JSON.stringify({href:location.href,hash:location.hash,route:document.querySelector('#view')?.dataset.route,text:document.querySelector('#view')?.innerText?.slice(0,160)})`).catch((e) => String(e));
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
  const viewText = await evaluate("document.querySelector('#view')?.innerText?.slice(0,120) || ''").catch(() => "");
  const title = await evaluate("document.querySelector('#pageTitle')?.textContent || document.title").catch(() => "");
  console.log(`  [${path.basename(OUT)}] ${name}.png — ${title} — ${String(viewText).replace(/\s+/g, " ").slice(0, 50)}`);
}

async function loginAdmin() {
  await navigate(`${BASE}/login`);
  await waitFor("document.body.dataset.loginReady === '1' && !!document.querySelector('#loginForm')", "login");
  await sleep(300);
  await evaluate(`(() => {
    const form = document.querySelector('#loginForm');
    form.querySelector('[name="username"]').value = 'recette.admin';
    form.querySelector('[name="password"]').value = ${JSON.stringify(PASSWORD)};
    form.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await waitFor("location.pathname === '/' && !!document.querySelector('#nav .nav-item')", "dashboard");
  await waitFor("!document.querySelector('#view .loading-block')", "dashboard load");
  await sleep(500);
}

async function go(hash) {
  const h = hash.startsWith("/") ? hash.slice(1) : hash;
  const targetHash = h.startsWith("#") ? h : `#${h}`;
  const current = await evaluate("location.hash");
  if (current === targetHash) await evaluate("window.dispatchEvent(new HashChangeEvent('hashchange'))");
  else await navigate(`${BASE}/${targetHash}`);
  const route = targetHash.replace(/^#\/?/, "").split("/")[0] || "dashboard";
  await waitFor(`Number(document.body.dataset.render || 0) >= 0 && document.querySelector('#view')?.dataset.route === ${JSON.stringify(route)} && !document.querySelector('#view .loading-block')`, route, 15000);
  await sleep(500);
}

try {
  await loginAdmin();

  // ---- Parcours manifestes kits ----
  OUT = FOLDERS.kits;
  await go("/#/kits");
  await shot("01-kits-liste");
  await go(`/#/kits/${ids4.kit}`);
  await shot("02-kit-fiche");
  await go(`/#/manifests/${ids5.manifestKitDraft}`);
  await shot("03-manifeste-kit-brouillon");
  await go(`/#/manifests/${ids5.manifestKitSealed}`);
  await shot("04-manifeste-kit-scelle-lecture-seule");
  await go(`/#/manifests/${ids5.manifestKitTransit}`);
  await shot("05-manifeste-kit-en-transit");
  // reception detail of a kit? use received manifest if exists none for kit; capture receptions list
  await go("/#/receptions");
  await shot("06-receptions-liste");

  // mobile
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await go(`/#/manifests/${ids5.manifestKitDraft}`);
  await shot("07-mobile-manifeste-kit-brouillon", { full: false });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- Parcours litiges réception ----
  OUT = FOLDERS.litiges;
  await go("/#/disputes");
  await shot("01-litiges-liste");
  await waitFor("!!document.querySelector('[data-open]')", "bouton ouvrir litige");
  await evaluate(`document.querySelector('[data-open]').click()`);
  await waitFor("!!document.querySelector('#modal[open]')", "modal litige");
  await sleep(400);
  await shot("03-litige-ouvert-detail");
  await evaluate("document.querySelector('#modal [data-close-modal]')?.click()");
  await sleep(300);
  await go(`/#/receptions/${ids5.receptionLitige}`);
  await shot("02-reception-detail-constat-absent");
  // mobile
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await go(`/#/receptions/${ids5.receptionLitige}`);
  await shot("04-mobile-reception-detail", { full: false });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- Parcours confirmation A_CONFIRMER ----
  OUT = FOLDERS.confirmation;
  await go(`/#/receptions/${ids5.receptionAconf}`);
  await shot("01-reception-detail-a-confirmer");
  // open modal
  await evaluate(`document.querySelector('[data-confirm="${ids5.receptionLineAconf}"]').click()`);
  await waitFor("!!document.querySelector('#modal[open] #modalForm')", "modal confirmation");
  await sleep(400);
  await shot("02-modal-confirmation");
  // submit confirmation
  await evaluate(`(() => {
    const form = document.querySelector('#modalForm');
    form.querySelector('[name="constat"]').value = 'RECU';
    form.querySelector('[name="comment"]').value = 'Contrôle effectué sur site : présent';
    form.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  await waitFor("!document.querySelector('#modal[open]')", "modal closed", 15000);
  await sleep(800);
  await go(`/#/receptions/${ids5.receptionAconf}`);
  await shot("03-reception-detail-apres-confirmation");
  // mobile
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await go(`/#/receptions/${ids5.receptionAconf}`);
  await shot("04-mobile-reception-detail", { full: false });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // network/console summary
  fs.writeFileSync(path.resolve("docs/B4/b4-5-capture-errors.json"), JSON.stringify({ errors }, null, 2));
  console.log(`\nCaptures terminées. Erreurs JS: ${errors.length}`);
  if (errors.length) { console.error(errors); process.exitCode = 1; }
} catch (error) {
  console.error("CAPTURE FAIL", error);
  fs.writeFileSync(path.resolve("docs/B4/b4-5-capture-errors.json"), JSON.stringify({ errors }, null, 2));
  process.exitCode = 1;
} finally {
  try { await cdp.send("Browser.close"); } catch {}
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" });
  else chrome.kill("SIGKILL");
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
