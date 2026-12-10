/* B4.4 — 17 rapports serveur, filtres réels, export CSV plafonné. */
import { api, download } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindPager, pager, badge, esc, fmtNumber, field, notice, toast, $, $$, emptyState,
} from "../ui.js";
import { getCategories, getLocations, setHashQuery, qsFilter, byId } from "./shared.js";

const MODULE_LABELS = {
  equipments: "Parc", locations: "Référentiels", kits: "Kits", teams: "Équipes",
  assignments: "Affectations", movements: "Mouvements", returns: "Retours", resolutions: "Résolutions",
  disputes: "Litiges", maintenance: "Maintenance", inventories: "Inventaires", consumables: "Consommables",
};

export async function reportsView() {
  const data = await api.get("/reports");
  page({ title: "Rapports & exports", sub: "Toutes les valeurs sont calculées par le backend à partir des données enregistrées." });

  const readable = data.reports.filter((r) => r.readable);
  const groups = {};
  for (const r of readable) (groups[MODULE_LABELS[r.module] || r.module] ||= []).push(r);

  view(`
    <div class="notice mb-16"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg>
      <div>Les exports CSV sont limités à <strong>5 000 lignes</strong>. Un export tronqué est signalé après téléchargement. Aucun export PDF ou XLSX n'est disponible.</div>
    </div>
    ${Object.entries(groups).map(([group, list]) => `<article class="card"><div class="card-head"><h2>${esc(group)}</h2><span class="hint">${list.length} rapport(s)</span></div>
      <div class="card-body"><div class="three-col">${list.map((r) => `<a class="card" style="display:block;padding:14px 16px" href="#/reports/${r.key}">
        <div class="strong">${esc(r.title)}</div>
        <div class="hint mt-8">${r.columns.length} colonnes · ${r.filters.length} filtre(s)</div>
      </a>`).join("")}</div></div></article>`).join("")}
    ${readable.length === 0 ? emptyState("Aucun rapport accessible", "Votre rôle ne donne accès à aucun module de rapport.") : ""}`);
}

export async function reportDetail(params) {
  const key = params.key;
  const [list, categories, locations] = await Promise.all([api.get("/reports"), getCategories(), getLocations()]);
  const def = list.reports.find((r) => r.key === key);
  if (!def) throw Object.assign(new Error("Rapport inconnu."), { status: 404 });
  if (!def.readable) throw Object.assign(new Error("Rapport non autorisé pour votre rôle."), { status: 403 });

  const filters = {};
  for (const f of def.filters) filters[f.name] = qsFilter(f.name);

  const query = { ...filters, page: Number(params.page || 1), limit: 50 };
  const data = await api.get(`/reports/${key}`, query);
  const canExport = session.can("reports", "export");

  page({
    title: data.title,
    sub: `${data.total} ligne(s) · filtre appliqué aux données enregistrées`,
    actions: `<a class="btn" href="#/reports">← Rapports</a>
      ${canExport ? `<button class="btn btn-primary" id="exportBtn">Exporter CSV (max 5 000)</button>` : ""}`,
  });

  const filterHtml = def.filters.length ? `<div class="card mb-16"><div class="card-body"><div class="filters">
    ${def.filters.map((f) => filterField(f, filters[f.name], categories, locations)).join("")}
    <div class="row"><button class="btn btn-primary" id="applyFilters">Appliquer</button><button class="btn" id="resetFilters">Réinitialiser</button></div>
  </div></div></div>` : "";

  const summaryHtml = data.summary && typeof data.summary === "object" && !Array.isArray(data.summary)
    ? `<div class="kpis" style="grid-template-columns:repeat(${Math.min(4, Math.max(1, Object.keys(data.summary).length))},minmax(0,1fr))">
        ${Object.entries(data.summary).map(([k, v]) => `<article class="kpi"><span class="kpi-label">${esc(prettyKey(k))}</span><strong class="kpi-value">${typeof v === "number" ? fmtNumber(v) : esc(v ?? "—")}</strong><span class="kpi-note">Issu de la base</span></article>`).join("")}
      </div>` : "";

  const columns = data.columns.map((c) => ({
    label: c.label,
    render: (row) => renderCell(c.key, row[c.key], categories, locations),
  }));

  const cont = view(`${summaryHtml}${filterHtml}
    <article class="card"><div class="card-head"><h2>Résultats</h2><span class="hint">${data.grouped ? `${data.total} groupe(s)` : `${fmtNumber(data.total)} ligne(s)`}</span></div>
      ${table({ columns, rows: data.items, emptyTitle: "Aucune donnée", emptyText: "Aucun enregistrement ne correspond aux filtres." })}
      ${!data.grouped && data.items.length ? pager(data.page, data.limit, data.total) : ""}
    </article>
    <p class="hint mt-16">${canExport ? "L'export reprend exactement les filtres appliqués et laisse une trace dans l'audit." : "Votre rôle peut consulter ce rapport mais pas exporter."}</p>`);

  bindPager(cont, data.page, data.limit, data.total, (n) => { setHashQuery({ ...filters, page: n }); });
  $("#applyFilters")?.addEventListener("click", () => {
    const next = {};
    for (const f of def.filters) {
      const el = document.querySelector(`[name="rf_${f.name}"]`);
      if (!el) continue;
      next[f.name] = f.type === "flag" ? (el.checked ? "1" : "") : el.value;
    }
    setHashQuery({ ...next, page: 1 });
  });
  $("#resetFilters")?.addEventListener("click", () => { location.hash = `#/reports/${key}`; });
  $("#exportBtn")?.addEventListener("click", async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    const original = btn.textContent;
    btn.textContent = "Export…";
    try {
      const filename = await download(`/reports/${key}/export`, filters);
      toast(`Export ${filename} téléchargé (${fmtNumber(data.total)} ligne(s) au total, plafond 5 000).`, "ok", 7000);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  });
}

