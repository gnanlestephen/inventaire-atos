/* B4.2 — Modèles de kits, kits réels, équipes, membres, affectations. */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindRowClicks, badge, label, esc, fmtDate, fmtDateTime, field,
  confirmAction, infoRow, emptyState, openModal, closeModal, toast, $, $$, notice,
} from "../ui.js";
import {
  getCategories, getLocations, getKitModels, getKits, getEquipments, getTeams, getMembers,
  clearRefCache, modalForm, byId, setHashQuery,
} from "./shared.js";
import { icon } from "./parc.js";

/* ---------------- Modèles de kits ---------------- */

export async function kitModelsView() {
  const models = await getKitModels();
  page({
    title: "Modèles de kits",
    sub: "La composition attendue est versionnée. Un kit réel reprend un modèle ACTIF.",
    actions: session.canWrite("kit_models") ? `<button class="btn btn-primary" id="newModel">+ Nouveau modèle</button>` : "",
  });

  const cont = view(`<article class="card">
    <div class="card-head"><h2>Modèles</h2><span class="hint">${models.length}</span></div>
    ${table({
      columns: [
        { label: "Code", render: (r) => `<span class="mono">${esc(r.code)}</span>` },
        { label: "Modèle", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
        { label: "Version", render: (r) => `v${r.version}` },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows: models,
      emptyTitle: "Aucun modèle",
      emptyText: "Créez un modèle, ajoutez ses lignes, puis activez-le.",
    })}
  </article>`);

  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); location.hash = `#/kit-models/${b.dataset.open}`; }));
  bindRowClicks(cont, models, (r) => { location.hash = `#/kit-models/${r.id}`; });
  $("#newModel")?.addEventListener("click", () => modalForm({
    title: "Nouveau modèle de kit",
    body: `<div class="form-grid">
      ${field({ name: "code", label: "Code", required: true, placeholder: "KIT-STD" })}
      ${field({ name: "name", label: "Nom", required: true, placeholder: "Kit standard terrain" })}
    </div>`,
    submitLabel: "Créer",
    onSubmit: async (data) => { const r = await api.post("/kit-models", data); clearRefCache(); location.hash = `#/kit-models/${r.model.id}`; },
  }));
}

