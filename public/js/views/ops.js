/* B4.3 — Litiges, maintenance avec vérification, inventaires physiques. */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindRowClicks, badge, label, esc, fmtDate, fmtDateTime, field,
  confirmAction, infoRow, notice, toast, $, $$, openModal, closeModal, emptyState,
} from "../ui.js";
import {
  getEquipments, getLocations, getUsers, byId, modalForm, clearRefCache,
  openDisputeForOrigin, openConfirmationForLine,
} from "./shared.js";

const ETATS_OK = ["NEUF", "BON", "USAGE"];

/* ---------------- Litiges ---------------- */

export async function disputesView() {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const status = params.get("status") || "";
  const constat = params.get("constat") || "";
  const [data, equipments, receptionLines, allDisputes] = await Promise.all([
    api.get("/disputes", { status, limit: 100 }),
    getEquipments(),
    api.get("/reception-lines", { constat, limit: 100 }),
    api.get("/disputes", { limit: 200 }),
  ]);
  const openByEquipment = new Set(allDisputes.items.filter((d) => d.status !== "CLOTURE").map((d) => d.equipment_id));
  const canRecord = session.canWrite("receptions");
  const canDispute = session.can("disputes", "open");

  page({
    title: "Litiges & constats",
    sub: "Un litige part d'un constat ABSENT ou REFUSÉ, avec son origine exacte. Une confirmation A_CONFIRMER est un nouvel événement.",
    actions: canDispute ? `<button class="btn btn-primary" id="newDispute">+ Nouveau litige</button>` : "",
  });

  const rows = data.items;
  const recRows = receptionLines.items;
  const cont = view(`
    <div class="toolbar">
      <label class="field" style="min-width:200px"><span>Statut</span><select class="select" id="statusFilter">
        <option value="">Tous</option>
        ${["OUVERT", "EN_COURS", "CLOTURE"].map((v) => `<option value="${v}" ${v === status ? "selected" : ""}>${label(v)}</option>`).join("")}
      </select></label>
      <span class="hint">${data.total} litige(s)</span>
    </div>
    <article class="card">${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Équipement", render: (r) => esc(byId(equipments, r.equipment_id)?.reference || `#${r.equipment_id}`) },
        { label: "Constat", render: (r) => badge(r.constat) },
        { label: "Priorité", render: (r) => badge(r.priority) },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Ouvert le", render: (r) => fmtDateTime(r.opened_at) },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows, emptyTitle: "Aucun litige",
    })}</article>

    <article class="card mt-16"><div class="card-head"><h2>Constats de réception</h2><span class="hint">${receptionLines.total} ligne(s)</span></div>
      <div class="card-body"><div class="filters">
        <label class="field"><span>Constat</span><select class="select" id="constatFilter">
          <option value="">Tous</option>
          ${["A_CONFIRMER", "ABSENT", "REFUSE", "RECU"].map((v) => `<option value="${v}" ${v === constat ? "selected" : ""}>${label(v)}</option>`).join("")}
        </select></label>
        <p class="hint" style="margin:0">Origine : manifeste et réception liés à chaque constat.</p>
      </div></div>
      ${table({
        columns: [
          { label: "Réception", render: (l) => `<a class="mono" href="#/receptions/${l.reception_id}">${esc(l.reception_reference)}</a><div class="muted small">${esc(l.manifest_number)}</div>` },
          { label: "Équipement", render: (l) => `<span class="mono">${esc(l.equipment_reference)}</span><div class="muted">${esc(l.equipment_name)}</div>` },
          { label: "Constat", render: (l) => badge(l.constat) },
          { label: "Observation", render: (l) => esc(l.comment || "—") },
          { label: "Reçu le", render: (l) => fmtDateTime(l.received_at) },
          { label: "", cls: "actions-col", render: (l) => {
            const parts = [];
            if (l.constat === "A_CONFIRMER") {
              if (l.confirmed) parts.push(`<span class="badge badge-ok">Confirmé</span>`);
              else if (canRecord) parts.push(`<button class="btn btn-sm btn-primary" data-confirm="${l.id}">Confirmer</button>`);
              else parts.push(`<span class="badge badge-warn">À confirmer</span>`);
            }
            if ((l.constat === "ABSENT" || l.constat === "REFUSE")) {
              if (openByEquipment.has(l.equipment_id)) parts.push(`<span class="badge badge-warn">Litige ouvert</span>`);
              else if (canDispute) parts.push(`<button class="btn btn-sm" data-dispute="${l.id}">Ouvrir un litige</button>`);
            }
            return parts.join(" ");
          } },
        ],
        rows: recRows, emptyTitle: "Aucun constat de réception", emptyText: "Les constats apparaissent après une réception.",
      })}
    </article>`);

  $("#statusFilter").addEventListener("change", (e) => { const q = new URLSearchParams(location.hash.split("?")[1] || ""); if (e.target.value) q.set("status", e.target.value); else q.delete("status"); location.hash = `#/disputes?${q.toString()}`; });
  $("#constatFilter").addEventListener("change", (e) => { const q = new URLSearchParams(location.hash.split("?")[1] || ""); if (e.target.value) q.set("constat", e.target.value); else q.delete("constat"); location.hash = `#/disputes?${q.toString()}`; });
  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", () => openDispute(Number(b.dataset.open))));
  bindRowClicks(cont, rows, (r) => openDispute(r.id));
  $$("[data-dispute]", cont).forEach((b) => b.addEventListener("click", () => openDisputeForOrigin(recRows.find((l) => l.id === Number(b.dataset.dispute)), "RECEPTION")));
  $$("[data-confirm]", cont).forEach(async (b) => {
    const line = recRows.find((l) => l.id === Number(b.dataset.confirm));
    openConfirmationForLine(line, await getLocations());
  });
  $("#newDispute")?.addEventListener("click", () => openDisputeForm(equipments));
}

