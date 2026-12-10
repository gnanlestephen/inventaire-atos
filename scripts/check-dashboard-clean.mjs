/**
 * Contrôle du tableau de bord : les cartes sont des liens et un clic souris ouvre la page.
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
const OUT = path.resolve("docs/B4/CAPTURES_DASHBOARD");
fs.mkdirSync(OUT, { recursive: true });

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "dash-chrome-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try { const res = await fetch(url); if (res.ok) return await res.json(); } catch { /* pas encore prêt */ }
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
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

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
  const snap = await evaluate("JSON.stringify({hash:location.hash,route:document.querySelector('#view')?.dataset.route,text:document.querySelector('#view')?.innerText?.slice(0,160)})").catch((e) => String(e));
  throw new Error(`Timeout: ${labelText} — ${snap}`);
}
async function shot(name) {
  const metrics = await cdp.send("Page.getLayoutMetrics");
  const height = Math.min(Math.ceil(metrics.cssContentSize?.height ?? 900), 2600);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height, scale: 1 } });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, "base64"));
}
async function clickAt(x, y) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", clickCount: 0 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

const results = { checkedAt: new Date().toISOString(), kpis: [], clicks: [], errors: [] };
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
  await waitFor("!document.querySelector('#view .loading-block') && document.querySelector('#view')?.dataset.route === 'dashboard'", "tableau de bord");
  await sleep(600);
  await shot("01-dashboard");

  // 1. Les cartes sont bien des liens, avec une destination.
  results.kpis = await evaluate(`Array.from(document.querySelectorAll('#view a.kpi')).map((a) => ({ label: a.querySelector('.kpi-label')?.textContent.trim(), href: a.getAttribute('href'), value: a.querySelector('.kpi-value')?.textContent.trim() }))`);
  const notLinks = await evaluate("document.querySelectorAll('#view .kpi:not(a)').length");
  if (notLinks > 0) throw new Error(`${notLinks} carte(s) ne sont pas des liens`);
  if (!results.kpis.length) throw new Error("Aucune carte KPI trouvée");
  for (const k of results.kpis) if (!k.href || !k.href.startsWith("#/")) throw new Error(`Carte sans destination : ${k.label}`);

  // 2. Un vrai clic souris sur la première carte ouvre la page.
  const box = await evaluate(`(() => { const r = document.querySelector('#view a.kpi').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await clickAt(box.x, box.y);
  await waitFor("document.querySelector('#view')?.dataset.route === 'equipments'", "clic carte Équipements");
  await waitFor("!document.querySelector('#view .loading-block')", "contenu Équipements");
  results.clicks.push({ label: results.kpis[0].label, href: results.kpis[0].href, route: "equipments", hash: await evaluate("location.hash"), hasContent: await evaluate("!!document.querySelector('#view table, #view .empty')") });
  await sleep(500);
  await shot("02-equipements");

  // 2b. La fiche du premier équipement s'ouvre et montre les champs techniques.
  const openBtn = await evaluate(`(() => { const b = document.querySelector('#view [data-open]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (openBtn) {
    await clickAt(openBtn.x, openBtn.y);
    await waitFor("location.hash.startsWith('#/equipments/')", "fiche équipement");
    await waitFor("!document.querySelector('#view .loading-block')", "contenu fiche équipement");
    results.detail = await evaluate("JSON.stringify({ hash: location.hash, text: document.querySelector('#view').innerText.slice(0, 400) })");
    await sleep(400);
    await shot("03-fiche-equipement");
  }

  // 3. Chaque autre carte ouvre une page avec du contenu, sans erreur.
  for (const k of results.kpis.slice(1)) {
    await navigate(`${BASE}/#/dashboard`);
    await waitFor("document.querySelector('#view')?.dataset.route === 'dashboard' && !document.querySelector('#view .loading-block')", "retour tableau de bord");
    await navigate(`${BASE}/${k.href}`);
    const route = k.href.replace(/^#\//, "").split(/[/?]/)[0];
    await waitFor(`document.querySelector('#view')?.dataset.route === ${JSON.stringify(route)}`, `carte ${k.label}`);
    await waitFor("!document.querySelector('#view .loading-block')", `contenu ${k.label}`);
    const hasError = await evaluate("!!document.querySelector('#view .notice.bad')");
    const hasContent = await evaluate("!!document.querySelector('#view table, #view .empty, #view .kpis, #view .card')");
    results.clicks.push({ label: k.label, href: k.href, route, hash: await evaluate("location.hash"), hasContent, hasError });
    if (hasError) throw new Error(`Erreur affichée sur ${k.label}`);
    if (!hasContent) throw new Error(`Page vide pour ${k.label}`);
  }
} catch (err) {
  results.failure = err.message;
} finally {
  results.errors = errors;
  chrome.kill("SIGKILL");
  fs.writeFileSync(path.resolve("docs/B4/dashboard-check.json"), JSON.stringify(results, null, 2));
  await sleep(500);
  // Le profil Chrome peut rester verrouillé un instant sous Windows : le nettoyage n'est pas bloquant.
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* ignoré */ }
  console.log(JSON.stringify(results, null, 2));
  process.exit(results.failure ? 1 : 0);
}
