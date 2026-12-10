/* Tableau de bord simple : stock, défectueux par catégorie et kits à compléter. */
import { api } from "../api.js";
import { session } from "../session.js";
import { page, view, table, bindRowClicks, esc, fmtNumber, notice } from "../ui.js";

const safe = async (path, query, pick, fallback) => {
  try { const data = await api.get(path, query); return pick(data); } catch { return fallback; }
};

export async function dashboardView() {
  page({
    title: "Tableau de bord",
    sub: "Matériel du magasin, éléments défectueux et kits à compléter.",
    actions: session.canWrite("equipments") ? `<a class="btn btn-primary" href="#/equipments">Gérer le matériel</a>` : "",
  });

  const [parc, defauts, kitsIncomplets] = await Promise.all([
    session.canRead("equipments") ? safe("/reports/parc", { limit: 1 }, (d) => d, null) : Promise.resolve(null),
    session.canRead("equipments") ? safe("/reports/equipements-defectueux", {}, (d) => d, null) : Promise.resolve(null),
    session.canRead("kits") ? safe("/reports/kits-incomplets", { limit: 50 }, (d) => d, null) : Promise.resolve(null),
  ]);

  const total = parc?.total ?? 0;
  const enStock = parc?.summary?.disponibles ?? 0;
  const defectueux = defauts?.summary?.defectueux ?? 0;
  const incomplets = kitsIncomplets?.summary?.incomplets ?? 0;

  const kpi = (labelText, value, note, href, tone = "") => `<a class="kpi" href="${href}">
    <span class="kpi-label">${esc(labelText)}</span>
    <strong class="kpi-value">${fmtNumber(value)}</strong>
    <span class="kpi-note">${esc(note)}</span>
    <span class="kpi-icon ${tone}">${dashIcon(tone === "bad" ? "alert" : "box")}</span>
  </a>`;

  const kpis = `<div class="kpis">
    ${kpi("Équipements", total, "Tout le matériel enregistré", "#/equipments")}
    ${kpi("En stock", enStock, "Disponible au magasin", "#/equipments?statut_gestion=DISPONIBLE", "ok")}
    ${kpi("Défectueux", defectueux, "À réparer ou hors service", "#/equipments?defectueux=1", defectueux > 0 ? "bad" : "ok")}
    ${kpi("Kits à compléter", incomplets, "Composition incomplète", "#/kits", incomplets > 0 ? "warn" : "ok")}
  </div>`;

  const defautRows = (defauts?.items ?? []).filter((r) => r.total > 0);
  const defautTable = table({
    columns: [
      { label: "Catégorie", render: (r) => `<span class="strong">${esc(r.category)}</span>` },
      { label: "Défectueux", cls: "num", render: (r) => `<strong>${fmtNumber(r.defectueux)}</strong>` },
      { label: "Total", cls: "num", render: (r) => fmtNumber(r.total) },
      { label: "En stock", cls: "num", render: (r) => fmtNumber(r.en_stock) },
    ],
    rows: defautRows,
    emptyTitle: "Aucun matériel",
    emptyText: "Ajoutez des équipements pour voir les défectueux par catégorie.",
  });

  const kitRows = [...(kitsIncomplets?.items ?? [])].sort((a, b) => b.missing - a.missing);
  const kitTable = table({
    columns: [
      { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
      { label: "Kit", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
      { label: "Présents", cls: "num", render: (r) => `${r.components} / ${r.expected}` },
      { label: "Manquants", cls: "num", render: (r) => `<strong>${r.missing}</strong>` },
    ],
    rows: kitRows,
    emptyTitle: "Aucun kit à compléter",
    emptyText: "Tous les kits enregistrés ont leur composition complète.",
  });

  const cont = view(`
    ${total === 0 ? notice("Le stock est vide. Créez une catégorie, un emplacement, puis un équipement.", "warn") : ""}
    ${kpis}
    <div class="two-col">
      <article class="card"><div class="card-head"><h2>Défectueux par catégorie</h2><span class="hint">A_REPARER + HORS_SERVICE</span></div>
        ${defautTable}
        <p class="hint card-body">Cliquez une ligne pour ouvrir le matériel de la catégorie.</p>
      </article>
      <article class="card"><div class="card-head"><h2>Kits à compléter</h2><span class="hint">${kitRows.length}</span></div>
        ${kitTable}
        <p class="hint card-body">Présents / attendus. Le manque se compte par catégorie attendue. Cliquez une ligne pour voir le détail.</p>
      </article>
    </div>`);

  bindRowClicks(cont, defautRows, (r) => { location.hash = `#/equipments?category_id=${r.category_id}`; });
  bindRowClicks(cont, kitRows, (r) => { location.hash = `#/kits/${r.id}`; });
}

function dashIcon(name) {
  const p = {
    box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    alert: '<path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${p[name] || p.box}</svg>`;
}
