/* Composants d'interface réutilisables : rendu, messages, modales, tableaux. */

export const esc = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function fmtDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? esc(value) : dateFmt.format(d);
}
export function fmtDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? esc(value) : dateTimeFmt.format(d);
}
export function fmtNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("fr-FR").format(n) : "—";
}

export const LABELS = {
  ADMINISTRATEUR: "Administrateur", GESTIONNAIRE: "Gestionnaire", MAGASINIER: "Magasinier",
  TECHNICIEN: "Technicien", LECTEUR: "Lecteur",
  NEUF: "Neuf", BON: "Bon", USAGE: "Usagé", A_REPARER: "À réparer", HORS_SERVICE: "Hors service",
  PRESENT: "Présent", NON_LOCALISE: "Non localisé", PERDU: "Perdu", VOLE: "Volé",
  DISPONIBLE: "Disponible", AFFECTE: "Affecté", DANS_KIT: "Dans un kit", EN_TRANSIT: "En transit",
  EN_MAINTENANCE: "En maintenance", RETIRE: "Retiré",
  ACTIVE: "Active", RETOUR_EN_COURS: "Retour en cours", CLOTUREE: "Clôturée",
  ACTIF: "Actif", INACTIF: "Inactif", SUSPENDUE: "Suspendue",
  BROUILLON: "Brouillon", SCELLE: "Scellé", RECEPTIONNE: "Réceptionné", ANNULE: "Annulé",
  CLOTURE: "Clôturé", RETOUR_PARTIEL: "Retour partiel",
  OUVERT: "Ouvert", EN_COURS: "En cours",
  RECU: "Reçu", ABSENT: "Absent", REFUSE: "Refusé", A_CONFIRMER: "À confirmer",
  RECU_AVEC_RESERVE: "Reçu avec réserve", TROUVE: "Trouvé", NON_TROUVE: "Non trouvé",
  ECART_LOCALISATION: "Écart de localisation", EN_ATTENTE: "En attente", VALIDEE: "Validée", REJETEE: "Rejetée",
  RESOLU: "Résolu", RETOUR_PHYSIQUE: "Retour physique", REGULARISATION: "Régularisation", REFORME: "Réforme",
  HAUTE: "Haute", MOYENNE: "Moyenne", BASSE: "Basse",
  STOCK: "Stock", SITE: "Site", ATELIER: "Atelier", PRESTATAIRE: "Prestataire",
  EQUIPEMENT: "Équipement", KIT: "Kit", PERSONNE: "Personne", EQUIPE: "Équipe",
  ENTREE: "Entrée", SORTIE: "Sortie", AJUSTEMENT: "Ajustement",
  TRANSFERT: "Transfert", AFFECTATION: "Affectation", RETOUR_AFFECTATION: "Retour d'affectation",
  TRANSFERT_MAINTENANCE: "Transfert maintenance", RETOUR_MAINTENANCE: "Retour maintenance",
  RECEPTION: "Réception", TERMINE: "Terminé",
  OK: "OK", ALERTE: "Alerte", RUPTURE: "Rupture",
};

export const label = (value) => LABELS[value] ?? (value ? String(value) : "—");

const BAD = new Set(["HORS_SERVICE", "PERDU", "VOLE", "RETIRE", "ANNULE", "REFUSE", "ABSENT", "NON_TROUVE", "RUPTURE", "REJETEE", "CLOTUREE"]);
const WARN = new Set(["A_REPARER", "NON_LOCALISE", "EN_MAINTENANCE", "RETOUR_PARTIEL", "RETOUR_EN_COURS", "ALERTE", "EN_ATTENTE", "A_CONFIRMER", "HAUTE", "ECART_LOCALISATION", "SUSPENDUE"]);
const OK = new Set(["PRESENT", "DISPONIBLE", "BON", "NEUF", "USAGE", "OK", "TROUVE", "RECU", "RECU_AVEC_RESERVE", "RESOLU", "VALIDEE", "ACTIVE", "ACTIF", "TERMINE", "CLOTURE", "RECEPTIONNE"]);
const INFO = new Set(["AFFECTE", "DANS_KIT", "EN_TRANSIT", "EN_COURS", "OUVERT", "SCELLE", "BROUILLON", "ACTIF"]);

