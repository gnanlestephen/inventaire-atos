/* Session, rôle et permissions côté interface (le serveur reste l'autorité). */
import { api, ApiError } from "./api.js";

const SENSITIVE = {
  "manifests:seal": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "manifests:validate_exclusion": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "departures:declare": ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER"],
  "receptions:record": ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER", "TECHNICIEN"],
  "returns:open": ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER"],
  "returns:close": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "resolutions:resolve": ["ADMINISTRATEUR", "GESTIONNAIRE", "TECHNICIEN"],
  "resolutions:reform_decision": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "disputes:open": ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER", "TECHNICIEN"],
  "disputes:close": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "maintenance:open": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "maintenance:verify": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "maintenance:close": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "inventories:close": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "consumables:adjust": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "reports:export": ["ADMINISTRATEUR", "GESTIONNAIRE"],
  "users:write": ["ADMINISTRATEUR"],
};

const state = { user: null, role: null, permissions: [], loading: false };

export const session = {
  get user() { return state.user; },
  get role() { return state.role; },
  get ready() { return Boolean(state.user); },

  async load() {
    try {
      const data = await api.get("/auth/me");
      state.user = data.user;
      state.role = data.role;
      state.permissions = data.permissions ?? [];
      return state.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },

  canRead(module) {
    if (state.role === "ADMINISTRATEUR") return true;
    return state.permissions.some((p) => p.module === module && p.can_read === 1);
  },

  canWrite(module) {
    if (state.role === "ADMINISTRATEUR") return true;
    return state.permissions.some((p) => p.module === module && p.can_write === 1);
  },

  /** Action sensible : reflet de la matrice serveur, uniquement pour l'affichage. */
  can(module, action) {
    const key = `${module}:${action}`;
    if (SENSITIVE[key]) return SENSITIVE[key].includes(state.role);
    if (action === "read") return this.canRead(module);
    if (action === "write") return this.canWrite(module);
    return false;
  },

  clear() { state.user = null; state.role = null; state.permissions = []; },
};

export async function login(username, password) {
  const data = await api.post("/auth/login", { username, password });
  state.user = data.user;
  await session.load();
  return data.user;
}

export async function setup(username, password, displayName) {
  const data = await api.post("/auth/setup", { username, password, displayName });
  state.user = data.user;
  await session.load();
  return data.user;
}

export async function logout() {
  try { await api.post("/auth/logout"); } finally { session.clear(); }
}
