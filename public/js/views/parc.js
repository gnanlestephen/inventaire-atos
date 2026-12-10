/* B4.2 — Parc : équipements, catégories, emplacements. */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindRowClicks, pager, bindPager, badge, label, esc, fmtDate, fmtDateTime,
  field, openModal, closeModal, confirmAction, toast, infoRow, notice, emptyState, $, $$,
} from "../ui.js";
import {
  getCategories, getLocations, clearRefCache, optionsHtml, byId, modalForm, debounce, qsFilter, setHashQuery,
} from "./shared.js";

const ETATS = ["NEUF", "BON", "USAGE", "A_REPARER", "HORS_SERVICE"];
const PRESENCES = ["PRESENT", "NON_LOCALISE", "PERDU", "VOLE"];
const STATUTS = ["DISPONIBLE", "AFFECTE", "DANS_KIT", "EN_TRANSIT", "EN_MAINTENANCE", "RETIRE"];

const optList = (values, selected, placeholder = "Tous") =>
  [{ value: "", label: placeholder }, ...values.map((v) => ({ value: v, label: label(v) }))]
    .map((o) => `<option value="${o.value}" ${String(o.value) === String(selected) ? "selected" : ""}>${esc(o.label)}</option>`).join("");

export async function equipmentsView(params) {
  const [categories, locations] = await Promise.all([getCategories(), getLocations()]);
  const p = Number(params.page || 1);
  const filters = {
    q: qsFilter("q"), statut_gestion: qsFilter("statut_gestion"), presence: qsFilter("presence"),
    etat_physique: qsFilter("etat_physique"), category_id: qsFilter("category_id"), location_id: qsFilter("location_id"),
    defectueux: qsFilter("defectueux"),
  };
  page({
    title: "Équipements",
    sub: "État physique, présence et statut de gestion sont trois dimensions indépendantes.",
    actions: session.canWrite("equipments")
      ? `<button class="btn btn-primary" id="newEquipment">+ Nouvel équipement</button>` : "",
  });

  const query = { ...filters, page: p, limit: 25 };
  const data = await api.get("/equipments", query);
  const counts = await api.get("/reports/parc", { limit: 1 });

  const filtersHtml = `
    <div class="card mb-16"><div class="card-body">
      <div class="filters">
        <label class="field"><span>Recherche</span><input class="input" id="fq" value="${esc(filters.q)}" placeholder="Nom, référence, série…" /></label>
        <label class="field"><span>Catégorie</span><select class="select" id="fcat"><option value="">Toutes</option>${categories.map((c) => `<option value="${c.id}" ${String(c.id) === filters.category_id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Emplacement</span><select class="select" id="floc"><option value="">Tous</option>${locations.map((l) => `<option value="${l.id}" ${String(l.id) === filters.location_id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Statut</span><select class="select" id="fstat">${optList(STATUTS, filters.statut_gestion)}</select></label>
        <label class="field"><span>État</span><select class="select" id="fetat">${optList(ETATS, filters.etat_physique)}</select></label>
        <label class="field"><span>Présence</span><select class="select" id="fpres">${optList(PRESENCES, filters.presence)}</select></label>
        <div class="field"><span>Défectueux</span><label class="checkline"><input type="checkbox" id="fdef" ${filters.defectueux ? "checked" : ""} /> À réparer ou hors service</label></div>
        <div class="row"><button class="btn btn-primary" id="applyFilters">Filtrer</button><button class="btn" id="resetFilters">Réinitialiser</button></div>
      </div>
    </div></div>`;

  const s = counts.summary || {};
  const kpis = `<div class="kpis">
    <article class="kpi"><span class="kpi-label">Total équipements</span><strong class="kpi-value">${counts.total}</strong><span class="kpi-note">Tous statuts confondus</span><span class="kpi-icon">${icon("box")}</span></article>
    <article class="kpi"><span class="kpi-label">En stock</span><strong class="kpi-value">${s.disponibles ?? 0}</strong><span class="kpi-note">Disponibles</span><span class="kpi-icon ok">${icon("check")}</span></article>
    <article class="kpi"><span class="kpi-label">Affectés</span><strong class="kpi-value">${s.affectes ?? 0}</strong><span class="kpi-note">En utilisation</span><span class="kpi-icon">${icon("user")}</span></article>
    <article class="kpi"><span class="kpi-label">En maintenance</span><strong class="kpi-value">${s.en_maintenance ?? 0}</strong><span class="kpi-note">En cours de traitement</span><span class="kpi-icon warn">${icon("tool")}</span></article>
  </div>`;

  const columns = [
    { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
    { label: "Équipement", render: (r) => `<div class="strong">${esc(r.name)}</div><div class="muted">${esc([r.brand, r.model].filter(Boolean).join(" · ") || "—")}</div>` },
    { label: "Catégorie", render: (r) => esc(r.category_name || "—") },
    { label: "N° de série", render: (r) => `<span class="mono">${esc(r.serial || "—")}</span>` },
    { label: "RAM", render: (r) => esc(r.ram || "—") },
    { label: "USB", cls: "num", render: (r) => (r.usb_ports ? String(r.usb_ports) : "—") },
    { label: "État", render: (r) => badge(r.etat_physique) },
    { label: "Présence", render: (r) => badge(r.presence) },
    { label: "Statut", render: (r) => badge(r.statut_gestion) },
    { label: "Emplacement", render: (r) => esc(r.location_name || "—") },
    { label: "", cls: "actions-col", render: (r) => `<button class="icon-btn" data-open="${r.id}" aria-label="Ouvrir">${icon("eye")}</button>` },
  ];

  const container = view(`${kpis}${filtersHtml}
    <article class="card"><div class="card-head"><h2>Liste des équipements</h2><span class="hint">${data.total} équipement(s)</span></div>
      ${table({ columns, rows: data.items, emptyTitle: "Aucun équipement", emptyText: "Créez un premier équipement ou changez les filtres." })}
      ${data.items.length ? pager(data.page, data.limit, data.total) : ""}
    </article>
    <p class="hint mt-16">${data.items.length ? "Les lignes sont consultables au clic." : ""}</p>`);

  $$("[data-open]", container).forEach((b) => b.addEventListener("click", () => { location.hash = `#/equipments/${b.dataset.open}`; }));
  bindRowClicks(container, data.items, (r) => { location.hash = `#/equipments/${r.id}`; });
  bindPager(container, data.page, data.limit, data.total, (n) => setHashQuery({ page: n }));

  const reread = () => {
    setHashQuery({
      q: $("#fq").value.trim(), category_id: $("#fcat").value, location_id: $("#floc").value,
      statut_gestion: $("#fstat").value, etat_physique: $("#fetat").value, presence: $("#fpres").value,
      defectueux: $("#fdef").checked ? "1" : "", page: 1,
    });
  };
  $("#applyFilters").addEventListener("click", reread);
  $("#fq").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); reread(); } });
  $("#resetFilters").addEventListener("click", () => { location.hash = "#/equipments"; });
  $("#newEquipment")?.addEventListener("click", () => equipmentForm(null, categories, locations));
}