function prettyKey(key) {
  return String(key).replaceAll("_", " ");
}

function filterField(f, value, categories, locations) {
  const name = `rf_${f.name}`;
  const labelText = {
    q: "Recherche", category_id: "Catégorie", location_id: "Emplacement", statut_gestion: "Statut",
    etat_physique: "État physique", presence: "Présence", status: "Statut", type: "Type",
    from: "Du", to: "Au", low_stock: "Stock bas", active: "Actif", kind: "Type",
    priority: "Priorité", resolution_type: "Type de résolution", object_type: "Type d'objet",
    consumable_id: "Consommable", category: "Catégorie",
  }[f.name] || prettyKey(f.name);

  if (f.type === "enum") {
    return `<label class="field"><span>${esc(labelText)}</span><select class="select" name="${name}">
      <option value="">Tous</option>${(f.values || []).map((v) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(v)}</option>`).join("")}
    </select></label>`;
  }
  if (f.type === "date") {
    return `<label class="field"><span>${esc(labelText)}</span><input class="input" type="date" name="${name}" value="${esc(value)}" /></label>`;
  }
  if (f.type === "flag") {
    return `<label class="field"><span>${esc(labelText)}</span><select class="select" name="${name}"><option value="">Tous</option><option value="1" ${value ? "selected" : ""}>Oui</option></select></label>`;
  }
  if (f.type === "int") {
    let options = null;
    if (f.name.includes("location")) options = [{ value: "", label: "Tous" }, ...locations.map((l) => ({ value: l.id, label: l.name }))];
    if (f.name.includes("category")) options = [{ value: "", label: "Toutes" }, ...categories.map((c) => ({ value: c.id, label: c.name }))];
    if (options) {
      return `<label class="field"><span>${esc(labelText)}</span><select class="select" name="${name}">${options.map((o) => `<option value="${o.value}" ${String(o.value) === String(value) ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`;
    }
    return `<label class="field"><span>${esc(labelText)} (identifiant)</span><input class="input" type="number" min="1" name="${name}" value="${esc(value)}" /></label>`;
  }
  return `<label class="field"><span>${esc(labelText)}</span><input class="input" name="${name}" value="${esc(value)}" /></label>`;
}

function renderCell(key, value, categories, locations) {
  if (value === null || value === undefined || value === "") return `<span class="muted">—</span>`;
  if (key === "is_active") return badge(value ? "ACTIF" : "INACTIF");
  if (/statut|status|presence|etat_physique|stock_status|type$|constat|priority|resolution_type/.test(key) && typeof value === "string") {
    return badge(value);
  }
  if (key === "location_id") return esc(byId(locations, value)?.name || value);
  if (key === "category_id") return esc(byId(categories, value)?.name || value);
  if (typeof value === "number") return fmtNumber(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(String(value))) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? esc(value) : new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(d);
  }
  return esc(value);
}