async function collectReturnLines() {
  const returns = await api.get("/returns", { limit: 50 });
  const lines = [];
  for (const r of returns.items) {
    try {
      const d = await api.get(`/returns/${r.id}`);
      for (const l of d.return.lines || []) lines.push({ ...l, return_reference: r.reference, return_id: r.id });
    } catch { /* ignore */ }
  }
  return lines;
}

async function openDisputeForm(equipments) {
  const [returnLines, recRes, allDisputes] = await Promise.all([
    collectReturnLines(),
    api.get("/reception-lines", { limit: 100 }),
    api.get("/disputes", { limit: 200 }),
  ]);
  const openByEquipment = new Set(allDisputes.items.filter((d) => d.status !== "CLOTURE").map((d) => d.equipment_id));
  const recLines = recRes.items.filter((l) => l.constat === "ABSENT" || l.constat === "REFUSE");
  const usableReturns = returnLines.filter((l) => l.constat !== "PRESENT").map((l) => ({ ...l, kind: "RETURN" }));
  const usableRecs = recLines.filter((l) => !openByEquipment.has(l.equipment_id)).map((l) => ({ ...l, kind: "RECEPTION" }));
  const usable = [...usableRecs, ...usableReturns].filter((l) => !openByEquipment.has(l.equipment_id));
  modalForm({
    title: "Ouvrir un litige",
    intro: "L'origine du constat est obligatoire. L'ouverture automatique n'existe pas : elle est toujours manuelle.",
    body: `<div class="form-grid">
      ${field({ name: "origin", label: "Constat d'origine", required: true, type: "select", options: usable.map((l) => ({
        value: `${l.kind}:${l.id}:${l.equipment_id}`,
        label: l.kind === "RECEPTION"
          ? `${l.reception_reference} — équipement #${l.equipment_id} — ${label(l.constat)}`
          : `${l.return_reference} — équipement #${l.equipment_id} — ${label(l.constat)}`,
      })), hint: usable.length ? "" : "Aucune ligne de retour ou de réception non présente disponible." })}
      ${field({ name: "priority", label: "Priorité", type: "select", options: [{ value: "MOYENNE", label: "Moyenne" }, { value: "HAUTE", label: "Haute" }, { value: "BASSE", label: "Basse" }] })}
      ${field({ name: "comment", label: "Commentaire", type: "textarea", full: true })}
    </div>`,
    submitLabel: "Ouvrir le litige",
    onSubmit: async (data) => {
      const [kind, lineId, equipmentId] = data.origin.split(":");
      const line = usable.find((l) => l.kind === kind && String(l.id) === lineId);
      const payload = { equipment_id: Number(equipmentId), constat: line.constat, priority: data.priority, comment: data.comment || "" };
      if (kind === "RECEPTION") payload.reception_composant_origine_id = Number(lineId);
      else payload.retour_composant_origine_id = Number(lineId);
      await api.post("/disputes", payload);
      location.reload();
    },
  });
}

async function openDispute(id) {
  const data = await api.get(`/disputes/${id}`);
  const d = data.dispute;
  const open = d.status !== "CLOTURE";
  openModal(`
    <div class="modal-head"><div><p class="eyebrow">${esc(d.reference)}</p><h2>Litige équipement #${d.equipment_id}</h2></div><button class="icon-btn" data-close-modal aria-label="Fermer">✕</button></div>
    <div class="modal-body">
      ${infoRow([
        ["Constat", badge(d.constat)], ["Priorité", badge(d.priority)], ["Statut", badge(d.status)],
        ["Ouvert le", fmtDateTime(d.opened_at)], ["Clôturé le", d.closed_at ? fmtDateTime(d.closed_at) : "—"],
      ])}
      ${d.comment ? `<p class="mt-16"><strong>Commentaire :</strong> ${esc(d.comment)}</p>` : ""}
      ${d.decision ? `<p><strong>Décision :</strong> ${esc(d.decision)}</p>` : ""}
      <h3 class="mt-16" style="font-size:13px">Événements</h3>
      ${(d.events || []).length ? `<ul class="timeline">${d.events.map((e) => `<li><div><strong>${esc(e.action)}</strong></div><div class="when">${fmtDateTime(e.created_at)}</div>${e.comment ? `<div class="small muted">${esc(e.comment)}</div>` : ""}</li>`).join("")}</ul>` : `<p class="hint">Aucun événement.</p>`}
      ${open ? `<div class="notice warn mt-16">La clôture exige une décision écrite. Elle est réservée aux rôles autorisés.</div>` : ""}
      <div class="form-actions">
        <button class="btn" data-close-modal>Fermer</button>
        ${open && session.canWrite("disputes") ? `<button class="btn btn-soft" id="addEvent">Ajouter un événement</button>` : ""}
        ${open && session.can("disputes", "close") ? `<button class="btn btn-primary" id="closeDispute">Clôturer</button>` : ""}
      </div>
    </div>`);
  $$("[data-close-modal]").forEach((b) => b.addEventListener("click", closeModal));
  $("#addEvent")?.addEventListener("click", () => {
    closeModal();
    modalForm({
      title: "Ajouter un événement au litige",
      body: `<div class="form-grid">${field({ name: "action", label: "Action", required: true })}${field({ name: "comment", label: "Commentaire", type: "textarea", full: true })}</div>`,
      onSubmit: async (data) => { await api.post(`/disputes/${id}/events`, data); location.reload(); },
    });
  });
  $("#closeDispute")?.addEventListener("click", () => {
    closeModal();
    modalForm({
      title: "Clôturer le litige",
      body: `<div class="form-grid">${field({ name: "decision", label: "Décision", required: true, type: "textarea", full: true, hint: "Décision motivée, 1 caractère minimum." })}</div>`,
      submitLabel: "Clôturer", submitKind: "btn-danger",
      onSubmit: async (data) => { await api.post(`/disputes/${id}/close`, { decision: data.decision }); location.reload(); },
    });
  });
}

/* ---------------- Maintenance ---------------- */

export async function maintenanceView() {
  const status = new URLSearchParams(location.hash.split("?")[1] || "").get("status") || "";
  const [data, equipments] = await Promise.all([api.get("/maintenance", { status, limit: 100 }), getEquipments()]);
  page({
    title: "Maintenance",
    sub: "La clôture exige un retour puis une vérification enregistrée (auteur, date, état physique).",
    actions: session.can("maintenance", "open") ? `<button class="btn btn-primary" id="newMaint">+ Nouvel ordre</button>` : "",
  });

  const rows = data.items;
  const cont = view(`
    <div class="toolbar">
      <label class="field" style="min-width:200px"><span>Statut</span><select class="select" id="statusFilter">
        <option value="">Tous</option>${["OUVERT", "EN_COURS", "CLOTURE", "ANNULE"].map((v) => `<option value="${v}" ${v === status ? "selected" : ""}>${label(v)}</option>`).join("")}
      </select></label>
      <span class="hint">${data.total} ordre(s)</span>
    </div>
    <article class="card">${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Équipement", render: (r) => esc(byId(equipments, r.equipment_id)?.reference || `#${r.equipment_id}`) },
        { label: "Intervention", render: (r) => esc(r.intervention_type) },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Vérification", render: (r) => r.verified_at ? `${badge(r.verified_etat_physique)} <span class="muted small">${fmtDateTime(r.verified_at)}</span>` : `<span class="muted">—</span>` },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows, emptyTitle: "Aucun ordre de maintenance",
    })}</article>`);

  $("#statusFilter").addEventListener("change", (e) => { location.hash = `#/maintenance${e.target.value ? `?status=${e.target.value}` : ""}`; });
  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", () => { location.hash = `#/maintenance/${b.dataset.open}`; }));
  bindRowClicks(cont, rows, (r) => { location.hash = `#/maintenance/${r.id}`; });
  $("#newMaint")?.addEventListener("click", () => {
    const eligible = equipments.filter((e) => e.statut_gestion !== "RETIRE" && !["PERDU", "VOLE"].includes(e.presence));
    modalForm({
      title: "Nouvel ordre de maintenance",
      body: `<div class="form-grid">
        ${field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: eligible.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}
        ${field({ name: "intervention_type", label: "Type d'intervention", required: true, placeholder: "Réparation écran" })}
        ${field({ name: "provider", label: "Prestataire", value: "" })}
        ${field({ name: "diagnosis", label: "Diagnostic initial", type: "textarea", full: true })}
      </div>`,
      submitLabel: "Ouvrir l'ordre",
      onSubmit: async (data) => { await api.post("/maintenance", { ...data, equipment_id: Number(data.equipment_id) }); clearRefCache(); location.reload(); },
    });
  });
}

