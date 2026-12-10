/* ATOS INVENTORY — B4. Amorçage, navigation et routes. */
import { api, onUnauthorized } from "./js/api.js";
import { session, logout } from "./js/session.js";
import { route, startRouter } from "./js/router.js";
import { $, toast, label } from "./js/ui.js";
import { dashboardView } from "./js/views/dashboard.js";
import { equipmentsView, equipmentDetail, categoriesView } from "./js/views/parc.js";
import { kitModelsView, kitModelDetail, kitsView, kitDetail } from "./js/views/kits.js";
import { consumablesView, consumableDetail } from "./js/views/consumables.js";
import { usersView } from "./js/views/admin.js";

const NAV = [
  { group: "Pilotage", items: [{ key: "dashboard", label: "Tableau de bord", icon: "grid" }] },
  {
    group: "Parc",
    items: [
      { key: "equipments", label: "Équipements", module: "equipments", icon: "box" },
      { key: "kits", label: "Kits", module: "kits", icon: "package" },
      { key: "kit-models", label: "Modèles de kits", module: "kit_models", icon: "copy" },
      { key: "categories", label: "Catégories & emplacements", module: "categories", icon: "tag" },
    ],
  },
  { group: "Stock", items: [{ key: "consumables", label: "Consommables", module: "consumables", icon: "drop" }] },
  { group: "Administration", items: [{ key: "users", label: "Utilisateurs", module: "users", icon: "shield" }] },
];

const ICONS = {
  grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  tag: '<path d="M20 12 12 20l-9-9V4h7l10 8Z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  package: '<path d="m12 2 10 5-10 5L2 7l10-5Zm0 10L2 7v10l10 5 10-5V7l-10 5Z"/>',
  user: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7 0a3 3 0 1 0 0-6M22 21v-2a3 3 0 0 0-2.24-2.9"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm-1 1v5h5M9 13h6M9 17h4"/>',
  inbox: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
  clipboard: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9 2 2 4-4"/>',
  alert: '<path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/>',
  drop: '<path d="M12 2s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  history: '<path d="M12 8v5l3 2M3 12a9 9 0 1 0 9-9 9 9 0 0 0-9 9Z"/>',
  chart: '<path d="M3 3v18h18M7 15v3M12 9v9M17 5v13"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16c.5-1.5 1.4-2 2.5-2s2 .5 2.5 2M15 10h3M15 14h3"/>',
};

const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`;

function buildNav() {
  const nav = $("#nav");
  nav.innerHTML = NAV.map((group) => {
    const items = group.items.filter((item) => !item.module || session.canRead(item.module));
    if (!items.length) return "";
    return `<p class="nav-group">${group.group}</p>` + items.map((item) =>
      `<a class="nav-item" href="#/${item.key}" data-route="${item.key}">${svg(item.icon)}${item.label}</a>`).join("");
  }).join("");
}

function fillUser() {
  const user = session.user;
  const name = user?.display_name || user?.username || "—";
  $("#userName").textContent = name;
  $("#userRole").textContent = label(session.role);
  $("#userInitials").textContent = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "—";
}

function wireShell() {
  $("#logoutBtn").addEventListener("click", async () => {
    try { await logout(); } finally { location.replace("/login"); }
  });
  const sidebar = $("#sidebar");
  const scrim = $("#scrim");
  const closeMenu = () => { sidebar.classList.remove("open"); scrim.hidden = true; };
  $("#menuBtn").addEventListener("click", () => { sidebar.classList.add("open"); scrim.hidden = false; });
  scrim.addEventListener("click", closeMenu);
  $("#nav").addEventListener("click", (e) => { if (e.target.closest(".nav-item")) closeMenu(); });

  window.addEventListener("offline", () => toast("Connexion perdue. Les actions seront refusées.", "error", 6000));
}

route("/dashboard", dashboardView);

route("/equipments", equipmentsView, { module: "equipments" });
route("/equipments/:id", equipmentDetail, { module: "equipments" });
route("/categories", categoriesView, { module: "categories" });

route("/kit-models", kitModelsView, { module: "kit_models" });
route("/kit-models/:id", kitModelDetail, { module: "kit_models" });
route("/kits", kitsView, { module: "kits" });
route("/kits/:id", kitDetail, { module: "kits" });

route("/consumables", consumablesView, { module: "consumables" });
route("/consumables/:id", consumableDetail, { module: "consumables" });

route("/users", usersView, { module: "users" });

onUnauthorized(() => {
  session.clear();
  location.replace("/login");
});

async function boot() {
  try {
    // /auth/state répond toujours 200 : évite un 401 inutile avant la redirection.
    const state = await api.get("/auth/state");
    if (!state.user) { location.replace("/login"); return; }
    const user = await session.load();
    if (!user) { location.replace("/login"); return; }
    fillUser();
    buildNav();
    wireShell();
    await startRouter();
  } catch (err) {
    document.querySelector("#view").innerHTML = `<div class="card"><div class="card-body">
      <div class="notice bad">Le serveur est injoignable. Vérifiez qu'il est démarré, puis rechargez la page.</div>
      <p class="mt-16"><button class="btn btn-primary" onclick="location.reload()">Recharger</button></p>
    </div></div>`;
    console.error(err);
  }
}

boot();
