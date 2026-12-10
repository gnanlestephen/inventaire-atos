/* B4.4 — Consommables : stocks non sérialisés, mouvements tracés. */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindRowClicks, badge, label, esc, fmtDateTime, field, fmtNumber,
  confirmAction, infoRow, notice, toast, $, $$, bindPager, pager,
} from "../ui.js";
import { getLocations, byId, modalForm, setHashQuery, qsFilter, debounce } from "./shared.js";

export async function consumablesView(params) {
  const [data, categories, summary, locations] = await Promise.all([
    api.get("/consumables", {
      q: qsFilter("q"), category: qsFilter("category"), locationId: qsFilter("location_id"),
      low_stock: qsFilter("low_stock") || undefined, page: Number(params.page || 1), limit: 25,
    }),
    api.get("/consumables/categories"), api.get("/consumables/summary"), getLocations(),
  ]);
  const s = summary.summary;
  page({
    title: "Consommables",
    sub: "Chaque entrée, sortie ou ajustement crée un mouvement daté et attribué.",
    actions: session.canWrite("consumables") ? `<button class="btn btn-primary" id="newCons">+ Nouveau consommable</button>` : "",
  });

  const kpis = `<div class="kpis">
    <article class="kpi"><span class="kpi-label">Références</span><strong class="kpi-value">${fmtNumber(s.references)}</strong><span class="kpi-note">Consommables suivis</span></article>
    <article class="kpi"><span class="kpi-label">Quantité totale</span><strong class="kpi-value">${fmtNumber(s.total_quantity)}</strong><span class="kpi-note">Toutes unités confondues</span></article>
    <article class="kpi"><span class="kpi-label">Alertes</span><strong class="kpi-value">${fmtNumber(s.alertes)}</strong><span class="kpi-note">Sous le seuil minimum</span></article>
    <article class="kpi"><span class="kpi-label">Ruptures</span><strong class="kpi-value">${fmtNumber(s.ruptures)}</strong><span class="kpi-note">Quantité à zéro</span></article>
  </div>`;

  const filtersHtml = `<div class="card mb-16"><div class="card-body"><div class="filters">
    <label class="field"><span>Recherche</span><input class="input" id="cq" value="${esc(qsFilter("q"))}" placeholder="Nom ou référence…" /></label>
    <label class="field"><span>Catégorie</span><select class="select" id="ccat"><option value="">Toutes</option>${categories.categories.map((c) => `<option value="${esc(c.name)}" ${c.name === qsFilter("category") ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
    <label class="field"><span>Emplacement</span><select class="select" id="cloc"><option value="">Tous</option>${locations.map((l) => `<option value="${l.id}" ${String(l.id) === qsFilter("location_id") ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>
    <label class="field"><span>Stock</span><select class="select" id="clow"><option value="">Tous</option><option value="1" ${qsFilter("low_stock") ? "selected" : ""}>Sous le seuil</option></select></label>
    <div class="row"><button class="btn btn-primary" id="apply">Filtrer</button></div>
  </div></div></div>`;

  const rows = data.items;
  const cont = view(`${kpis}${filtersHtml}
    <article class="card"><div class="card-head"><h2>Stocks disponibles</h2><span class="hint">${data.total} référence(s)</span></div>
      ${table({
        columns: [
          { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
          { label: "Consommable", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
          { label: "Catégorie", render: (r) => esc(r.category || "—") },
          { label: "Disponible", cls: "num", render: (r) => `<strong>${fmtNumber(r.quantity)}</strong> <span class="muted">${esc(r.unit)}</span>` },
          { label: "Seuil", cls: "num", render: (r) => fmtNumber(r.min_quantity) },
          { label: "État", render: (r) => badge(r.stock_status) },
          { label: "Emplacement", render: (r) => esc(r.location_name || "—") },
          { label: "", cls: "actions-col", render: (r) => `<div class="row" style="justify-content:flex-end;flex-wrap:nowrap">
              ${session.canWrite("consumables") ? `<button class="btn btn-sm" data-move="${r.id}" data-type="ENTREE">Entrée</button><button class="btn btn-sm" data-move="${r.id}" data-type="SORTIE">Sortie</button>` : ""}
              ${session.can("consumables", "adjust") ? `<button class="btn btn-sm" data-move="${r.id}" data-type="AJUSTEMENT">Ajuster</button>` : ""}
              <button class="icon-btn" data-open="${r.id}" aria-label="Historique">→</button></div>` },
        ],
        rows, emptyTitle: "Aucun consommable",
        emptyText: "Un consommable commence à zéro : le stock vient uniquement des mouvements.",
      })}
      ${rows.length ? pager(data.page, data.limit, data.total) : ""}
    </article>`);

  bindPager(cont, data.page, data.limit, data.total, (n) => setHashQuery({ page: n }));
  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); location.hash = `#/consumables/${b.dataset.open}`; }));
  bindRowClicks(cont, rows, (r) => { location.hash = `#/consumables/${r.id}`; });
  $$("[data-move]", cont).forEach((b) => b.addEventListener("click", () => movementForm(byId(rows, b.dataset.move), b.dataset.type)));

  const apply = () => setHashQuery({ q: $("#cq").value.trim(), category: $("#ccat").value, location_id: $("#cloc").value, low_stock: $("#clow").value, page: 1 });
  $("#apply").addEventListener("click", apply);
  $("#cq").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } });
  $("#cq").addEventListener("input", debounce(apply, 420));

  $("#newCons")?.addEventListener("click", () => modalForm({
    title: "Nouveau consommable",
    intro: "La quantité initiale est toujours 0. Enregistrez ensuite une entrée de stock.",
    body: `<div class="form-grid">
      ${field({ name: "name", label: "Nom", required: true, placeholder: "Toner noir" })}
      ${field({ name: "category", label: "Catégorie", placeholder: "Impression", hint: "Texte libre : les catégories utilisées sont proposées." })}
      ${field({ name: "unit", label: "Unité", value: "unité" })}
      ${field({ name: "min_quantity", label: "Seuil minimum", type: "number", min: 0, value: 0, hint: "Seul paramètre d'alerte existant." })}
      ${field({ name: "location_id", label: "Emplacement", type: "select", options: [{ value: "", label: "Non affecté" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
    </div>`,
    submitLabel: "Créer",
    onSubmit: async (data) => { const r = await api.post("/consumables", { ...data, min_quantity: Number(data.min_quantity || 0), location_id: data.location_id ? Number(data.location_id) : null }); location.hash = `#/consumables/${r.consumable.id}`; },
  }));
}

