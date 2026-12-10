/* B4.3 — Manifestes, scellement, départs, réceptions, retours, résolutions. */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, bindRowClicks, badge, label, esc, fmtDate, fmtDateTime, field,
  confirmAction, infoRow, emptyState, notice, toast, $, $$,
} from "../ui.js";
import {
  getLocations, getEquipments, getKits, getTeams, clearRefCache, modalForm, byId,
  openConfirmationForLine, openDisputeForOrigin,
} from "./shared.js";

/* ---------------- Manifestes ---------------- */

export async function manifestsView() {
  const [data, equipments, kits, locations] = await Promise.all([
    api.get("/manifests", { limit: 100 }), getEquipments(), getKits(), getLocations(),
  ]);
  page({
    title: "Manifestes & scellement",
    sub: "Un manifeste scellé est immuable. Le départ puis la réception suivent le scellement.",
    actions: session.canWrite("manifests") ? `<button class="btn btn-primary" id="newManifest">+ Nouveau manifeste</button>` : "",
  });

  const rows = data.items;
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Manifestes</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "N° manifeste", render: (r) => `<span class="mono">${esc(r.number)}</span>` },
        { label: "Objet", render: (r) => r.kit_id ? "Kit" : "Équipement" },
        { label: "Trajet", render: (r) => `${esc(r.origin_name || "—")} → <strong>${esc(r.destination_name || "—")}</strong>` },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Scellé le", render: (r) => r.sealed_at ? fmtDateTime(r.sealed_at) : "—" },
        { label: "Scellé n°", render: (r) => `<span class="mono">${esc(r.seal_number || "—")}</span>` },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows, emptyTitle: "Aucun manifeste",
      emptyText: "Créez un manifeste pour un équipement disponible.",
    })}
  </article>`);

  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); location.hash = `#/manifests/${b.dataset.open}`; }));
  bindRowClicks(cont, rows, (r) => { location.hash = `#/manifests/${r.id}`; });

  $("#newManifest")?.addEventListener("click", () => {
    const availableEq = equipments.filter((e) => e.statut_gestion === "DISPONIBLE");
    const availableKits = kits.filter((k) => k.statut_gestion === "DISPONIBLE");
    modalForm({
      title: "Nouveau manifeste",
      intro: "Le manifeste démarre en BROUILLON. Il devient immuable après scellement.",
      body: `<div class="form-grid">
        ${field({ name: "object", label: "Objet", required: true, type: "select", options: [...availableEq.map((e) => ({ value: `E:${e.id}`, label: `Équipement ${e.reference} — ${e.name}` })), ...availableKits.map((k) => ({ value: `K:${k.id}`, label: `Kit ${k.reference} — ${k.name}` }))] })}
        ${field({ name: "origin_location_id", label: "Origine", type: "select", options: [{ value: "", label: "Non précisée" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
        ${field({ name: "destination_location_id", label: "Destination", required: true, type: "select", options: [{ value: "", label: "Choisir…" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
      </div>`,
      submitLabel: "Créer le brouillon",
      onSubmit: async (data) => {
        const [type, objId] = data.object.split(":");
        const payload = { origin_location_id: data.origin_location_id ? Number(data.origin_location_id) : null, destination_location_id: Number(data.destination_location_id) };
        if (type === "E") payload.equipment_id = Number(objId); else payload.kit_id = Number(objId);
        const r = await api.post("/manifests", payload);
        clearRefCache();
        location.hash = `#/manifests/${r.manifest.id}`;
      },
    });
  });
}

