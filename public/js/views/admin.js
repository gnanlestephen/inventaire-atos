/* B4.5 — Utilisateurs, rôles et journal d'audit (lecture). */
import { api } from "../api.js";
import { session } from "../session.js";
import {
  page, view, table, badge, label, esc, fmtDateTime, field, toast, $, $$, emptyState,
} from "../ui.js";
import { modalForm, clearRefCache } from "./shared.js";

const ROLES = ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER", "TECHNICIEN", "LECTEUR"];

export async function usersView() {
  const [data, roles] = await Promise.all([api.get("/users"), api.get("/roles")]);
  page({
    title: "Utilisateurs",
    sub: "La création et la modification de comptes sont réservées à l'administrateur.",
    actions: session.can("users", "write") ? `<button class="btn btn-primary" id="newUser">+ Utilisateur</button>` : "",
  });

  const rows = data.users || [];
  const cont = view(`
    <div class="kpis" style="grid-template-columns:repeat(5,minmax(0,1fr))">
      ${ROLES.map((r) => `<article class="kpi"><span class="kpi-label">${esc(label(r))}</span><strong class="kpi-value">${rows.filter((u) => u.role_code === r).length}</strong><span class="kpi-note">compte(s)</span></article>`).join("")}
    </div>
    <article class="card"><div class="card-head"><h2>Comptes</h2><span class="hint">${rows.length}</span></div>
      ${table({
        columns: [
          { label: "Identifiant", render: (u) => `<span class="mono">${esc(u.username)}</span>` },
          { label: "Nom affiché", render: (u) => esc(u.display_name || "—") },
          { label: "Rôle", render: (u) => `<span class="badge badge-info">${esc(label(u.role_code))}</span>` },
          { label: "Statut", render: (u) => badge(u.status) },
          { label: "Créé le", render: (u) => fmtDateTime(u.created_at) },
          { label: "", cls: "actions-col", render: (u) => session.can("users", "write") ? `<button class="btn btn-sm" data-edit="${u.id}">Modifier</button>` : "" },
        ],
        rows, emptyTitle: "Aucun compte",
      })}
    </article>
    <article class="card"><div class="card-head"><h2>Permissions par rôle</h2><span class="hint">Matrice serveur — lecture seule</span></div>
      <div class="card-body"><div class="three-col">${(roles.roles || []).map((r) => `<div class="fieldset"><legend>${esc(label(r.code))}</legend>
        ${r.permissions.filter((p) => p.can_read || p.can_write).map((p) => `<div class="row" style="justify-content:space-between;font-size:12px;padding:2px 0"><span>${esc(p.module)}</span><span>${p.can_read ? "L" : "—"}${p.can_write ? " · É" : ""}</span></div>`).join("")}
      </div>`).join("")}</div></div>
    </article>`);

  $("#newUser")?.addEventListener("click", () => userForm(null));
  $$("[data-edit]", cont).forEach((b) => b.addEventListener("click", () => userForm(rows.find((u) => u.id === Number(b.dataset.edit)))));
}

function userForm(user) {
  const edit = Boolean(user);
  modalForm({
    title: edit ? `Modifier ${user.username}` : "Nouvel utilisateur",
    body: `<div class="form-grid">
      ${edit ? "" : field({ name: "username", label: "Identifiant", required: true, hint: "3 à 40 caractères : lettres, chiffres, point, tiret, souligné." })}
      ${edit ? "" : field({ name: "display_name", label: "Nom affiché", required: true })}
      ${edit ? "" : field({ name: "password", label: "Mot de passe", required: true, type: "password", hint: "8 caractères minimum." })}
      ${field({ name: "role_code", label: "Rôle", required: true, type: "select", value: user?.role_code ?? "LECTEUR", options: ROLES.map((r) => ({ value: r, label: label(r) })) })}
      ${edit ? field({ name: "status", label: "Statut", type: "select", value: user.status, options: [{ value: "ACTIF", label: "Actif" }, { value: "INACTIF", label: "Inactif" }] }) : ""}
    </div>`,
    submitLabel: edit ? "Enregistrer" : "Créer le compte",
    onSubmit: async (data) => {
      if (edit) {
        await api.patch(`/users/${user.id}`, { role_code: data.role_code, status: data.status });
      } else {
        await api.post("/users", data);
      }
      clearRefCache();
      location.reload();
    },
  });
}

export async function auditView(params) {
  const limit = 50;
  const offset = Number(params.offset || 0);
  let data;
  try {
    data = await api.get("/audit", { limit, offset });
  } catch (err) {
    if (err.status === 403) {
      page({ title: "Audit", sub: "Accès refusé." });
      view(emptyState("Accès refusé", "Votre rôle ne peut pas consulter le journal d'audit."));
      return;
    }
    throw err;
  }
  page({
    title: "Historique / audit",
    sub: "Journal append-only : chaque action métier laisse une trace.",
    actions: `<button class="btn" id="prev" ${offset <= 0 ? "disabled" : ""}>← Précédent</button><button class="btn" id="next">Suivant →</button>`,
  });

  const rows = data.items || [];
  view(`<article class="card">
    <div class="card-head"><h2>Entrées</h2><span class="hint">offset ${offset}</span></div>
    ${table({
      columns: [
        { label: "Date", render: (a) => fmtDateTime(a.occurred_at) },
        { label: "Module", render: (a) => `<span class="badge badge-info">${esc(a.module)}</span>` },
        { label: "Action", render: (a) => esc(a.action) },
        { label: "Objet", render: (a) => `${esc(a.entity_type)}${a.entity_ref ? ` · ${esc(a.entity_ref)}` : ""}` },
        { label: "Auteur", render: (a) => a.actor_id ? `utilisateur #${a.actor_id}` : "système" },
      ],
      rows, emptyTitle: "Aucune entrée",
    })}
  </article>`);
  $("#prev").addEventListener("click", () => { location.hash = `#/audit${offset - limit > 0 ? `?offset=${offset - limit}` : ""}`; });
  $("#next").addEventListener("click", () => { location.hash = `#/audit?offset=${offset + limit}`; });
}
