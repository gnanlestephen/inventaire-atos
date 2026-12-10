/**
 * B3.1 - Rôles et permissions (serveur).
 * Matrice issue de docs/architecture/MATRICE_ROLES_CIBLE.md (§3/§4).
 */
import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";

export const ROLE_CODES = ["ADMINISTRATEUR", "GESTIONNAIRE", "MAGASINIER", "TECHNICIEN", "LECTEUR"];

// module -> { read: Set<role>, write: Set<role> }
const MODULES = [
  "equipments", "kits", "kit_models", "categories", "locations",
  "assignments", "movements", "manifests", "departures", "receptions",
  "returns", "resolutions", "disputes", "maintenance", "consumables",
  "inventories", "reports", "audit", "users", "roles", "settings", "teams", "members",
];

// Defaults per role (lecture/écriture) selon la matrice cible.
// ADMINISTRATEUR: W partout ; GESTIONNAIRE: W sauf users/roles/settings/audit(mais R audit) ; etc.
const ROLE_MATRIX = {
  ADMINISTRATEUR: { read: "*", write: "*" },
  GESTIONNAIRE: {
    read: ["equipments","kits","kit_models","categories","locations","assignments","movements","manifests","departures","receptions","returns","resolutions","disputes","maintenance","consumables","inventories","reports","audit","teams","members"],
    write: ["equipments","kits","kit_models","categories","locations","assignments","movements","manifests","departures","receptions","returns","resolutions","disputes","maintenance","consumables","inventories","teams","members"],
  },
  MAGASINIER: {
    read: ["equipments","kits","kit_models","categories","locations","assignments","movements","manifests","departures","receptions","returns","consumables","inventories","reports","teams","members"],
    write: ["movements","manifests","departures","receptions","returns","consumables","inventories","teams","members"],
  },
  TECHNICIEN: {
    read: ["equipments","kits","kit_models","categories","locations","assignments","movements","manifests","receptions","returns","resolutions","disputes","maintenance","consumables","inventories","reports"],
    write: ["receptions","resolutions","maintenance"],
  },
  LECTEUR: {
    read: ["equipments","kits","kit_models","categories","locations","assignments","movements","manifests","departures","receptions","returns","resolutions","disputes","maintenance","consumables","inventories","reports","audit"],
    write: [],
  },
};

// Permissions d'actions sensibles (module:action)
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
  "settings:reset": ["ADMINISTRATEUR"],
  "users:write": ["ADMINISTRATEUR"],
};

export function seedRolesAndPermissions() {
  return transaction(() => {
    const db = getDb();
    const now = new Date().toISOString();
    // insert roles if missing
    const roleRank = { ADMINISTRATEUR: 100, GESTIONNAIRE: 80, MAGASINIER: 60, TECHNICIEN: 40, LECTEUR: 10 };
    for (const code of ROLE_CODES) {
      const existing = db.prepare("select id from roles where code = ?").get(code);
      if (!existing) {
        db.prepare("insert into roles (code, label, rank) values (?, ?, ?)").run(code, code, roleRank[code]);
      }
    }
    // permissions
    for (const code of ROLE_CODES) {
      const roleId = db.prepare("select id from roles where code = ?").get(code).id;
      const matrix = ROLE_MATRIX[code];
      for (const mod of MODULES) {
        const canRead = matrix.read === "*" || matrix.read.includes(mod) ? 1 : 0;
        const canWrite = matrix.write === "*" || matrix.write.includes(mod) ? 1 : 0;
        db.prepare(`insert into role_permissions (role_id, module, can_read, can_write)
                    values (?, ?, ?, ?)
                    on conflict(role_id, module) do update set can_read=excluded.can_read, can_write=excluded.can_write`)
          .run(roleId, mod, canRead, canWrite);
      }
    }
    return true;
  });
}

export function getRoleId(code) {
  const row = getDb().prepare("select id from roles where code = ?").get(code);
  if (!row) throw Errors.notFound(`Rôle inconnu: ${code}`);
  return row.id;
}

export function getRoleCode(roleId) {
  const row = getDb().prepare("select code from roles where id = ?").get(roleId);
  return row ? row.code : null;
}

export function hasPermission(userId, module, action = "read") {
  const db = getDb();
  const user = db.prepare("select role_id, status from users where id = ?").get(userId);
  if (!user || user.status !== "ACTIF") return false;
  // sensitive action check
  const key = `${module}:${action}`;
  if (SENSITIVE[key]) {
    const code = getRoleCode(user.role_id);
    return SENSITIVE[key].includes(code);
  }
  const perm = db.prepare("select can_read, can_write from role_permissions where role_id = ? and module = ?").get(user.role_id, module);
  if (!perm) return false;
  if (action === "read") return perm.can_read === 1;
  if (action === "write") return perm.can_write === 1;
  return false;
}

export function requirePermission(userId, module, action = "read") {
  if (!hasPermission(userId, module, action)) {
    throw Errors.forbidden(`Permission refusée: ${module}:${action}.`);
  }
}

export function listRoles() {
  return getDb().prepare("select id, code, label, rank from roles order by rank desc").all();
}

export function listPermissions(roleId) {
  return getDb().prepare("select module, can_read, can_write from role_permissions where role_id = ? order by module").all(roleId);
}