export async function manifestDetail(params) {
  const id = Number(params.id);
  const [data, equipments, locations] = await Promise.all([api.get(`/manifests/${id}`), getEquipments(), getLocations()]);
  const m = data.manifest;
  const isDraft = m.status === "BROUILLON";
  const canWrite = session.canWrite("manifests");
  const available = equipments.filter((e) => e.statut_gestion === "DISPONIBLE");
  const included = (m.lines || []).filter((l) => l.included);
  const sealChecks = m.seal_checks || { ok: true, issues: [] };
  const pendingIds = m.reception_state?.pending || [];
  const pendingEquipments = included.filter((l) => pendingIds.includes(l.equipment_id));
  const sealTitle = sealChecks.ok ? "" : ` title="${esc(sealChecks.issues.join(" "))}"`;

  page({
    title: `Manifeste ${m.number}`,
    sub: `${m.origin_name || "Origine ?"} → ${m.destination_name || "Destination ?"} · ${label(m.status)}${m.kit_id ? " · kit" : ""}`,
    actions: `<a class="btn" href="#/manifests">← Manifestes</a>
      ${canWrite && isDraft ? `<button class="btn" id="addLine">+ Ligne</button>` : ""}
      ${canWrite && isDraft ? `<button class="btn btn-primary" id="sealBtn" ${sealChecks.ok ? "" : "disabled"}${sealTitle}>Sceller</button>` : ""}
      ${session.can("manifests", "seal") && m.status === "SCELLE" ? `<button class="btn btn-primary" id="departBtn">Déclarer le départ</button>` : ""}
      ${session.can("receptions", "record") && m.status === "EN_TRANSIT" && pendingEquipments.length ? `<button class="btn btn-primary" id="receptionBtn">Réceptionner</button>` : ""}`,
  });

  const cont = view(`
    <div class="two-col">
      <article class="card"><div class="card-body">${infoRow([
        ["Numéro", `<span class="mono">${esc(m.number)}</span>`],
        ["Statut", badge(m.status)],
        ["Objet", m.kit_id ? `Kit #${m.kit_id}` : `Équipement #${m.equipment_id}`],
        ["Origine", esc(m.origin_name || "—")],
        ["Destination", esc(m.destination_name || "—")],
        ["Scellé n°", `<span class="mono">${esc(m.seal_number || "—")}</span>`],
        ["Scellé le", m.sealed_at ? fmtDateTime(m.sealed_at) : "—"],
        ["Créé le", fmtDateTime(m.created_at)],
      ])}</div></article>
      <article class="card"><div class="card-head"><h2>Progression</h2></div><div class="card-body">
        <ul class="timeline">
          <li><strong>Brouillon</strong><div class="when">${fmtDateTime(m.created_at)}</div></li>
          <li><strong>Scellement</strong><div class="when">${m.sealed_at ? fmtDateTime(m.sealed_at) : "En attente"}</div></li>
          <li><strong>Départ physique</strong><div class="when">${m.departure ? fmtDateTime(m.departure.departed_at) : "En attente"}</div></li>
          <li><strong>Réception</strong><div class="when">${(m.receptions || []).length ? `${m.receptions.length} réception(s)` : "En attente"}</div></li>
        </ul>
      </div></article>
    </div>

    ${!isDraft ? `<div class="mt-16">${notice(`Manifeste ${label(m.status).toLowerCase()} : le contenu et le scellement sont figés. Toute correction passe par un nouveau manifeste.`, "warn")}</div>` : ""}
    ${!sealChecks.ok && isDraft ? `<div class="mt-16">${notice(`<strong>Scellement bloqué :</strong><ul style="margin:6px 0 0 16px;padding:0">${sealChecks.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`, "bad")}</div>` : ""}

    ${m.kit_id && m.kit ? `<article class="card mt-16"><div class="card-head"><h2>Composition du kit</h2><span class="hint">Le manifeste fige la copie réelle au moment de sa création</span></div>
      <div class="card-body">
        <div class="two-col">
          <div><p class="eyebrow">Composition réelle active</p>
            ${m.kit.composition.active.length ? `<ul class="stat-rows">${m.kit.composition.active.map((c) => `<li><span class="k">${esc(c.equipment_reference)}</span><span>${esc(c.equipment_name)}</span></li>`).join("")}</ul>` : `<p class="hint">Aucun composant actif.</p>`}
          </div>
          <div><p class="eyebrow">Attendu du modèle</p>
            ${m.kit.completeness.comparison.length ? m.kit.completeness.comparison.map((c) => `<div class="bar-row"><span>${esc(c.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.min(100, Math.round((c.actual / Math.max(1, c.required)) * 100))}%"></span></span><strong>${c.actual}/${c.required}</strong></div>`).join("") : `<p class="hint">Aucune attente définie.</p>`}
          </div>
        </div>
      </div></article>` : ""}

    <article class="card mt-16"><div class="card-head"><h2>Lignes incluses</h2><span class="hint">${included.length}${m.kit_id ? " composant(s) du kit" : ""}</span></div>
      ${table({
        columns: [
          { label: "Référence", render: (r) => `<span class="mono">${esc(r.equipment_reference)}</span>` },
          { label: "Équipement", render: (r) => `<span class="strong">${esc(r.equipment_name)}</span>` },
          { label: "Statut", render: (r) => badge(r.statut_gestion) },
          { label: "", cls: "actions-col", render: (r) => isDraft && canWrite ? `<button class="btn btn-sm btn-danger" data-del-line="${r.id}">Retirer</button>` : "" },
        ],
        rows: included, emptyTitle: "Manifeste vide", emptyText: isDraft ? "Ajoutez au moins une ligne avant le scellement." : "Aucune ligne.",
      })}
    </article>

    <div class="two-col mt-16">
      <article class="card"><div class="card-head"><h2>Exclusions</h2>${isDraft && canWrite ? `<button class="btn btn-sm" id="addExclusion">+ Exclusion</button>` : ""}</div>
        ${table({
          columns: [
            { label: "Référence", render: (r) => `<span class="mono">${esc(r.equipment_reference)}</span>` },
            { label: "Motif", render: (r) => esc(r.reason) },
            { label: "Statut", render: (r) => badge(r.status) },
            { label: "", cls: "actions-col", render: (r) => isDraft && session.can("manifests", "validate_exclusion") && r.status === "EN_ATTENTE" ? `<button class="btn btn-sm" data-exc="${r.id}">Décider</button>` : "" },
          ],
          rows: m.exclusions || [], emptyTitle: "Aucune exclusion",
        })}
      </article>
      <article class="card"><div class="card-head"><h2>Réceptions enregistrées</h2><span class="hint">${(m.receptions || []).length}</span></div>
        ${table({
          columns: [
            { label: "Référence", render: (r) => `<a class="mono" href="#/receptions/${r.id}">${esc(r.reference)}</a>` },
            { label: "Type", render: (r) => badge(r.type) },
            { label: "Lignes", render: (r) => String(r.lines_count ?? "—") },
            { label: "Reçue le", render: (r) => fmtDateTime(r.received_at) },
            { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-rec="${r.id}">Constats</button>` },
          ],
          rows: m.receptions || [], emptyTitle: "Aucune réception",
        })}
      </article>
    </div>`);

  $$("[data-del-line]", cont).forEach((b) => b.addEventListener("click", async () => {
    try { await api.del(`/manifests/${id}/lines/${b.dataset.delLine}`); toast("Ligne retirée.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  }));
  $$("[data-rec]", cont).forEach((b) => b.addEventListener("click", () => { location.hash = `#/receptions/${b.dataset.rec}`; }));
  $("#addLine")?.addEventListener("click", () => {
    let options = [];
    if (m.kit_id) {
      const lineIds = new Set((m.lines || []).map((l) => l.equipment_id));
      options = (m.kit?.composition.active || []).filter((c) => !lineIds.has(c.equipment_id)).map((c) => ({ value: c.equipment_id, label: `${c.equipment_reference} — ${c.equipment_name}` }));
    } else {
      options = available.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` }));
    }
    modalForm({
      title: m.kit_id ? "Ajouter un composant du kit" : "Ajouter une ligne",
      intro: m.kit_id ? "Seuls les composants actifs absents du manifeste sont proposés." : "Seuls les équipements disponibles sont proposés.",
      body: `<div class="form-grid">${field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options })}</div>`,
      submitLabel: "Ajouter",
      onSubmit: async (data) => { await api.post(`/manifests/${id}/lines`, { equipment_id: Number(data.equipment_id) }); clearRefCache(); location.reload(); },
    });
  });
  $("#addExclusion")?.addEventListener("click", () => modalForm({
    title: "Ajouter une exclusion",
    body: `<div class="form-grid">
      ${field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: available.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}
      ${field({ name: "reason", label: "Motif", required: true, full: true, type: "textarea" })}
    </div>`,
    submitLabel: "Demander l'exclusion",
    onSubmit: async (data) => { await api.post(`/manifests/${id}/exclusions`, { equipment_id: Number(data.equipment_id), reason: data.reason }); location.reload(); },
  }));
  $$("[data-exc]", cont).forEach((b) => b.addEventListener("click", () => modalForm({
    title: "Décision d'exclusion",
    body: `<div class="form-grid">${field({ name: "decision", label: "Décision", type: "select", options: [{ value: "VALIDEE", label: "Valider" }, { value: "REJETEE", label: "Rejeter" }] })}</div>`,
    submitLabel: "Enregistrer la décision",
    onSubmit: async (data) => { await api.post(`/manifests/${id}/exclusions/${b.dataset.exc}/validate`, { decision: data.decision }); location.reload(); },
  })));
  $("#sealBtn")?.addEventListener("click", () => modalForm({
    title: "Sceller le manifeste",
    intro: "Le scellement est définitif : vérifiez les lignes et les exclusions avant de confirmer.",
    body: `<div class="form-grid">${field({ name: "seal_number", label: "Numéro de scellé", required: true, placeholder: "SC-2026-001", hint: "Un numéro de scellé ne peut servir qu'une fois." })}</div>`,
    submitLabel: "Sceller",
    onSubmit: async (data) => { await api.post(`/manifests/${id}/seal`, { seal_number: data.seal_number }); location.reload(); },
  }));
  $("#departBtn")?.addEventListener("click", () => modalForm({
    title: "Déclarer le départ physique",
    body: `<div class="form-grid">
      ${field({ name: "seal_number", label: "Confirmer le numéro de scellé", required: true, value: m.seal_number || "" })}
    </div>`,
    submitLabel: "Confirmer le départ",
    onSubmit: async (data) => { await api.post(`/manifests/${id}/departure`, { seal_number: data.seal_number }); location.reload(); },
  }));
  $("#receptionBtn")?.addEventListener("click", () => {
    const rowsHtml = pendingEquipments.map((l) => `<tr>
      <td><span class="mono">${esc(l.equipment_reference)}</span><div class="muted">${esc(l.equipment_name)}</div></td>
      <td><select class="select" name="constat_${l.equipment_id}">
        <option value="RECU">Reçu</option><option value="ABSENT">Absent</option><option value="REFUSE">Refusé</option><option value="A_CONFIRMER">À confirmer</option>
      </select></td></tr>`).join("");
    modalForm({
      title: "Enregistrer une réception",
      intro: "Chaque ligne reçoit un constat. Un constat À_CONFIRMER laisse le manifeste en transit.",
      body: `<div class="form-grid">
        ${field({ name: "type", label: "Type de réception", type: "select", options: [{ value: "RECU", label: "Reçu complet" }, { value: "RECU_AVEC_RESERVE", label: "Reçu avec réserve" }, { value: "REFUSE", label: "Refusé" }, { value: "A_CONFIRMER", label: "À confirmer" }] })}
        ${field({ name: "location_id", label: "Emplacement de réception", type: "select", value: m.destination_location_id ?? "", options: locations.map((l) => ({ value: l.id, label: l.name })) })}
        ${field({ name: "comment", label: "Commentaire", type: "textarea", full: true })}
      </div>
      <div class="table-scroll mt-16"><table class="table"><thead><tr><th>Équipement</th><th>Constat</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
      submitLabel: "Enregistrer la réception",
      onSubmit: async (data, form) => {
        const lines = pendingEquipments.map((l) => ({ equipment_id: l.equipment_id, constat: form.querySelector(`[name="constat_${l.equipment_id}"]`).value }));
        await api.post(`/manifests/${id}/reception`, { type: data.type, location_id: data.location_id ? Number(data.location_id) : undefined, comment: data.comment || "", lines });
        clearRefCache();
        location.reload();
      },
    });
  });
}