export async function maintenanceDetail(params) {
  const id = Number(params.id);
  const data = await api.get(`/maintenance/${id}`);
  const m = data.maintenance;
  page({
    title: `Maintenance ${m.reference}`,
    sub: `${label(m.status)} · ${m.intervention_type}`,
    actions: `<a class="btn" href="#/maintenance">← Maintenance</a>
      ${m.status === "OUVERT" && session.canWrite("maintenance") ? `<button class="btn" id="startBtn">Démarrer</button>` : ""}
      ${m.status === "EN_COURS" && !m.returned_at && session.canWrite("maintenance") ? `<button class="btn" id="returnBtn">Enregistrer le retour</button>` : ""}
      ${m.status === "EN_COURS" && m.returned_at && session.can("maintenance", "verify") ? `<button class="btn" id="verifyBtn">Vérifier</button>` : ""}
      ${m.status === "EN_COURS" && m.verified_at && session.can("maintenance", "close") ? `<button class="btn btn-primary" id="closeBtn">Clôturer</button>` : ""}`,
  });

  view(`<div class="two-col">
    <article class="card"><div class="card-body">${infoRow([
      ["Équipement", `#${m.equipment_id}`],
      ["Statut", badge(m.status)],
      ["Intervention", esc(m.intervention_type)],
      ["Prestataire", esc(m.provider || "—")],
      ["Ouvert le", fmtDateTime(m.opened_at)],
      ["Retour enregistré", m.returned_at ? fmtDateTime(m.returned_at) : "—"],
      ["Vérifié le", m.verified_at ? fmtDateTime(m.verified_at) : "—"],
      ["Vérifié par", m.verified_by ? `utilisateur #${m.verified_by}` : "—"],
      ["État vérifié", m.verified_etat_physique ? badge(m.verified_etat_physique) : "—"],
      ["Clôturé le", m.closed_at ? fmtDateTime(m.closed_at) : "—"],
    ])}
    <p class="mt-16"><strong>Diagnostic :</strong> ${esc(m.diagnosis || "—")}</p>
    ${m.verification_note ? `<p><strong>Note de vérification :</strong> ${esc(m.verification_note)}</p>` : ""}
    </div></article>
    <article class="card"><div class="card-head"><h2>Vérification serveur</h2></div><div class="card-body">
      ${m.verified_at ? notice(`Vérification enregistrée par l'utilisateur #${m.verified_by} le ${fmtDateTime(m.verified_at)}. État physique retenu : <strong>${esc(label(m.verified_etat_physique))}</strong>.`, "") : notice("Aucune vérification enregistrée. La clôture reste bloquée.", "warn")}
      <h3 class="mt-16" style="font-size:13px">Mouvements</h3>
      ${(m.movements || []).length ? `<ul class="timeline">${m.movements.map((mv) => `<li><div><strong>${esc(label(mv.type))}</strong></div><div class="when">${fmtDateTime(mv.occurred_at)}</div></li>`).join("")}</ul>` : `<p class="hint">Aucun mouvement.</p>`}
    </div></article>
  </div>`);

  const run = async (fn, labelText) => { try { await fn(); toast(labelText, "ok"); location.reload(); } catch (err) { toast(err.message, "error", 6500); } };
  $("#startBtn")?.addEventListener("click", () => run(() => api.post(`/maintenance/${id}/start`, {}), "Maintenance démarrée."));
  $("#returnBtn")?.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Retour de maintenance", message: "L'équipement revient du prestataire. La vérification est encore requise avant clôture.", confirmLabel: "Enregistrer le retour" });
    if (ok) run(() => api.post(`/maintenance/${id}/return`, {}), "Retour enregistré.");
  });
  $("#verifyBtn")?.addEventListener("click", () => modalForm({
    title: "Vérification de maintenance",
    intro: "Seuls NEUF, BON et USAGE permettent la remise en disponibilité.",
    body: `<div class="form-grid">
      ${field({ name: "etat_physique", label: "État physique constaté", required: true, type: "select", options: ETATS_OK.map((v) => ({ value: v, label: label(v) })) })}
      ${field({ name: "note", label: "Note de vérification", type: "textarea", full: true })}
    </div>`,
    submitLabel: "Enregistrer la vérification",
    onSubmit: async (data) => { await api.post(`/maintenance/${id}/verify`, data); location.reload(); },
  }));
  $("#closeBtn")?.addEventListener("click", () => modalForm({
    title: "Clôturer la maintenance",
    body: `<div class="form-grid">${field({ name: "diagnosis", label: "Diagnostic final", type: "textarea", full: true, value: m.diagnosis || "" })}</div>`,
    submitLabel: "Clôturer", submitKind: "btn-primary",
    onSubmit: async (data) => { await api.post(`/maintenance/${id}/close`, data); location.reload(); },
  }));
}

/* ---------------- Inventaires ---------------- */

export async function inventoriesView() {
  const [data, locations] = await Promise.all([api.get("/inventories", { limit: 100 }), getLocations()]);
  page({
    title: "Inventaires physiques",
    sub: "Chaque relevé est daté. Un équipement non trouvé devient NON_LOCALISÉ, jamais PERDU.",
    actions: session.canWrite("inventories") ? `<button class="btn btn-primary" id="newInv">+ Nouvel inventaire</button>` : "",
  });

  const rows = data.items;
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Campagnes</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Périmètre", render: (r) => esc(byId(locations, r.perimeter_location_id)?.name || `#${r.perimeter_location_id}`) },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Début", render: (r) => fmtDateTime(r.started_at) },
        { label: "Clôture", render: (r) => r.closed_at ? fmtDateTime(r.closed_at) : "—" },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows, emptyTitle: "Aucun inventaire",
    })}</article>`);

  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", () => { location.hash = `#/inventories/${b.dataset.open}`; }));
  bindRowClicks(cont, rows, (r) => { location.hash = `#/inventories/${r.id}`; });
  $("#newInv")?.addEventListener("click", async () => {
    let users = [];
    if (session.canRead("users")) { try { users = await getUsers(); } catch { users = []; } }
    modalForm({
      title: "Nouvel inventaire",
      intro: users.length ? "" : "Le responsable sera l'utilisateur connecté (compte courant).",
      body: `<div class="form-grid">
        ${field({ name: "perimeter_location_id", label: "Périmètre (emplacement)", required: true, type: "select", options: locations.map((l) => ({ value: l.id, label: l.name })) })}
        ${users.length ? field({ name: "responsible_id", label: "Responsable", type: "select", options: [{ value: "", label: "Utilisateur courant" }, ...users.map((u) => ({ value: u.id, label: `${u.username} — ${label(u.role_code)}` }))] }) : ""}
      </div>`,
      submitLabel: "Démarrer",
      onSubmit: async (data) => { const r = await api.post("/inventories", { perimeter_location_id: Number(data.perimeter_location_id), responsible_id: data.responsible_id ? Number(data.responsible_id) : undefined }); location.hash = `#/inventories/${r.inventory.id}`; },
    });
  });
}