function equipmentForm(item, categories, locations) {
  const edit = Boolean(item);
  modalForm({
    title: edit ? `Modifier ${item.reference}` : "Nouvel équipement",
    intro: edit ? "Le statut de gestion n'est pas modifiable ici : il découle des opérations." : "La fiche est créée disponible, présente et sans statut modifiable.",
    body: `<div class="form-grid">
      ${field({ name: "name", label: "Nom", required: true, value: item?.name ?? "", placeholder: "Ordinateur portable" })}
      ${field({ name: "category_id", label: "Catégorie", required: true, type: "select", value: item?.category_id ?? "", options: categories.map((c) => ({ value: c.id, label: c.name })) })}
      ${field({ name: "brand", label: "Marque", value: item?.brand ?? "" })}
      ${field({ name: "model", label: "Modèle", value: item?.model ?? "" })}
      ${field({ name: "serial", label: "Numéro de série", value: item?.serial ?? "" })}
      ${field({ name: "cpu", label: "Processeur", value: item?.cpu ?? "", placeholder: "Intel Core i5" })}
      ${field({ name: "ram", label: "Mémoire (RAM)", value: item?.ram ?? "", placeholder: "8 Go" })}
      ${field({ name: "storage", label: "Stockage", value: item?.storage ?? "", placeholder: "256 Go SSD" })}
      ${field({ name: "usb_ports", label: "Ports USB", type: "number", min: 0, value: item?.usb_ports ?? "" })}
      ${field({ name: "location_id", label: "Emplacement", type: "select", value: item?.location_id ?? "", options: [{ value: "", label: "Non affecté" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
      ${field({ name: "etat_physique", label: "État physique", type: "select", value: item?.etat_physique ?? "BON", options: ETATS.map((v) => ({ value: v, label: label(v) })) })}
      ${field({ name: "presence", label: "Présence", type: "select", value: item?.presence ?? "PRESENT", options: PRESENCES.map((v) => ({ value: v, label: label(v) })), hint: "Perdu ou volé bloque les affectations." })}
      ${field({ name: "notes", label: "Notes", type: "textarea", full: true, value: item?.notes ?? "" })}
    </div>`,
    submitLabel: edit ? "Enregistrer" : "Créer l'équipement",
    onSubmit: async (data) => {
      const payload = { ...data, category_id: Number(data.category_id), location_id: data.location_id ? Number(data.location_id) : null, usb_ports: data.usb_ports === "" ? 0 : Number(data.usb_ports) };
      if (edit) await api.patch(`/equipments/${item.id}`, payload);
      else await api.post("/equipments", payload);
      clearRefCache();
      location.reload();
    },
  });
}