/* ---------------- Réceptions (liste) ---------------- */

export async function receptionsView() {
  const data = await api.get("/receptions", { limit: 100 });
  page({ title: "Réceptions", sub: "Constats enregistrés à l'arrivée des manifestes." });
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Réceptions</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Manifeste", render: (r) => `<a href="#/manifests/${r.manifest_id}">#${r.manifest_id}</a>` },
        { label: "Type", render: (r) => badge(r.type) },
        { label: "Reçue le", render: (r) => fmtDateTime(r.received_at) },
        { label: "Commentaire", render: (r) => esc(r.comment || "—") },
      ],
      rows: data.items, emptyTitle: "Aucune réception", emptyText: "Les réceptions se créent depuis un manifeste en transit.",
    })}
  </article>`);
  bindRowClicks(cont, data.items, (r) => { location.hash = `#/receptions/${r.id}`; });
}

export async function receptionDetail(params) {
  const id = Number(params.id);
  const [data, locations] = await Promise.all([api.get(`/receptions/${id}`), getLocations()]);
  const r = data.reception;
  let openByEquipment = new Set();
  let canSeeDisputes = session.canRead("disputes");
  if (canSeeDisputes) {
    try {
      const list = await api.get("/disputes", { limit: 200 });
      openByEquipment = new Set(list.items.filter((d) => d.status !== "CLOTURE").map((d) => d.equipment_id));
    } catch { canSeeDisputes = false; }
  }
  const canRecord = session.canWrite("receptions");
  const canDispute = session.can("disputes", "open");

  page({
    title: `Réception ${r.reference}`,
    sub: `${r.manifest_number} · ${label(r.type)} · ${fmtDateTime(r.received_at)}`,
    actions: `<a class="btn" href="#/receptions">← Réceptions</a><a class="btn" href="#/manifests/${r.manifest_id}">Manifeste</a>`,
  });

  const cont = view(`
    <article class="card"><div class="card-body">${infoRow([
      ["Référence", `<span class="mono">${esc(r.reference)}</span>`],
      ["Manifeste", `<a href="#/manifests/${r.manifest_id}">${esc(r.manifest_number)}</a>`],
      ["Type", badge(r.type)],
      ["Reçue le", fmtDateTime(r.received_at)],
      ["Emplacement", esc(r.location_name || "—")],
      ["Agent", esc(r.agent_name || `utilisateur #${r.agent_id}`)],
      ["Événement d'origine", r.parent_reference ? `<span class="mono">${esc(r.parent_reference)}</span>` : "Aucun (événement initial)"],
      ["Commentaire", esc(r.comment || "—")],
    ])}
    ${r.parent_reference ? `<div class="mt-16">${notice("Cette réception est une confirmation : elle référence l'événement d'origine, qui reste inchangé.", "")}</div>` : ""}
    </div></article>

    <article class="card mt-16"><div class="card-head"><h2>Constats de réception</h2><span class="hint">${r.lines.length}</span></div>
      ${table({
        columns: [
          { label: "Équipement", render: (l) => `<span class="mono">${esc(l.equipment_reference)}</span><div class="muted">${esc(l.equipment_name)}</div>` },
          { label: "Constat", render: (l) => badge(l.constat) },
          { label: "Observation", render: (l) => esc(l.comment || "—") },
          { label: "Confirmation", render: (l) => l.confirmation_line_id ? `<span class="badge badge-ok">Confirmé</span><div class="muted small">${esc(l.confirmation_reference || "")}</div>` : l.constat === "A_CONFIRMER" ? `<span class="badge badge-warn">En attente</span>` : `<span class="muted">—</span>` },
          { label: "", cls: "actions-col", render: (l) => {
            const buttons = [];
            if (l.constat === "A_CONFIRMER" && !l.confirmation_line_id && canRecord) buttons.push(`<button class="btn btn-sm btn-primary" data-confirm="${l.id}">Confirmer</button>`);
            if ((l.constat === "ABSENT" || l.constat === "REFUSE")) {
              if (openByEquipment.has(l.equipment_id)) buttons.push(`<span class="badge badge-warn">Litige ouvert</span>`);
              else if (canDispute) buttons.push(`<button class="btn btn-sm" data-dispute="${l.id}">Ouvrir un litige</button>`);
            }
            return buttons.join(" ");
          } },
        ],
        rows: r.lines, emptyTitle: "Aucun constat",
      })}
    </article>

    ${r.confirmations.length ? `<article class="card mt-16"><div class="card-head"><h2>Confirmations ultérieures</h2><span class="hint">${r.confirmations.length}</span></div>
      ${table({
        columns: [
          { label: "Référence", render: (c) => `<a class="mono" href="#/receptions/${c.id}">${esc(c.reference)}</a>` },
          { label: "Équipement", render: (c) => `#${c.equipment_id}` },
          { label: "Constat", render: (c) => badge(c.constat) },
          { label: "Agent", render: (c) => esc(c.agent_name || "—") },
          { label: "Date", render: (c) => fmtDateTime(c.received_at) },
          { label: "Observation", render: (c) => esc(c.comment || "—") },
        ],
        rows: r.confirmations, emptyTitle: "Aucune confirmation",
      })}
    </article>` : ""}`);

  $$("[data-confirm]", cont).forEach((b) => b.addEventListener("click", () => openConfirmationForLine(r.lines.find((l) => l.id === Number(b.dataset.confirm)), locations)));
  $$("[data-dispute]", cont).forEach((b) => b.addEventListener("click", () => openDisputeForOrigin(r.lines.find((l) => l.id === Number(b.dataset.dispute)), "RECEPTION")));
}