export async function kitModelDetail(params) {
  const id = Number(params.id);
  const [data, categories] = await Promise.all([api.get(`/kit-models/${id}`), getCategories()]);
  const m = data.model;
  const editable = m.status !== "ARCHIVE" && session.canWrite("kit_models");
  page({
    title: m.name,
    sub: `Modèle ${m.code} · version ${m.version} · ${label(m.status)}`,
    actions: `<a class="btn" href="#/kit-models">← Modèles</a>
      ${session.canWrite("kit_models") ? `<button class="btn" id="newVersion">Nouvelle version</button>` : ""}
      ${editable ? `<button class="btn btn-primary" id="addLine">+ Ligne</button>` : ""}`,
  });

  const lines = m.lines || [];
  const cont = view(`
    <article class="card"><div class="card-body">
      ${infoRow([
        ["Code", `<span class="mono">${esc(m.code)}</span>`],
        ["Version", `v${m.version}`],
        ["Statut", badge(m.status)],
        ["Lignes", String(lines.length)],
        ["Créé", fmtDate(m.created_at)],
        ["Mis à jour", fmtDateTime(m.updated_at)],
      ])}
      ${m.status === "BROUILLON" ? `<div class="mt-16">${notice("Un modèle doit être ACTIF pour créer un kit réel. La composition est figée par version.", "warn")}</div>` : ""}
    </div></article>

    <article class="card"><div class="card-head"><h2>Composition attendue</h2>
      ${session.canWrite("kit_models") && m.status !== "ARCHIVE" ? `<div class="row">
        ${m.status !== "ACTIF" ? `<button class="btn btn-ok btn-sm" id="activate">Activer</button>` : ""}
        <button class="btn btn-ghost btn-sm" id="archive">Archiver</button></div>` : ""}
    </div>
    ${table({
      columns: [
        { label: "Libellé", render: (r) => `<span class="strong">${esc(r.label)}</span>` },
        { label: "Catégorie", render: (r) => esc(r.category_name || (byId(categories, r.category_id)?.name ?? `#${r.category_id}`)) },
        { label: "Quantité requise", cls: "num", render: (r) => r.required_quantity },
        { label: "", cls: "actions-col", render: (r) => editable ? `<button class="btn btn-sm btn-danger" data-del-line="${r.id}">Supprimer</button>` : "" },
      ],
      rows: lines,
      emptyTitle: "Composition vide",
      emptyText: "Ajoutez au moins une ligne avant d'activer le modèle.",
    })}
    </article>`);

  $("#newVersion")?.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Nouvelle version", message: "Une copie BROUILLON de la composition sera créée.", confirmLabel: "Créer la version" });
    if (!ok) return;
    try { const r = await api.post(`/kit-models/${id}/versions`, {}); clearRefCache(); toast(`Version ${r.model.version} créée.`, "ok"); location.hash = `#/kit-models/${r.model.id}`; }
    catch (err) { toast(err.message, "error"); }
  });
  $("#addLine")?.addEventListener("click", () => modalForm({
    title: "Ajouter une ligne de composition",
    body: `<div class="form-grid">
      ${field({ name: "category_id", label: "Catégorie", required: true, type: "select", options: categories.map((c) => ({ value: c.id, label: c.name })) })}
      ${field({ name: "label", label: "Libellé", required: true, placeholder: "Ordinateur portable" })}
      ${field({ name: "required_quantity", label: "Quantité requise", type: "number", min: 1, value: 1 })}
    </div>`,
    onSubmit: async (data) => { await api.post(`/kit-models/${id}/lines`, { ...data, category_id: Number(data.category_id), required_quantity: Number(data.required_quantity) }); location.reload(); },
  }));
  $("#activate")?.addEventListener("click", async () => {
    try { await api.patch(`/kit-models/${id}`, { status: "ACTIF" }); clearRefCache(); toast("Modèle activé.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  });
  $("#archive")?.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Archiver le modèle", message: "Les kits existants gardent leur composition. Le modèle ne sera plus proposé.", confirmLabel: "Archiver", danger: true });
    if (!ok) return;
    try { await api.patch(`/kit-models/${id}`, { status: "ARCHIVE" }); clearRefCache(); toast("Modèle archivé.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  });
  $$("[data-del-line]", cont).forEach((b) => b.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Supprimer la ligne", message: "Cette action modifie la composition de la version courante.", confirmLabel: "Supprimer", danger: true });
    if (!ok) return;
    try { await api.del(`/kit-models/${id}/lines/${b.dataset.delLine}`); toast("Ligne supprimée.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  }));
}

/* ---------------- Kits réels ---------------- */

export async function kitsView() {
  const [kits, locations, models] = await Promise.all([getKits(), getLocations(), getKitModels()]);
  page({
    title: "Kits",
    sub: "Un kit est un objet suivi : sa composition réelle peut différer de la composition attendue.",
    actions: session.canWrite("kits") ? `<button class="btn btn-primary" id="newKit">+ Nouveau kit</button>` : "",
  });

  const cont = view(`<article class="card">
    <div class="card-head"><h2>Kits réels</h2><span class="hint">${kits.length}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Kit", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
        { label: "Modèle", render: (r) => `${esc(r.model_code || "—")} <span class="muted">${esc(r.model_name || "")}</span>` },
        { label: "Statut", render: (r) => badge(r.statut_gestion) },
        { label: "Présence", render: (r) => badge(r.presence) },
        { label: "Emplacement", render: (r) => esc(r.location_name || "—") },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows: kits,
      emptyTitle: "Aucun kit",
      emptyText: "Créez un kit depuis un modèle ACTIF.",
    })}
  </article>`);

  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); location.hash = `#/kits/${b.dataset.open}`; }));
  bindRowClicks(cont, kits, (r) => { location.hash = `#/kits/${r.id}`; });
  $("#newKit")?.addEventListener("click", () => {
    const active = models.filter((m) => m.status === "ACTIF");
    modalForm({
      title: "Nouveau kit",
      intro: "Seuls les modèles ACTIF sont proposés.",
      body: `<div class="form-grid">
        ${field({ name: "name", label: "Nom du kit", required: true, placeholder: "Kit intervention Lomé" })}
        ${field({ name: "kit_model_id", label: "Modèle", required: true, type: "select", options: active.map((m) => ({ value: m.id, label: `${m.code} — ${m.name} (v${m.version})` })) })}
        ${field({ name: "location_id", label: "Emplacement", type: "select", options: [{ value: "", label: "Non affecté" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
      </div>`,
      submitLabel: "Créer le kit",
      onSubmit: async (data) => { const r = await api.post("/kits", { ...data, kit_model_id: Number(data.kit_model_id), location_id: data.location_id ? Number(data.location_id) : null }); clearRefCache(); location.hash = `#/kits/${r.kit.id}`; },
    });
  });
}

export async function kitDetail(params) {
  const id = Number(params.id);
  const [data, composition, completeness, equipments, locations] = await Promise.all([
    api.get(`/kits/${id}`), api.get(`/kits/${id}/composition`), api.get(`/kits/${id}/completeness`),
    getEquipments(), getLocations(),
  ]);
  const k = data.kit;
  const canWrite = session.canWrite("kits");
  const available = equipments.filter((e) => e.statut_gestion === "DISPONIBLE");

  page({
    title: k.name,
    sub: `${k.reference} · modèle ${k.model_code || "—"} · ${label(k.statut_gestion)}`,
    actions: `<a class="btn" href="#/kits">← Kits</a>
      ${canWrite && k.statut_gestion === "DISPONIBLE" ? `<button class="btn btn-primary" id="attachEq">+ Composant</button>` : ""}
      ${canWrite ? `<button class="btn" id="editKit">Modifier</button>` : ""}`,
  });

  const comp = composition.active || [];
  const cont = view(`
    <div class="two-col">
      <article class="card"><div class="card-body">
        ${infoRow([
          ["Référence", `<span class="mono">${esc(k.reference)}</span>`],
          ["Modèle", esc(k.model_name || "—")],
          ["Statut de gestion", badge(k.statut_gestion)],
          ["Présence", badge(k.presence)],
          ["Emplacement", esc(k.location_name || "—")],
          ["Composants actifs", String(comp.length)],
        ])}
        ${k.statut_gestion !== "DISPONIBLE" && canWrite ? `<div class="mt-16">${notice("La composition n'est modifiable que lorsque le kit est DISPONIBLE.", "warn")}</div>` : ""}
      </div></article>
      <article class="card"><div class="card-head"><h2>Complétude</h2>${completeness.complete ? badge("OK", "Complet") : badge("ALERTE", "Incomplet")}</div>
        <div class="card-body">
          ${completeness.comparison.length ? completeness.comparison.map((c) => `<div class="bar-row"><span>${esc(c.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.min(100, Math.round((c.actual / Math.max(1, c.required)) * 100))}%"></span></span><strong>${c.actual}/${c.required}</strong></div>`).join("") : `<p class="hint">Aucune ligne attendue.</p>`}
        </div>
      </article>
    </div>

    <article class="card"><div class="card-head"><h2>Composition réelle</h2><span class="hint">${comp.length} composant(s)</span></div>
      ${table({
        columns: [
          { label: "Référence", render: (r) => `<span class="mono">${esc(r.equipment_reference)}</span>` },
          { label: "Équipement", render: (r) => `<span class="strong">${esc(r.equipment_name)}</span>` },
          { label: "Catégorie", render: (r) => esc(r.category_name || "—") },
          { label: "État", render: (r) => badge(r.presence || r.statut_gestion) },
          { label: "Attaché le", render: (r) => fmtDate(r.attached_at) },
          { label: "", cls: "actions-col", render: (r) => canWrite && k.statut_gestion === "DISPONIBLE" ? `<button class="btn btn-sm btn-danger" data-detach="${r.equipment_id}">Retirer</button>` : "" },
        ],
        rows: comp,
        emptyTitle: "Kit vide",
        emptyText: "Ajoutez des équipements disponibles.",
      })}
    </article>`);

  $("#attachEq")?.addEventListener("click", () => modalForm({
    title: "Ajouter un composant",
    intro: "Seuls les équipements DISPONIBLE et hors kit sont proposés.",
    body: `<div class="form-grid">${field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: available.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}</div>`,
    submitLabel: "Attacher",
    onSubmit: async (data) => { await api.post(`/kits/${id}/components`, { equipment_id: Number(data.equipment_id) }); clearRefCache(); location.reload(); },
  }));
  $$("[data-detach]", cont).forEach((b) => b.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Retirer du kit", message: "Le composant restera au parc et redeviendra disponible.", confirmLabel: "Retirer" });
    if (!ok) return;
    try { await api.del(`/kits/${id}/components/${b.dataset.detach}`); clearRefCache(); toast("Composant retiré.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  }));
  $("#editKit")?.addEventListener("click", () => modalForm({
    title: "Modifier le kit",
    body: `<div class="form-grid">
      ${field({ name: "name", label: "Nom", required: true, value: k.name })}
      ${field({ name: "location_id", label: "Emplacement", type: "select", value: k.location_id ?? "", options: [{ value: "", label: "Non affecté" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
      ${field({ name: "presence", label: "Présence", type: "select", value: k.presence, options: ["PRESENT", "NON_LOCALISE", "PERDU", "VOLE"].map((v) => ({ value: v, label: label(v) })) })}
    </div>`,
    onSubmit: async (data) => { await api.patch(`/kits/${id}`, { ...data, location_id: data.location_id ? Number(data.location_id) : null }); location.reload(); },
  }));
}

/* ---------------- Équipes ---------------- */

export async function teamsView() {
  const [teams, locations] = await Promise.all([getTeams(), getLocations()]);
  page({
    title: "Équipes & membres",
    sub: "Les affectations peuvent viser une personne ou une équipe.",
    actions: session.canWrite("teams") ? `<button class="btn" id="newMember">+ Membre</button><button class="btn btn-primary" id="newTeam">+ Équipe</button>` : "",
  });

  const cont = view(`<div class="two-col">
    <article class="card"><div class="card-head"><h2>Équipes</h2><span class="hint">${teams.length}</span></div>
      ${table({
        columns: [
          { label: "Code", render: (r) => `<span class="mono">${esc(r.code)}</span>` },
          { label: "Équipe", render: (r) => `<span class="strong">${esc(r.name)}</span>` },
          { label: "Site", render: (r) => esc(r.site_location_name || "—") },
          { label: "Statut", render: (r) => badge(r.status) },
          { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-team="${r.id}">Membres</button>` },
        ],
        rows: teams, emptyTitle: "Aucune équipe",
      })}
    </article>
    <article class="card"><div class="card-head"><h2>Derniers membres</h2><a class="hint" href="#/members">Tout voir →</a></div>
      <div id="teamMembersPreview"><div class="loading-block"><span class="spinner"></span> Chargement…</div></div>
    </article>
  </div>`);

  const members = await getMembers();
  $("#teamMembersPreview").innerHTML = table({
    columns: [
      { label: "Membre", render: (r) => `<span class="strong">${esc(r.first_name)} ${esc(r.last_name)}</span><div class="muted">${esc(r.function || "—")}</div>` },
      { label: "Équipe", render: (r) => esc(byId(teams, r.team_id)?.name || "—") },
      { label: "Statut", render: (r) => badge(r.status) },
    ],
    rows: members.slice(0, 8), emptyTitle: "Aucun membre",
  });

  $$("[data-team]", cont).forEach((b) => b.addEventListener("click", () => { location.hash = `#/teams/${b.dataset.team}`; }));
  $("#newTeam")?.addEventListener("click", () => modalForm({
    title: "Nouvelle équipe",
    body: `<div class="form-grid">
      ${field({ name: "code", label: "Code", required: true, placeholder: "EQ-LOME" })}
      ${field({ name: "name", label: "Nom", required: true })}
      ${field({ name: "site_location_id", label: "Site", type: "select", options: [{ value: "", label: "Aucun" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
    </div>`,
    onSubmit: async (data) => { await api.post("/teams", { ...data, site_location_id: data.site_location_id ? Number(data.site_location_id) : null }); clearRefCache(); location.reload(); },
  }));
  $("#newMember")?.addEventListener("click", () => memberForm(null, teams));
}

export async function teamDetail(params) {
  const id = Number(params.id);
  const [data, members] = await Promise.all([api.get(`/teams/${id}`), api.get(`/teams/${id}/members`)]);
  const t = data.team;
  const list = members.members || [];
  page({
    title: t.name,
    sub: `${t.code} · ${t.site_location_name || "sans site"} · ${label(t.status)}`,
    actions: `<a class="btn" href="#/teams">← Équipes</a>${session.canWrite("teams") ? `<button class="btn btn-primary" id="addMember">+ Membre</button>` : ""}`,
  });

  const cont = view(`<article class="card"><div class="card-body">${infoRow([
    ["Code", `<span class="mono">${esc(t.code)}</span>`],
    ["Statut", badge(t.status)],
    ["Site", esc(t.site_location_name || "—")],
    ["Responsable", esc(byId(list, t.lead_member_id) ? `${byId(list, t.lead_member_id).first_name} ${byId(list, t.lead_member_id).last_name}` : "—")],
    ["Créée", fmtDate(t.created_at)],
  ])}</div></article>
  <article class="card"><div class="card-head"><h2>Membres</h2><span class="hint">${list.length}</span></div>
    ${table({
      columns: [
        { label: "Membre", render: (r) => `<span class="strong">${esc(r.first_name)} ${esc(r.last_name)}</span><div class="muted">${esc(r.function || "—")}</div>` },
        { label: "Contact", render: (r) => `<div>${esc(r.email || "—")}</div><div class="muted">${esc(r.phone || "")}</div>` },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "", cls: "actions-col", render: (r) => session.canWrite("teams") ? `<button class="btn btn-sm" data-lead="${r.id}" ${t.lead_member_id === r.id ? "disabled" : ""}>Responsable</button>` : "" },
      ],
      rows: list, emptyTitle: "Équipe sans membre",
    })}
  </article>`);

  $("#addMember")?.addEventListener("click", () => memberForm({ team_id: id }, null));
  $$("[data-lead]", cont).forEach((b) => b.addEventListener("click", async () => {
    try { await api.patch(`/teams/${id}`, { lead_member_id: Number(b.dataset.lead) }); toast("Responsable mis à jour.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  }));
}

export async function membersView() {
  const [members, teams] = await Promise.all([getMembers(), getTeams()]);
  page({
    title: "Membres",
    sub: "Personnes rattachées aux équipes et bénéficiaires possibles d'une affectation.",
    actions: session.canWrite("teams") ? `<button class="btn btn-primary" id="newMember">+ Membre</button>` : "",
  });
  const cont = view(`<article class="card">${table({
    columns: [
      { label: "Code", render: (r) => `<span class="mono">${esc(r.code)}</span>` },
      { label: "Membre", render: (r) => `<span class="strong">${esc(r.first_name)} ${esc(r.last_name)}</span>` },
      { label: "Fonction", render: (r) => esc(r.function || "—") },
      { label: "Équipe", render: (r) => esc(byId(teams, r.team_id)?.name || "—") },
      { label: "Contact", render: (r) => esc(r.email || r.phone || "—") },
      { label: "Statut", render: (r) => badge(r.status) },
      { label: "", cls: "actions-col", render: (r) => session.canWrite("teams") ? `<button class="btn btn-sm" data-edit="${r.id}">Modifier</button>` : "" },
    ],
    rows: members, emptyTitle: "Aucun membre", emptyText: "Créez une personne avant de l'affecter.",
  })}</article>`);
  $("#newMember")?.addEventListener("click", () => memberForm(null, teams));
  $$("[data-edit]", cont).forEach((b) => b.addEventListener("click", () => memberForm(byId(members, b.dataset.edit), teams)));
}

function memberForm(member, teams) {
  const edit = Boolean(member?.id && member.first_name);
  const allTeams = teams || [];
  modalForm({
    title: edit ? "Modifier le membre" : "Nouveau membre",
    body: `<div class="form-grid">
      ${field({ name: "first_name", label: "Prénom", required: true, value: member?.first_name ?? "" })}
      ${field({ name: "last_name", label: "Nom", required: true, value: member?.last_name ?? "" })}
      ${field({ name: "function", label: "Fonction", value: member?.function ?? "" })}
      ${field({ name: "email", label: "E-mail", type: "email", value: member?.email ?? "" })}
      ${field({ name: "phone", label: "Téléphone", value: member?.phone ?? "" })}
      ${field({ name: "team_id", label: "Équipe", type: "select", value: member?.team_id ?? member?.id ?? "", options: [{ value: "", label: "Sans équipe" }, ...allTeams.map((t) => ({ value: t.id, label: t.name }))] })}
      ${edit ? field({ name: "status", label: "Statut", type: "select", value: member.status, options: [{ value: "ACTIF", label: "Actif" }, { value: "INACTIF", label: "Inactif" }] }) : ""}
    </div>`,
    submitLabel: edit ? "Enregistrer" : "Créer",
    onSubmit: async (data) => {
      const payload = { ...data, team_id: data.team_id ? Number(data.team_id) : null };
      if (edit) await api.patch(`/members/${member.id}`, payload); else await api.post("/members", payload);
      clearRefCache();
      location.reload();
    },
  });
  // Cas particulier : membre créé depuis une équipe -> équipe pré-sélectionnée.
  if (member && member.team_id && !member.first_name) {
    const select = document.querySelector('#modalForm select[name="team_id"]');
    if (select) select.value = String(member.team_id);
  }
}

/* ---------------- Affectations ---------------- */

export async function assignmentsView() {
  const [data, equipments, kits, teams, members] = await Promise.all([
    api.get("/assignments", { limit: 100 }), getEquipments(), getKits(), getTeams(), getMembers(),
  ]);
  page({
    title: "Affectations",
    sub: "Une affectation relie un équipement ou un kit à une personne ou une équipe.",
    actions: session.canWrite("assignments") ? `<button class="btn btn-primary" id="newAssignment">+ Nouvelle affectation</button>` : "",
  });

  const rows = data.items;
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Affectations</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Objet", render: (r) => `<span class="strong">${esc(r.equipment_reference || r.kit_reference || "—")}</span><div class="muted">${r.equipment_id ? "Équipement" : "Kit"}</div>` },
        { label: "Bénéficiaire", render: (r) => esc([r.first_name, r.last_name].filter(Boolean).join(" ") || r.team_name || "—") },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Affecté le", render: (r) => fmtDateTime(r.assigned_at) },
        { label: "Clôturé le", render: (r) => r.closed_at ? fmtDateTime(r.closed_at) : "—" },
        { label: "", cls: "actions-col", render: (r) => `<div class="row" style="justify-content:flex-end">
            <button class="btn btn-sm" data-view="${r.id}">Voir</button>
            ${session.canWrite("assignments") && r.status !== "CLOTUREE" ? `<button class="btn btn-sm btn-ok" data-close="${r.id}">Clôturer</button>` : ""}</div>` },
      ],
      rows,
      emptyTitle: "Aucune affectation",
      emptyText: "Affectez un équipement disponible ou un kit complet.",
    })}
  </article>`);

  $$("[data-view]", cont).forEach((b) => b.addEventListener("click", () => openAssignment(byId(rows, b.dataset.view))));
  bindRowClicks(cont, rows, openAssignment);
  $$("[data-close]", cont).forEach((b) => b.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "Clôturer l'affectation", danger: true, confirmLabel: "Clôturer",
      message: "La clôture n'est possible que si les composants sont revenus ou ont reçu une résolution terminale sur le constat exact.",
    });
    if (!ok) return;
    try { await api.post(`/assignments/${b.dataset.close}/close`, {}); toast("Affectation clôturée.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error", 6500); }
  }));

  $("#newAssignment")?.addEventListener("click", () => {
    const availableEq = equipments.filter((e) => e.statut_gestion === "DISPONIBLE");
    const availableKits = kits.filter((k) => k.statut_gestion === "DISPONIBLE");
    const activeMembers = members.filter((m) => m.status === "ACTIF");
    modalForm({
      title: "Nouvelle affectation",
      body: `<div class="form-grid">
        ${field({ name: "object_type", label: "Type d'objet", type: "select", options: [{ value: "EQUIPEMENT", label: "Équipement" }, { value: "KIT", label: "Kit" }] })}
        ${field({ name: "object_id", label: "Objet", required: true, type: "select", options: [...availableEq.map((e) => ({ value: `E:${e.id}`, label: `Équipement ${e.reference} — ${e.name}` })), ...availableKits.map((k) => ({ value: `K:${k.id}`, label: `Kit ${k.reference} — ${k.name}` }))] })}
        ${field({ name: "beneficiary_type", label: "Type de bénéficiaire", type: "select", options: [{ value: "PERSONNE", label: "Personne" }, { value: "EQUIPE", label: "Équipe" }] })}
        ${field({ name: "beneficiary_id", label: "Bénéficiaire", required: true, type: "select", options: [...activeMembers.map((m) => ({ value: `M:${m.id}`, label: `Personne — ${m.first_name} ${m.last_name}` })), ...teams.map((t) => ({ value: `T:${t.id}`, label: `Équipe — ${t.name}` }))] })}
        ${field({ name: "note", label: "Note", type: "textarea", full: true })}
      </div>`,
      submitLabel: "Affecter",
      onSubmit: async (data) => {
        const [objType, objId] = data.object_id.split(":");
        const [benType, benId] = data.beneficiary_id.split(":");
        const payload = { note: data.note || "" };
        if (objType === "E") payload.equipment_id = Number(objId); else payload.kit_id = Number(objId);
        if (benType === "M") payload.beneficiary_member_id = Number(benId); else payload.beneficiary_team_id = Number(benId);
        await api.post("/assignments", payload);
        clearRefCache();
        location.reload();
      },
    });
  });
}

function openAssignment(row) {
  if (!row) return;
  openModal(`
    <div class="modal-head"><h2>${esc(row.reference)}</h2><button class="icon-btn" data-close-modal aria-label="Fermer">✕</button></div>
    <div class="modal-body">
      ${infoRow([
        ["Objet", `<span class="strong">${esc(row.equipment_reference || row.kit_reference || "—")}</span>`],
        ["Type", row.equipment_id ? "Équipement" : "Kit"],
        ["Bénéficiaire", esc([row.first_name, row.last_name].filter(Boolean).join(" ") || row.team_name || "—")],
        ["Statut", badge(row.status)],
        ["Affecté le", fmtDateTime(row.assigned_at)],
        ["Clôturé le", row.closed_at ? fmtDateTime(row.closed_at) : "—"],
      ])}
      ${row.note ? `<p class="mt-16"><strong>Note :</strong> ${esc(row.note)}</p>` : ""}
      <p class="hint mt-16">La clôture exceptionnelle et l'ouverture automatique de litige ne sont pas disponibles.</p>
    </div>`);
  document.querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", closeModal));
}