export async function equipmentDetail(params) {
  const id = Number(params.id);
  const [data, history] = await Promise.all([
    api.get(`/equipments/${id}`),
    api.get(`/equipments/${id}/history`),
  ]);
  const e = data.equipment;
  page({
    title: e.name,
    sub: `${e.reference} · ${e.category_name || "Sans catégorie"}`,
    actions: `<a class="btn" href="#/equipments">← Liste</a>
      ${session.canWrite("equipments") ? `<button class="btn" id="editEq">Modifier</button><button class="btn btn-danger" id="retireEq">Retirer</button><button class="btn btn-danger" id="deleteEq">Supprimer</button>` : ""}`,
  });

  const body = `
    <div class="card"><div class="card-body">
      ${infoRow([
        ["Référence", `<span class="mono">${esc(e.reference)}</span>`],
        ["Catégorie", esc(e.category_name || "—")],
        ["Marque / modèle", esc([e.brand, e.model].filter(Boolean).join(" · ") || "—")],
        ["Numéro de série", `<span class="mono">${esc(e.serial || "—")}</span>`],
        ["Processeur", esc(e.cpu || "—")],
        ["Mémoire (RAM)", esc(e.ram || "—")],
        ["Stockage", esc(e.storage || "—")],
        ["Ports USB", e.usb_ports ? String(e.usb_ports) : "—"],
        ["État physique", badge(e.etat_physique)],
        ["Présence", badge(e.presence)],
        ["Statut de gestion", badge(e.statut_gestion)],
        ["Emplacement", esc(e.location_name || "—")],
        ["Kit courant", e.current_kit_id ? `#${e.current_kit_id}` : "—"],
        ["Créé le", fmtDate(e.created_at)],
        ["Mis à jour", fmtDateTime(e.updated_at)],
      ])}
      ${e.notes ? `<p class="mt-16"><strong>Notes :</strong> ${esc(e.notes)}</p>` : ""}
    </div></div>

    <div class="two-col mt-16">
      <article class="card"><div class="card-head"><h2>Mouvements d'actif</h2><span class="hint">${history.movements.length}</span></div>
        <div class="card-body">${history.movements.length ? `<ul class="timeline">${history.movements.map((m) => `<li><div><strong>${esc(label(m.type))}</strong> <span class="badge badge-info">${esc(m.status)}</span></div><div class="when">${fmtDateTime(m.occurred_at)}</div><div class="small muted">${esc(m.notes || "—")}</div></li>`).join("")}</ul>` : emptyState("Aucun mouvement")}</div>
      </article>
      <article class="card"><div class="card-head"><h2>Journal d'audit</h2><span class="hint">${history.audit.length}</span></div>
        <div class="card-body">${history.audit.length ? `<ul class="timeline">${history.audit.slice(0, 20).map((a) => `<li><div><strong>${esc(a.module)} · ${esc(a.action)}</strong></div><div class="when">${fmtDateTime(a.occurred_at)}</div></li>`).join("")}</ul>` : emptyState("Aucune entrée")}</div>
      </article>
    </div>`;

  view(body);
  $("#editEq")?.addEventListener("click", async () => {
    const [categories, locations] = await Promise.all([getCategories(), getLocations()]);
    equipmentForm(e, categories, locations);
  });
  $("#retireEq")?.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "Retirer l'équipement", danger: true, confirmLabel: "Retirer",
      message: `L'équipement <strong>${esc(e.reference)}</strong> passera au statut RETIRÉ. Un motif est obligatoire.`,
    });
    if (!ok) return;
    modalForm({
      title: "Motif de retrait",
      body: `<div class="form-grid">${field({ name: "reason", label: "Motif", required: true, full: true, type: "textarea" })}</div>`,
      submitLabel: "Confirmer le retrait", submitKind: "btn-danger",
      onSubmit: async (data) => { await api.post(`/equipments/${id}/retire`, { reason: data.reason }); location.reload(); },
    });
  });
  $("#deleteEq")?.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "Supprimer définitivement", danger: true, confirmLabel: "Supprimer",
      message: `L'équipement <strong>${esc(e.reference)}</strong> sera effacé de la base. Cette action est définitive.`,
    });
    if (!ok) return;
    try {
      await api.del(`/equipments/${id}`);
      toast("Équipement supprimé.", "ok");
      location.hash = "#/equipments";
    } catch (err) {
      toast(err.message || "Suppression impossible.", "error", 6000);
    }
  });
}

/* ---------------- Catégories & emplacements ---------------- */