/* ---------------- Retours ---------------- */

export async function returnsView() {
  const [data, assignments] = await Promise.all([api.get("/returns", { limit: 100 }), api.get("/assignments", { limit: 100 })]);
  const open = assignments.items.filter((a) => a.status !== "CLOTUREE");
  page({
    title: "Retours & régularisations",
    sub: "Un retour se fait composant par composant. Les constats non présents exigent une résolution.",
    actions: session.can("returns", "open") ? `<button class="btn btn-primary" id="newReturn">+ Nouveau retour</button>` : "",
  });

  const rows = data.items;
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Retours</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Affectation", render: (r) => `<a href="#/returns/${r.id}">#${r.assignment_id}</a>` },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Rendu le", render: (r) => fmtDateTime(r.returned_at) },
        { label: "Clôturé le", render: (r) => r.closed_at ? fmtDateTime(r.closed_at) : "—" },
        { label: "", cls: "actions-col", render: (r) => `<button class="btn btn-sm" data-open="${r.id}">Ouvrir</button>` },
      ],
      rows, emptyTitle: "Aucun retour",
    })}
  </article>`);

  $$("[data-open]", cont).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); location.hash = `#/returns/${b.dataset.open}`; }));
  bindRowClicks(cont, rows, (r) => { location.hash = `#/returns/${r.id}`; });

  $("#newReturn")?.addEventListener("click", () => modalForm({
    title: "Ouvrir un retour",
    intro: "Choisissez une affectation non clôturée. L'affectation passera en RETOUR_EN_COURS.",
    body: `<div class="form-grid">${field({ name: "assignment_id", label: "Affectation", required: true, type: "select", options: open.map((a) => ({ value: a.id, label: `${a.reference} — ${a.equipment_reference || a.kit_reference || "objet"} (${[a.first_name, a.last_name].filter(Boolean).join(" ") || a.team_name || "—"})` })) })}</div>`,
    submitLabel: "Ouvrir le retour",
    onSubmit: async (data) => { const r = await api.post("/returns", { assignment_id: Number(data.assignment_id) }); location.hash = `#/returns/${r.return.id}`; },
  }));
}

