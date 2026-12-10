/* Connexion et création du premier compte — API v1. */
import { api } from "./js/api.js";
import { login, setup } from "./js/session.js";

const $ = (sel) => document.querySelector(sel);
const form = $("#loginForm");
const errorBox = $("#formError");
const submitBtn = $("#submitBtn");
const title = $("#formTitle");
const lead = $("#formLead");
const eyebrow = $("#formEyebrow");
const note = $("#formNote");
const nameField = $("#nameField");
const confirmField = $("#confirmField");

let needsSetup = false;

const MODES = {
  setup: {
    eyebrow: "Première utilisation",
    title: "Créer le compte administrateur",
    lead: "Aucun compte n'existe sur cette base. Ce premier compte administrera l'inventaire.",
    note: "Mot de passe : 8 caractères minimum. Il est haché et n'est jamais stocké en clair.",
    button: "Créer le compte",
    autocomplete: "new-password",
  },
  login: {
    eyebrow: "Espace sécurisé",
    title: "Connexion",
    lead: "Identifiez-vous pour ouvrir l'inventaire.",
    note: "La session expire au bout de 7 jours. La déconnexion ferme l'accès immédiatement.",
    button: "Se connecter",
    autocomplete: "current-password",
  },
};

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}
const clearError = () => { errorBox.hidden = true; };

function applyMode(isSetup) {
  needsSetup = isSetup;
  const mode = MODES[isSetup ? "setup" : "login"];
  nameField.hidden = !isSetup;
  confirmField.hidden = !isSetup;
  eyebrow.textContent = mode.eyebrow;
  title.textContent = mode.title;
  lead.textContent = mode.lead;
  note.textContent = mode.note;
  submitBtn.textContent = mode.button;
  form.elements.password.setAttribute("autocomplete", mode.autocomplete);
}

async function readState() {
  try {
    const data = await api.get("/auth/state");
    if (data.user) { window.location.replace("/"); return; }
    applyMode(Boolean(data.needsSetup));
  } catch {
    applyMode(false);
    showError("Le serveur ne répond pas. Vérifiez qu'il est démarré.");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();
  const data = new FormData(form);
  const username = String(data.get("username") ?? "").trim();
  const password = String(data.get("password") ?? "");
  const confirm = String(data.get("confirm") ?? "");
  const displayName = String(data.get("displayName") ?? "").trim();

  if (username.length < 3) return showError("L'identifiant doit contenir au moins 3 caractères.");
  if (password.length < 8) return showError("Le mot de passe doit contenir au moins 8 caractères.");
  if (needsSetup && password !== confirm) return showError("Les deux mots de passe ne correspondent pas.");

  submitBtn.disabled = true;
  submitBtn.textContent = "Vérification…";
  try {
    if (needsSetup) await setup(username, password, displayName || username);
    else await login(username, password);
    window.location.replace("/");
  } catch (err) {
    showError(err?.message || "Connexion impossible.");
    submitBtn.disabled = false;
    submitBtn.textContent = needsSetup ? MODES.setup.button : MODES.login.button;
  }
});

document.body.dataset.loginReady = "1";
readState();