function movementForm(item, type) {
  if (!item) return;
  const isAdjust = type === "AJUSTEMENT";
  modalForm({
    title: `${isAdjust ? "Ajustement" : type === "ENTREE" ? "Entrée" : "Sortie"} — ${item.name}`,
    intro: `Stock actuel : <strong>${fmtNumber(item.quantity)} ${esc(item.unit)}</strong>. ${isAdjust ? "Un ajustement est signé et exige un motif." : "La quantité doit être strictement positive."}`,
    body: `<div class="form-grid">
      <input type="hidden" name="type" value="${type}" />
      ${isAdjust
        ? field({ name: "quantity_delta", label: "Variation (signée)", required: true, type: "number", step: 1, placeholder: "-3 ou 5", hint: "Jamais zéro. Le stock ne peut pas devenir négatif." })
        : field({ name: "quantity", label: "Quantité", required: true, type: "number", min: 1, value: 1 })}
      ${field({ name: "reason", label: "Motif", required: isAdjust, full: true, type: "textarea", hint: isAdjust ? "Obligatoire (3 caractères minimum)." : "Optionnel." })}
    </div>`,
    submitLabel: "Enregistrer le mouvement",
    submitKind: isAdjust ? "btn-danger" : "btn-primary",
    onSubmit: async (data) => {
      const payload = { type, reason: data.reason || "" };
      if (isAdjust) payload.quantity_delta = Number(data.quantity_delta); else payload.quantity = Number(data.quantity);
      await api.post(`/consumables/${item.id}/movements`, payload);
      location.reload();
    },
  });
}

