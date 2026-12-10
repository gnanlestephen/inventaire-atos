/* Données de référence partagées et petits utilitaires de vues. */
import { api } from "../api.js";
import { $, esc, openModal, readForm, submitForm, closeModal, toast, field, label } from "../ui.js";

const cache = new Map();
export function clearRefCache() { cache.clear(); }

async function load(key, path, query = {}) {
  if (cache.has(key)) return cache.get(key);
  const data = await api.get(path, { limit: 200, ...query });
  const items = data.items ?? [];
  cache.set(key, items);
  return items;
}

export const getCategories = () => load("categories", "/categories");
export const getLocations = () => load("locations", "/locations");
export const getTeams = () => load("teams", "/teams");
export const getMembers = () => load("members", "/members");
export const getKitModels = () => load("kit-models", "/kit-models");
export const getEquipments = () => load("equipments", "/equipments");
export const getKits = () => load("kits", "/kits");
export const getUsers = () => load("users", "/users");

export function byId(items, id) {
  return items.find((x) => String(x.id) === String(id)) || null;
}

export function optionsHtml(items, { value = "id", text, placeholder = "—", selected = "", filter } = {}) {
  const list = filter ? items.filter(filter) : items;
  const render = text || ((x) => x.name || x.reference || `#${x.id}`);
  return [
    ...(placeholder !== null ? [{ value: "", label: placeholder }] : []),
    ...list.map((x) => ({ value: x[value], label: render(x) })),
  ].map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(selected) ? "selected" : ""}>${esc(o.label)}</option>`).join("");
}

export function asOptions(items, opts) {
  const html = optionsHtml(items, opts);
  // renvoie directement le bloc <option> pour insertion manuelle
  return html;
}

/** Modale de formulaire : garde la saisie et affiche l'erreur serveur. */
export function modalForm({ title, intro = "", body, submitLabel = "Enregistrer", submitKind = "btn-primary", onSubmit, wide = false }) {
  openModal(`
    <form id="modalForm">
      <div class="modal-head">
        <div><h2>${esc(title)}</h2>${intro ? `<p class="hint mt-0">${intro}</p>` : ""}</div>
        <button class="icon-btn" type="button" data-close-modal aria-label="Fermer">✕</button>
      </div>
      <div class="modal-body">
        ${body}
        <div class="form-actions">
          <button class="btn" type="button" data-close-modal>Annuler</button>
          <button class="btn ${submitKind}" type="submit">${esc(submitLabel)}</button>
        </div>
      </div>
    </form>`);
  const form = $("#modalForm");
  form.querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", closeModal));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    const data = readForm(form);
    const result = await submitForm(form, button, () => onSubmit(data, form));
    if (result.ok) {
      closeModal();
      if (result.result !== undefined && result.result !== null) toast(submitLabel === "Enregistrer" ? "Enregistré." : "Opération effectuée.", "ok");
    }
  });
  if (wide) $("#modal").classList.add("modal-wide");
}

export function formActions(buttons) {
  return `<div class="form-actions">${buttons}</div>`;
}

export function qsFilter(name, value) {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  if (value === undefined) return params.get(name) ?? "";
  if (value === null || value === "") params.delete(name); else params.set(name, value);
  return params.toString();
}

export function setHashQuery(updates) {
  const [path, query] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query || "");
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === undefined || v === "") params.delete(k); else params.set(k, String(v));
  }
  const s = params.toString();
  location.hash = `#${path}${s ? `?${s}` : ""}`;
}

export function debounce(fn, delay = 280) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

export function statRow(labelText, value) {
  return `<li><span class="k">${esc(labelText)}</span><span class="v">${value}</span></li>`;
}

export function describeObject(row) {
  if (row.equipment_id) return row.equipment_reference || `Équipement #${row.equipment_id}`;
  if (row.kit_id) return row.kit_reference || `Kit #${row.kit_id}`;
  return "—";
}

/* ---------- Actions transverses B4.5 ---------- */

/** Ouvre un litige depuis un constat de retour ou de réception. Ouverture toujours manuelle. */
export function openDisputeForOrigin(line, originType) {
  if (!line) return;
  const isReception = originType === "RECEPTION";
  modalForm({
    title: "Ouvrir un litige",
    intro: `Constat ${esc(label(line.constat))} du ${isReception ? "reçu" : "retour"} ${esc(line.reception_reference || line.return_reference || "")} — équipement ${esc(line.equipment_reference || `#${line.equipment_id}`)}.`,
    body: `<div class="form-grid">
      ${field({ name: "priority", label: "Priorité", type: "select", options: [{ value: "MOYENNE", label: "Moyenne" }, { value: "HAUTE", label: "Haute" }, { value: "BASSE", label: "Basse" }] })}
      ${field({ name: "comment", label: "Observation", type: "textarea", full: true, value: line.comment || "" })}
    </div>
    <p class="form-hint mt-8">Un seul litige ouvert par équipement. Aucune présence ni aucun statut n'est modifié à la clôture.</p>`,
    submitLabel: "Ouvrir le litige",
    onSubmit: async (data) => {
      const payload = { equipment_id: Number(line.equipment_id), constat: line.constat, priority: data.priority, comment: data.comment || "" };
      if (isReception) payload.reception_composant_origine_id = Number(line.id);
      else payload.retour_composant_origine_id = Number(line.id);
      await api.post("/disputes", payload);
      location.reload();
    },
  });
}

/** Confirme un constat A_CONFIRMER : un nouvel événement de réception est créé. */
export function openConfirmationForLine(line, locations) {
  if (!line) return;
  modalForm({
    title: "Confirmer un constat A_CONFIRMER",
    intro: `Réception ${esc(line.reception_reference || "")} — ${esc(line.equipment_reference || `#${line.equipment_id}`)}. Le constat initial reste conservé ; la confirmation est un nouvel événement.`,
    body: `<div class="form-grid">
      ${field({ name: "constat", label: "Constat constaté", required: true, type: "select", options: [{ value: "RECU", label: "Reçu" }, { value: "ABSENT", label: "Absent" }, { value: "REFUSE", label: "Refusé" }] })}
      ${field({ name: "location_id", label: "Emplacement constaté", type: "select", options: [{ value: "", label: "Emplacement d'origine" }, ...locations.map((l) => ({ value: l.id, label: l.name }))] })}
      ${field({ name: "comment", label: "Observation", type: "textarea", full: true, hint: "Décrivez le contrôle effectué." })}
    </div>`,
    submitLabel: "Enregistrer la confirmation",
    onSubmit: async (data) => {
      const payload = { constat: data.constat, comment: data.comment || "" };
      if (data.location_id) payload.location_id = Number(data.location_id);
      await api.post(`/reception-lines/${line.id}/confirm`, payload);
      location.reload();
    },
  });
}

export function describeBeneficiary(row) {
  if (row.beneficiary_member_id) return [row.first_name, row.last_name].filter(Boolean).join(" ") || `Membre #${row.beneficiary_member_id}`;
  if (row.beneficiary_team_id) return row.team_name || `Équipe #${row.beneficiary_team_id}`;
  return "—";
}