export async function returnDetail(params) {
  const id = Number(params.id);
  const [data, progress, assignments, equipments] = await Promise.all([
    api.get(`/returns/${id}`), api.get(`/returns/${id}/progress`), api.get("/assignments", { limit: 100 }), getEquipments(),
  ]);
  const r = data.return;
  const assignment = assignments.items.find((a) => a.id === r.assignment_id);
  const closed = r.status === "CLOTURE";
  const canWrite = session.canWrite("returns");
  const componentIds = [];
  if (assignment?.equipment_id) componentIds.push(assignment.equipment_id);
  const candidates = equipments.filter((e) => componentIds.includes(e.id));

  page({
    title: `Retour ${r.reference}`,
    sub: `Affectation #${r.assignment_id} · ${label(r.status)}`,
    actions: `<a class="btn" href="#/returns">← Retours</a>
      ${canWrite && !closed ? `<button class="btn" id="addLine">+ Constat</button>` : ""}
      ${session.can("returns", "close") && !closed ? `<button class="btn btn-primary" id="closeReturn">Clôturer le retour</button>` : ""}`,
  });

  const cont = view(`
    <div class="two-col">
      <article class="card"><div class="card-body">${infoRow([
        ["Référence", `<span class="mono">${esc(r.reference)}</span>`],
        ["Statut", badge(r.status)],
        ["Affectation", `#${r.assignment_id}`],
        ["Objet", esc(assignment ? (assignment.equipment_reference || assignment.kit_reference) : "—")],
        ["Rendu le", fmtDateTime(r.returned_at)],
        ["Clôturé le", r.closed_at ? fmtDateTime(r.closed_at) : "—"],
      ])}${r.note ? `<p class="mt-16"><strong>Note :</strong> ${esc(r.note)}</p>` : ""}</div></article>
      <article class="card"><div class="card-head"><h2>Progression</h2></div><div class="card-body">
        <ul class="stat-rows">
          <li><span class="k">Lignes</span><span class="v">${progress.total}</span></li>
          <li><span class="k">Présents</span><span class="v">${progress.present}</span></li>
          <li><span class="k">Non présents</span><span class="v">${progress.nonPresent}</span></li>
          <li><span class="k">Résolus</span><span class="v">${progress.resolved}</span></li>
          <li><span class="k">Non résolus</span><span class="v">${progress.unresolved}</span></li>
        </ul>
        ${progress.unresolved > 0 ? `<div class="mt-8">${notice("Clôture de l'affectation bloquée tant qu'un constat exact n'a pas de résolution terminale.", "warn")}</div>` : ""}
      </div></article>
    </div>

    <article class="card mt-16"><div class="card-head"><h2>Constats par composant</h2><span class="hint">${r.lines.length}</span></div>
      ${table({
        columns: [
          { label: "Équipement", render: (l) => `<span class="mono">#${l.equipment_id}</span> ${esc(byId(equipments, l.equipment_id)?.name || "")}` },
          { label: "Constat", render: (l) => badge(l.constat) },
          { label: "Commentaire", render: (l) => esc(l.comment || "—") },
          { label: "", cls: "actions-col", render: (l) => !closed && l.constat !== "PRESENT" && session.can("resolutions", "resolve") ? `<button class="btn btn-sm" data-resolve="${l.id}" data-eq="${l.equipment_id}">Résoudre</button>` : "" },
        ],
        rows: r.lines, emptyTitle: "Aucun constat", emptyText: "Ajoutez un constat par composant.",
      })}
    </article>
    <p class="hint mt-16">Un constat ABSENT ne vaut pas perte définitive. La résolution enregistre la décision et sa justification.</p>`);

  $("#addLine")?.addEventListener("click", () => {
    const opts = candidates.length ? candidates : equipments.slice(0, 200);
    modalForm({
      title: "Ajouter un constat de retour",
      body: `<div class="form-grid">
        ${field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: opts.map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}
        ${field({ name: "constat", label: "Constat", required: true, type: "select", options: [{ value: "PRESENT", label: "Présent" }, { value: "ABSENT", label: "Absent" }, { value: "REFUSE", label: "Refusé" }] })}
        ${field({ name: "comment", label: "Commentaire", type: "textarea", full: true })}
      </div>`,
      submitLabel: "Enregistrer le constat",
      onSubmit: async (data) => { await api.post(`/returns/${id}/lines`, { equipment_id: Number(data.equipment_id), constat: data.constat, comment: data.comment || "" }); clearRefCache(); location.reload(); },
    });
  });
  $("#closeReturn")?.addEventListener("click", async () => {
    const ok = await confirmAction({ title: "Clôturer le retour", message: "Le retour devient CLOTURE. Les résolutions encore ouvertes restent visibles.", confirmLabel: "Clôturer" });
    if (!ok) return;
    try { await api.post(`/returns/${id}/close`, {}); toast("Retour clôturé.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error", 6000); }
  });
  $$("[data-resolve]", cont).forEach((b) => b.addEventListener("click", () => resolutionForm({
    equipmentId: Number(b.dataset.eq), returnLineId: Number(b.dataset.resolve),
  })));
}

/* ---------------- Résolutions ---------------- */

export async function resolutionsView() {
  const [data, equipments] = await Promise.all([api.get("/resolutions", { limit: 100 }), getEquipments()]);
  page({
    title: "Résolutions",
    sub: "La réforme n'est possible qu'après détachement du kit. La régularisation exige une justification.",
    actions: session.can("resolutions", "resolve") ? `<button class="btn btn-primary" id="newRes">+ Résolution</button>` : "",
  });

  const rows = data.items;
  const cont = view(`<article class="card">
    <div class="card-head"><h2>Résolutions</h2><span class="hint">${data.total}</span></div>
    ${table({
      columns: [
        { label: "Référence", render: (r) => `<span class="mono">${esc(r.reference)}</span>` },
        { label: "Équipement", render: (r) => esc(byId(equipments, r.equipment_id)?.reference || `#${r.equipment_id}`) },
        { label: "Type", render: (r) => `<span class="badge badge-info">${esc(label(r.resolution_type))}</span>` },
        { label: "Statut", render: (r) => badge(r.status) },
        { label: "Décidé le", render: (r) => fmtDateTime(r.decided_at) },
        { label: "", cls: "actions-col", render: (r) => r.status === "EN_COURS" && session.can("resolutions", "resolve") ? `<button class="btn btn-sm btn-ok" data-res="${r.id}">Résoudre</button>` : "" },
      ],
      rows, emptyTitle: "Aucune résolution",
      emptyText: "Les résolutions se créent depuis un constat de retour non présent.",
    })}
  </article>`);

  $("#newRes")?.addEventListener("click", () => {
    const nonPresentEq = [...new Set(rows.map((r) => r.equipment_id))];
    resolutionForm({ equipmentId: null, returnLineId: null, equipmentList: equipments.filter((e) => nonPresentEq.includes(e.id) || true) });
  });
  $$("[data-res]", cont).forEach((b) => b.addEventListener("click", async () => {
    try { await api.post(`/resolutions/${b.dataset.res}/resolve`, {}); toast("Résolution clôturée.", "ok"); location.reload(); }
    catch (err) { toast(err.message, "error"); }
  }));
}

function resolutionForm({ equipmentId, returnLineId, equipmentList }) {
  const types = session.can("resolutions", "reform_decision")
    ? ["REGULARISATION", "REFORME"] : ["REGULARISATION"];
  modalForm({
    title: "Créer une résolution",
    intro: "Une justification de 10 caractères minimum est exigée pour une régularisation ou une réforme.",
    body: `<div class="form-grid">
      ${equipmentId
        ? `<input type="hidden" name="equipment_id" value="${equipmentId}" />`
        : field({ name: "equipment_id", label: "Équipement", required: true, type: "select", options: (equipmentList || []).map((e) => ({ value: e.id, label: `${e.reference} — ${e.name}` })) })}
      <input type="hidden" name="retour_composant_origine_id" value="${returnLineId || ""}" />
      ${field({ name: "resolution_type", label: "Type", required: true, type: "select", options: types.map((t) => ({ value: t, label: label(t) })) })}
      ${field({ name: "justification", label: "Justification", required: true, full: true, type: "textarea", hint: "Décision, pièces et motif." })}
    </div>`,
    submitLabel: "Créer la résolution",
    onSubmit: async (data) => {
      const payload = { equipment_id: Number(data.equipment_id), resolution_type: data.resolution_type, justification: data.justification };
      if (returnLineId) payload.retour_composant_origine_id = Number(returnLineId);
      await api.post("/resolutions", payload);
      location.reload();
    },
  });
}