export function kindOf(value) {
  if (OK.has(value)) return "ok";
  if (WARN.has(value)) return "warn";
  if (BAD.has(value)) return "bad";
  if (INFO.has(value)) return "info";
  return "muted";
}

export function badge(value, text) {
  const k = kindOf(value);
  return `<span class="badge badge-${k === "muted" ? "info" : k}">${esc(text ?? label(value))}</span>`;
}

/* ---------- En-tête de page ---------- */
export function page({ title, sub = "", actions = "" }) {
  $("#pageTitle").textContent = title;
  $("#pageSub").textContent = sub;
  const el = $("#pageActions");
  el.innerHTML = actions;
  return el;
}

export function view(content) {
  const el = $("#view");
  el.innerHTML = content;
  return el;
}

export function loading(text = "Chargement des données…") {
  return view(`<div class="loading-block"><span class="spinner" aria-hidden="true"></span> ${esc(text)}</div>`);
}

export function errorPanel(err, retryHtml = "") {
  const message = err?.message || "Erreur inconnue.";
  const code = err?.status ? `Code HTTP ${err.status}` : (err?.code || "");
  return view(`
    <div class="card"><div class="card-body">
      <div class="notice bad"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
        <div><strong>Impossible de charger cette page.</strong><br>${esc(message)} ${code ? `<span class="small muted">(${esc(code)})</span>` : ""}</div>
      </div>
      ${retryHtml ? `<div class="mt-16">${retryHtml}</div>` : ""}
    </div></div>`);
}

/* ---------- Messages ---------- */
export function toast(message, kind = "info", timeout = 4200) {
  const wrap = $("#toastWrap");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .2s"; setTimeout(() => el.remove(), 220); }, timeout);
}

export function setBusy(button, busy, busyText = "Traitement…") {
  if (!button) return;
  if (busy) {
    button.dataset.original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${esc(busyText)}`;
  } else {
    button.disabled = false;
    if (button.dataset.original) button.innerHTML = button.dataset.original;
  }
}

/* ---------- Modale ---------- */
const modal = () => $("#modal");

export function openModal(html, { onClose } = {}) {
  const dialog = modal();
  $("#modalBody").innerHTML = html;
  if (dialog.open) dialog.close();
  dialog.returnValue = "";
  dialog.dataset.onClose = "";
  if (onClose) dialog._onClose = onClose; else dialog._onClose = null;
  dialog.showModal();
  const focusable = dialog.querySelector("input, select, textarea, button");
  if (focusable) setTimeout(() => focusable.focus(), 30);
  return dialog;
}

export function closeModal() {
  const dialog = modal();
  if (dialog.open) dialog.close();
}

$("#modal")?.addEventListener("close", () => {
  const dialog = $("#modal");
  const fn = dialog._onClose;
  dialog._onClose = null;
  if (fn) fn();
});

export function confirmAction({ title = "Confirmer", message, confirmLabel = "Confirmer", danger = false }) {
  return new Promise((resolve) => {
    openModal(`
      <form method="dialog" id="confirmForm">
        <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" value="cancel" aria-label="Fermer" type="submit">✕</button></div>
        <div class="modal-body">
          <p class="mt-0">${message}</p>
          <div class="form-actions">
            <button class="btn" value="cancel" type="submit">Annuler</button>
            <button class="btn ${danger ? "btn-danger" : "btn-primary"}" value="ok" type="submit">${esc(confirmLabel)}</button>
          </div>
        </div>
      </form>`, { onClose: () => resolve(false) });
    $("#confirmForm").addEventListener("submit", (event) => {
      const value = event.submitter?.value;
      const dialog = modal();
      dialog._onClose = null;
      resolve(value === "ok");
      closeModal();
    });
  });
}

/* ---------- Tableau / état vide ---------- */
export function table({ columns, rows, emptyTitle = "Aucun résultat", emptyText = "", emptyAction = "", onRow, rowClass = "" }) {
  if (!rows.length) return emptyState(emptyTitle, emptyText, emptyAction);
  const head = columns.map((c) => `<th class="${c.cls || ""}">${esc(c.label)}</th>`).join("");
  const body = rows.map((row, index) => {
    const cells = columns.map((c) => `<td class="${c.cls || ""}">${c.render ? c.render(row) : esc(row[c.key])}</td>`).join("");
    return `<tr data-idx="${index}" class="${rowClass}">${cells}</tr>`;
  }).join("");
  return `<div class="table-scroll"><table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function bindRowClicks(container, rows, handler) {
  $$("tbody tr[data-idx]", container).forEach((tr) => {
    tr.classList.add("row-link");
    tr.addEventListener("click", (event) => {
      if (event.target.closest("button, a, input, select")) return;
      handler(rows[Number(tr.dataset.idx)]);
    });
  });
}

export function emptyState(title, text = "", action = "") {
  return `<div class="empty">
    <div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v13H4zM8 7V4h8v3"/></svg></div>
    <h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}${action || ""}
  </div>`;
}

export function pager(pageNumber, limit, total) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return `<div class="pager">
    <span>${fmtNumber(total)} résultat(s) — page ${pageNumber} / ${pages}</span>
    <div class="pager-btns">
      <button class="btn btn-sm" data-page="${pageNumber - 1}" ${pageNumber <= 1 ? "disabled" : ""}>Précédent</button>
      <button class="btn btn-sm" data-page="${pageNumber + 1}" ${pageNumber >= pages ? "disabled" : ""}>Suivant</button>
    </div>
  </div>`;
}

export function bindPager(container, pageNumber, limit, total, onChange) {
  const pages = Math.max(1, Math.ceil(total / limit));
  $$("[data-page]", container).forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Number(btn.dataset.page);
      if (next < 1 || next > pages || next === pageNumber) return;
      onChange(next);
    });
  });
}