export async function categoriesView() {
  const [categories, locations] = await Promise.all([getCategories(), getLocations()]);
  page({
    title: "Catégories & emplacements",
    sub: "Référentiels utilisés par le parc, les kits et les consommables.",
    actions: session.canWrite("categories")
      ? `<button class="btn" id="newLoc">+ Emplacement</button><button class="btn btn-primary" id="newCat">+ Catégorie</button>` : "",
  });

  const catTable = table({
    columns: [
      { label: "Code", render: (r) => `<span class="mono">${esc(r.code)}</span>` },
      { label: "Catégorie", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
      { label: "Statut", render: (r) => badge(r.is_active ? "ACTIF" : "INACTIF") },
      { label: "", cls: "actions-col", render: (r) => `<button class="icon-btn" data-edit-cat="${r.id}" aria-label="Modifier">${icon("edit")}</button>` },
    ],
    rows: categories,
    emptyTitle: "Aucune catégorie",
    emptyText: "Créez une catégorie pour classer le matériel.",
  });
  const locTable = table({
    columns: [
      { label: "Code", render: (r) => `<span class="mono">${esc(r.code)}</span>` },
      { label: "Emplacement", render: (r) => `<span class="strong">${esc(r.name)}</span><div class="muted">${esc(r.city || "—")}</div>` },
      { label: "Type", render: (r) => `<span class="badge badge-info">${esc(label(r.kind))}</span>` },
      { label: "", cls: "actions-col", render: (r) => `<button class="icon-btn" data-edit-loc="${r.id}" aria-label="Modifier">${icon("edit")}</button>` },
    ],
    rows: locations,
    emptyTitle: "Aucun emplacement",
    emptyText: "Créez un magasin ou un site.",
  });

  const container = view(`<div class="two-col">
    <article class="card"><div class="card-head"><h2>Catégories</h2><span class="hint">${categories.length}</span></div>${catTable}</article>
    <article class="card"><div class="card-head"><h2>Emplacements</h2><span class="hint">${locations.length}</span></div>${locTable}</article>
  </div>`);

  const catForm = (item) => modalForm({
    title: item ? `Modifier ${item.name}` : "Nouvelle catégorie",
    body: `<div class="form-grid">
      ${field({ name: "name", label: "Nom", required: true, value: item?.name ?? "" })}
      ${field({ name: "code", label: "Code", value: item?.code ?? "", hint: "Généré si vide." })}
      ${item ? `<label class="checkline field-full"><input type="checkbox" name="is_active" ${item.is_active ? "checked" : ""} /> Catégorie active</label>` : ""}
    </div>`,
    onSubmit: async (data) => {
      const payload = { name: data.name, code: data.code || undefined, is_active: data.is_active === "on" ? 1 : item ? 0 : 1 };
      if (item) await api.patch(`/categories/${item.id}`, payload); else await api.post("/categories", payload);
      clearRefCache();
      location.reload();
    },
  });

  const locForm = (item) => modalForm({
    title: item ? `Modifier ${item.name}` : "Nouvel emplacement",
    body: `<div class="form-grid">
      ${field({ name: "name", label: "Nom", required: true, value: item?.name ?? "" })}
      ${field({ name: "code", label: "Code", value: item?.code ?? "", hint: "Généré si vide." })}
      ${field({ name: "city", label: "Ville", value: item?.city ?? "" })}
      ${field({ name: "kind", label: "Type", type: "select", value: item?.kind ?? "STOCK", options: ["STOCK", "SITE", "ATELIER", "PRESTATAIRE"].map((v) => ({ value: v, label: label(v) })) })}
      ${item ? `<label class="checkline field-full"><input type="checkbox" name="is_active" ${item.is_active ? "checked" : ""} /> Emplacement actif</label>` : ""}
    </div>`,
    onSubmit: async (data) => {
      const payload = { name: data.name, code: data.code || undefined, city: data.city || "", kind: data.kind, is_active: data.is_active === "on" ? 1 : item ? 0 : 1 };
      if (item) await api.patch(`/locations/${item.id}`, payload); else await api.post("/locations", payload);
      clearRefCache();
      location.reload();
    },
  });

  $("#newCat")?.addEventListener("click", () => catForm(null));
  $("#newLoc")?.addEventListener("click", () => locForm(null));
  $$("[data-edit-cat]", container).forEach((b) => b.addEventListener("click", () => catForm(byId(categories, b.dataset.editCat))));
  $$("[data-edit-loc]", container).forEach((b) => b.addEventListener("click", () => locForm(byId(locations, b.dataset.editLoc))));
}

/* Icônes locales (traits simples, cohérents). */
export function icon(name) {
  const paths = {
    box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    user: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    alert: '<path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3Z"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ""}</svg>`;
}