export async function consumableDetail(params) {
  const id = Number(params.id);
  const from = qsFilter("from");
  const to = qsFilter("to");
  const type = qsFilter("type");
  const [data, movements, locations] = await Promise.all([
    api.get(`/consumables/${id}`),
    api.get(`/consumables/${id}/movements`, { from, to, type, limit: 100 }),
    getLocations(),
  ]);
  const c = data.consumable;
  page({
    title: c.name,
    sub: `${c.reference} · ${c.category || "sans catégorie"} · ${label(c.stock_status)}`,
    actions: `<a class="btn" href="#/consumables">← Consommables</a>
      ${session.canWrite("consumables") ? `<button class="btn" id="inBtn">Entrée</button><button class="btn" id="outBtn">Sortie</button>` : ""}
      ${session.can("consumables", "adjust") ? `<button class="btn" data-adjust>Ajustement autorisé</button>` : ""}`,
  });

  const cont = view(`
    <div class="two-col">
      <article class="card"><div class="card-body">
        <div class="row" style="align-items:center;gap:18px">
          <div><div class="eyebrow">Quantité disponible</div><div style="font-size:38px;font-weight:700;color:var(--navy);line-height:1.1">${fmtNumber(c.quantity)}</div><div class="muted">${esc(c.unit)}</div></div>
          <div class="grow"></div>
          ${badge(c.stock_status)}
        </div>
        <div class="mt-16">${infoRow([
          ["Référence", `<span class="mono">${esc(c.reference)}</span>`],
          ["Catégorie", esc(c.category || "—")],
          ["Seuil minimum", fmtNumber(c.min_quantity)],
          ["Emplacement", esc(c.location_name || "—")],
          ["Dernière mise à jour", fmtDateTime(c.updated_at)],
        ])}</div>
        <p class="hint mt-16">Le stock ne se modifie pas directement : il découle des mouvements ci-dessous.</p>
      </div></article>
      <article class="card"><div class="card-head"><h2>Mouvements par période</h2></div><div class="card-body">
        <div class="form-grid">
          ${field({ name: "from", label: "Du", type: "date", value: from })}
          ${field({ name: "to", label: "Au", type: "date", value: to })}
          ${field({ name: "type", label: "Type", type: "select", value: type, options: [{ value: "", label: "Tous" }, { value: "ENTREE", label: "Entrée" }, { value: "SORTIE", label: "Sortie" }, { value: "AJUSTEMENT", label: "Ajustement" }] })}
        </div>
        <div class="form-actions" style="border:0;margin-top:10px;padding:0"><button class="btn btn-primary" id="applyPeriod">Appliquer</button></div>
      </div></article>
    </div>

    <article class="card mt-16"><div class="card-head"><h2>Historique des mouvements</h2><span class="hint">${movements.total}</span></div>
      ${table({
        columns: [
          { label: "Date", render: (m) => fmtDateTime(m.created_at) },
          { label: "Type", render: (m) => badge(m.type) },
          { label: "Variation", cls: "num", render: (m) => `<strong style="color:${m.quantity_delta >= 0 ? "var(--ok)" : "var(--bad)"}">${m.quantity_delta > 0 ? "+" : ""}${fmtNumber(m.quantity_delta)}</strong>` },
          { label: "Après", cls: "num", render: (m) => fmtNumber(m.quantity_after) },
          { label: "Motif", render: (m) => esc(m.reason || "—") },
          { label: "Auteur", render: (m) => esc(m.operator || "—") },
        ],
        rows: movements.items, emptyTitle: "Aucun mouvement",
        emptyText: "Enregistrez une entrée pour constituer le stock.",
      })}
    </article>`);

  $("#applyPeriod").addEventListener("click", () => setHashQuery({
    from: document.querySelector('#view input[name="from"]').value,
    to: document.querySelector('#view input[name="to"]').value,
    type: document.querySelector('#view select[name="type"]').value,
  }));
  $("#inBtn")?.addEventListener("click", () => movementForm(c, "ENTREE"));
  $("#outBtn")?.addEventListener("click", () => movementForm(c, "SORTIE"));
  document.querySelector("[data-adjust]")?.addEventListener("click", () => movementForm(c, "AJUSTEMENT"));
}