export async function inventoryDetail(params) {
  const id = Number(params.id);
  const [data, anomalies, equipments, locations] = await Promise.all([
    api.get(`/inventories/${id}`), api.get(`/inventories/${id}/anomalies`), getEquipments(), getLocations(),
  ]);
  const inv = data.inventory;
  const closed = inv.status === "CLOTURE";
  page({
    title: `Inventaire ${inv.reference}`,
    sub: `${byId(locations, inv.perimeter_location_id)?.name || "—"} · ${label(inv.status)} · ${inv.lines.length} relevé(s)`,
    actions: `<a class="btn" href="#/inventories">← Inventaires</a>
      ${!closed && session.canWrite("inventories") ? `<button class="btn" id="addLine">+ Relevé</button>` : ""}
      ${!closed && session.can("inventories", "close") ? `<button class="btn btn-primary" id="closeInv">Clôturer</button>` : ""}`,
  });

  const cont = view(`
    <div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <article class="kpi"><span class="kpi-label">Relevés</span><strong class="kpi-value">${inv.lines.length}</strong><span class="kpi-note">Lignes enregistrées</span></article>
      <article class="kpi"><span class="kpi-label">Trouvés</span><strong class="kpi-value">${inv.lines.filter((l) => l.constat === "TROUVE").length}</strong><span class="kpi-note">Constat TROUVE</span></article>
      <article class="kpi"><span class="kpi-label">Anomalies</span><strong class="kpi-value">${anomalies.anomalies.length}</strong><span class="kpi-note">Non trouvés et écarts</span></article>
    </div>
    ${closed ? notice("Campagne clôturée : les relevés sont figés.", "warn") : ""}
    <article class="card mt-16"><div class="card-head"><h2>Relevés</h2><span class="hint">${inv.lines.length}</span></div>
      ${table({
        columns: [
          { label: "Équipement", render: (l) => esc(byId(equipments, l.equipment_id)?.reference || `#${l.equipment_id}`) },
          { label: "Constat", render: (l) => badge(l.constat) },
          { label: "Attendu", render: (l) => esc(byId(locations, l.expected_location_id)?.name || "—") },
          { label: "Observé", render: (l) => esc(byId(locations, l.observed_location_id)?.name || "—") },
          { label: "Commentaire", render: (l) => esc(l.comment || "—") },
          { label: "Relevé le", render: (l) => fmtDateTime(l.observed_at) },
          { label: "", cls: "actions-col", render: (l) => !closed && session.canWrite("inventories") ? `<button class="btn btn-sm" data-edit="${l.id}">Corriger</button>` : "" },
        ],
        rows: inv.lines, emptyTitle: "Aucun relevé", emptyText: "Ajoutez un constat par équipement.",
      })}
    </article>`);

  $("#addLine")?.addEventListener("click", () => inventoryLineForm(id, null, equipments, locations));
  $$("[data-edit]", cont).forEach((b) => b.addEventListener("click", () => inventoryLineForm(id, inv.lines.find((l) => l.id === Number(b.dataset.edit)), equipments, locations)));
  $("#closeInv")?.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Clôturer l'inventaire", message: "Les relevés seront figés. Les écarts restent visibles dans les anomalies.", confirmLabel: "Clôturer" });
    if (!ok) return;
    try { await api.post(`/inventories/${id}/close`, {}); toast("Inventaire clôturé.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  });
}

function inventoryLineForm(inventoryId, line, equipments, locations) {
  const edit = Boolean(line);
  modalForm({
    title: edit ? "Corriger un relevé" : "Ajouter un relevé",
    body: `<div class="form-grid">
      ${edit ? `<input type="hidden" name="equipment_id" value="${line.equipment_id}" />`
        : field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: equipments.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}
      ${field({ name: "constat", label: "Constat", required: true, type: "select", value: line?.constat ?? "TROUVE", options: [{ value: "TROUVE", label: "Trouvé" }, { value: "NON_TROUVE", label: "Non trouvé" }, { value: "ECART_LOCALISATION", label: "Écart de localisation" }] })}
      ${field({ name: "observed_location_id", label: "Emplacement observé", type: "select", value: line?.observed_location_id ?? "", options: [{ value: "", label: "—" }, ...locations.map((l) => ({ value: l.id, label: l.name }))], hint: "Requis pour un écart de localisation." })}
      ${field({ name: "comment", label: "Commentaire", type: "textarea", full: true, value: line?.comment ?? "" })}
    </div>`,
    submitLabel: edit ? "Enregistrer" : "Ajouter",
    onSubmit: async (data) => {
      const payload = { constat: data.constat, observed_location_id: data.observed_location_id ? Number(data.observed_location_id) : null, comment: data.comment || "" };
      if (edit) await api.patch(`/inventories/${inventoryId}/lines/${line.id}`, payload);
      else await api.post(`/inventories/${inventoryId}/lines`, { ...payload, equipment_id: Number(data.equipment_id) });
      location.reload();
    },
  });
}