export function field({ name, label: text, type = "text", required = false, value = "", options = null, placeholder = "", hint = "", full = false, min, max, step, disabled = false, rows }) {
  const id = `f_${name}`;
  const req = required ? ' required' : "";
  const dis = disabled ? " disabled" : "";
  let control;
  if (options) {
    control = `<select class="select" id="${id}" name="${name}"${req}${dis}>${options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(value ?? "") ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
  } else if (type === "textarea") {
    control = `<textarea class="textarea" id="${id}" name="${name}" rows="${rows || 3}" placeholder="${esc(placeholder)}"${req}${dis}>${esc(value ?? "")}</textarea>`;
  } else {
    control = `<input class="input" id="${id}" name="${name}" type="${type}" value="${esc(value ?? "")}" placeholder="${esc(placeholder)}"${req}${dis}${min !== undefined ? ` min="${min}"` : ""}${max !== undefined ? ` max="${max}"` : ""}${step !== undefined ? ` step="${step}"` : ""} />`;
  }
  return `<label class="field ${full ? "field-full" : ""}"><span>${esc(text)}${required ? ' <span class="req">*</span>' : ""}</span>${control}${hint ? `<span class="form-hint">${esc(hint)}</span>` : ""}</label>`;
}

export function readForm(form) {
  const data = new FormData(form);
  const out = {};
  for (const [key, value] of data.entries()) {
    const v = typeof value === "string" ? value.trim() : value;
    if (v !== "") out[key] = v;
  }
  return out;
}

export function formError(form, message) {
  let box = form.querySelector(".form-error");
  if (!box) {
    box = document.createElement("p");
    box.className = "form-error";
    box.setAttribute("role", "alert");
    form.appendChild(box);
  }
  box.textContent = message;
  box.hidden = false;
}

/** Exécute une action de formulaire : verrouille le bouton, garde la saisie en cas d'erreur. */
export async function submitForm(form, button, action, { success = "Enregistré." } = {}) {
  const box = form.querySelector(".form-error");
  if (box) box.hidden = true;
  setBusy(button, true);
  try {
    const result = await action();
    toast(success, "ok");
    return { ok: true, result };
  } catch (err) {
    formError(form, err?.message || "L'opération a échoué.");
    return { ok: false, error: err };
  } finally {
    setBusy(button, false);
  }
}

export function infoRow(items) {
  return `<div class="detail-grid">${items.map(([k, v]) => `<div class="detail-item"><div class="k">${esc(k)}</div><div class="v">${v ?? "—"}</div></div>`).join("")}</div>`;
}

export function notice(text, kind = "") {
  return `<div class="notice ${kind}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg><div>${text}</div></div>`;
}
