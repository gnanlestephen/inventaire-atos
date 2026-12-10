/**
 * B3.6 — Rapports, statistiques et exports CSV.
 * Toutes les valeurs viennent de la base : aucune donnée fictive, aucun
 * indicateur codé en dur. Chaque rapport déclare le module de permission qui
 * le protège. Les exports sont réservés par la permission sensible
 * `reports:export` et tracés dans `audit_log`.
 */
import { getDb } from "./db.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";

const ETATS = ["NEUF", "BON", "USAGE", "A_REPARER", "HORS_SERVICE"];
const PRESENCES = ["PRESENT", "NON_LOCALISE", "PERDU", "VOLE"];
const STATUTS_GESTION = ["DISPONIBLE", "AFFECTE", "DANS_KIT", "EN_TRANSIT", "EN_MAINTENANCE", "RETIRE"];
const ASSIGNMENT_STATUSES = ["ACTIVE", "RETOUR_EN_COURS", "CLOTUREE"];
const RETURN_STATUSES = ["RETOUR_EN_COURS", "RETOUR_PARTIEL", "CLOTURE"];
const RESOLUTION_STATUSES = ["EN_COURS", "RESOLU"];
const RESOLUTION_TYPES = ["RETOUR_PHYSIQUE", "REGULARISATION", "REFORME"];
const DISPUTE_STATUSES = ["OUVERT", "EN_COURS", "CLOTURE"];
const DISPUTE_PRIORITIES = ["HAUTE", "MOYENNE", "BASSE"];
const MAINTENANCE_STATUSES = ["OUVERT", "EN_COURS", "CLOTURE", "ANNULE"];
const INVENTORY_STATUSES = ["EN_COURS", "CLOTURE"];
const MOVEMENT_TYPES = [
  "ENTREE", "SORTIE", "TRANSFERT", "AFFECTATION", "RETOUR_AFFECTATION",
  "TRANSFERT_MAINTENANCE", "RETOUR_MAINTENANCE", "RECEPTION",
];
const STOCK_MOVEMENT_TYPES = ["ENTREE", "SORTIE", "AJUSTEMENT"];

const MAX_EXPORT_ROWS = 5000;

function toDate(v, label, end) {
  const s = String(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw Errors.validation(`${label} invalide (format attendu AAAA-MM-JJ).`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T${end ? "23:59:59.999" : "00:00:00.000"}Z`;
  return s;
}

function parseFilters(def, params) {
  const out = {};
  for (const f of def.filters ?? []) {
    const raw = params.get(f.name);
    if (raw === null || raw === undefined || raw === "") continue;
    if (f.type === "int") out[f.name] = V.int(raw, { min: 1, label: f.name });
    else if (f.type === "date") out[f.name] = toDate(raw, f.name, f.end === true);
    else if (f.type === "enum") out[f.name] = V.enum(raw, f.values, { label: f.name });
    else if (f.type === "flag") out[f.name] = raw === "1" || raw === "true" ? 1 : 0;
    else out[f.name] = V.string(raw, { max: 200, label: f.name });
  }
  return out;
}

function pageOf(page) {
  const p = Number.parseInt(String(page ?? "1"), 10);
  return Number.isFinite(p) && p > 0 ? p : 1;
}

function paged({ select, from, where, params, order, page, limit }) {
  const db = getDb();
  const lim = Math.min(Math.max(1, Number.parseInt(String(limit ?? "100"), 10) || 100), 500);
  const p = pageOf(page);
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = db.prepare(`select ${select} from ${from} ${w} order by ${order} limit ? offset ?`)
    .all(...params, lim, (p - 1) * lim);
  const total = db.prepare(`select count(*) as n from ${from} ${w}`).get(...params).n;
  return { items, total, page: p, limit: lim };
}

function grouped({ select, from, where, params, order, groupBy }) {
  const db = getDb();
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = db.prepare(`select ${select} from ${from} ${w} group by ${groupBy} order by ${order} limit 500`).all(...params);
  return { items, total: items.length, page: 1, limit: items.length, grouped: true };
}

function scalar(sql, params) {
  return getDb().prepare(sql).get(...params);
}

const commonEquipmentColumns = [
  { key: "reference", label: "Référence" },
  { key: "name", label: "Nom" },
  { key: "category", label: "Catégorie" },
  { key: "brand", label: "Marque" },
  { key: "model", label: "Modèle" },
  { key: "serial", label: "Numéro de série" },
  { key: "etat_physique", label: "État physique" },
  { key: "presence", label: "Présence" },
  { key: "statut_gestion", label: "Statut de gestion" },
  { key: "location", label: "Emplacement" },
  { key: "kit_reference", label: "Kit" },
];

export const REPORTS = {
  parc: {
    module: "equipments",
    title: "Parc informatique",
    columns: commonEquipmentColumns,
    filters: [
      { name: "q", type: "text" },
      { name: "category_id", type: "int" },
      { name: "location_id", type: "int" },
      { name: "etat_physique", type: "enum", values: ETATS },
      { name: "presence", type: "enum", values: PRESENCES },
      { name: "statut_gestion", type: "enum", values: STATUTS_GESTION },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.q) {
        const needle = `%${f.q.toLowerCase()}%`;
        where.push("(lower(e.reference) like ? or lower(e.name) like ? or lower(coalesce(e.serial,'')) like ?)");
        params.push(needle, needle, needle);
      }
      if (f.category_id) { where.push("e.category_id = ?"); params.push(f.category_id); }
      if (f.location_id) { where.push("e.location_id = ?"); params.push(f.location_id); }
      if (f.etat_physique) { where.push("e.etat_physique = ?"); params.push(f.etat_physique); }
      if (f.presence) { where.push("e.presence = ?"); params.push(f.presence); }
      if (f.statut_gestion) { where.push("e.statut_gestion = ?"); params.push(f.statut_gestion); }
      const from = `equipments e
        left join categories c on c.id = e.category_id
        left join locations l on l.id = e.location_id
        left join kits k on k.id = e.current_kit_id`;
      const data = paged({
        select: `e.id, e.reference, e.name, c.name as category, e.brand, e.model, e.serial,
                 e.etat_physique, e.presence, e.statut_gestion, l.name as location, k.reference as kit_reference`,
        from, where, params, order: "e.reference asc", page, limit,
      });
      const w = where.length ? `where ${where.join(" and ")}` : "";
      const summary = scalar(
        `select count(*) as total,
                sum(case when e.statut_gestion = 'DISPONIBLE' then 1 else 0 end) as disponibles,
                sum(case when e.statut_gestion = 'AFFECTE' then 1 else 0 end) as affectes,
                sum(case when e.statut_gestion = 'EN_MAINTENANCE' then 1 else 0 end) as en_maintenance,
                sum(case when e.presence <> 'PRESENT' then 1 else 0 end) as non_localises
         from ${from} ${w}`, params);
      return { ...data, summary };
    },
  },

  "equipements-categorie": {
    module: "equipments",
    title: "Équipements par catégorie",
    columns: [
      { key: "category_id", label: "Identifiant catégorie" },
      { key: "category", label: "Catégorie" },
      { key: "equipments", label: "Nombre d'équipements" },
    ],
    filters: [{ name: "q", type: "text" }],
    run(f) {
      const where = [];
      const params = [];
      if (f.q) { where.push("lower(c.name) like ?"); params.push(`%${f.q.toLowerCase()}%`); }
      const data = grouped({
        select: "c.id as category_id, c.name as category, count(e.id) as equipments",
        from: "categories c left join equipments e on e.category_id = c.id",
        where, params, groupBy: "c.id", order: "equipments desc, c.name asc",
      });
      const total = data.items.reduce((n, r) => n + r.equipments, 0);
      return { ...data, summary: { categories: data.items.length, equipments: total } };
    },
  },

  "equipements-defectueux": {
    module: "equipments",
    title: "Équipements défectueux par catégorie",
    columns: [
      { key: "category_id", label: "Identifiant catégorie" },
      { key: "category", label: "Catégorie" },
      { key: "total", label: "Total" },
      { key: "defectueux", label: "Défectueux" },
      { key: "en_stock", label: "En stock" },
    ],
    filters: [],
    run() {
      const data = grouped({
        select: `c.id as category_id, c.name as category,
                 count(e.id) as total,
                 coalesce(sum(case when e.etat_physique in ('A_REPARER','HORS_SERVICE') then 1 else 0 end), 0) as defectueux,
                 coalesce(sum(case when e.statut_gestion = 'DISPONIBLE' then 1 else 0 end), 0) as en_stock`,
        from: "categories c left join equipments e on e.category_id = c.id",
        where: [], params: [], groupBy: "c.id", order: "defectueux desc, c.name asc",
      });
      const summary = data.items.reduce(
        (acc, r) => ({ total: acc.total + r.total, defectueux: acc.defectueux + r.defectueux }),
        { total: 0, defectueux: 0 },
      );
      return { ...data, summary };
    },
  },

  "kits-incomplets": {
    module: "kits",
    title: "Kits à compléter",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "name", label: "Nom" },
      { key: "model", label: "Modèle" },
      { key: "components", label: "Composants présents" },
      { key: "expected", label: "Composants attendus" },
      { key: "missing", label: "Manquants" },
    ],
    filters: [{ name: "q", type: "text" }],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.q) { where.push("(lower(k.reference) like ? or lower(k.name) like ?)"); params.push(`%${f.q.toLowerCase()}%`, `%${f.q.toLowerCase()}%`); }
      const w = where.length ? `where ${where.join(" and ")}` : "";
      // Le manque se calcule par catégorie attendue, comme la page de détail du kit.
      const rows = getDb().prepare(
        `select k.id, k.reference, k.name, km.code as model, l.label, l.category_id,
                l.required_quantity as required,
                (select count(*) from kit_equipments ke join equipments e on e.id = ke.equipment_id
                  where ke.kit_id = k.id and ke.detached_at is null and e.category_id = l.category_id) as actual,
                (select count(*) from kit_equipments ke where ke.kit_id = k.id and ke.detached_at is null) as present_total
         from kits k
         join kit_models km on km.id = k.kit_model_id
         join kit_model_lines l on l.kit_model_id = k.kit_model_id
         ${w} order by k.reference asc, l.id asc`,
      ).all(...params);
      const byKit = new Map();
      for (const r of rows) {
        let kit = byKit.get(r.id);
        if (!kit) {
          kit = { id: r.id, reference: r.reference, name: r.name, model: r.model, components: r.present_total, expected: 0, missing: 0, lines: [] };
          byKit.set(r.id, kit);
        }
        kit.expected += r.required;
        kit.missing += Math.max(0, r.required - r.actual);
        kit.lines.push({ label: r.label, required: r.required, actual: r.actual });
      }
      const all = [...byKit.values()].filter((k) => k.missing > 0).sort((a, b) => b.missing - a.missing || a.reference.localeCompare(b.reference));
      const lim = Math.min(Math.max(1, Number.parseInt(String(limit ?? "100"), 10) || 100), 500);
      const p = pageOf(page);
      return { items: all.slice((p - 1) * lim, p * lim), total: all.length, page: p, limit: lim, summary: { incomplets: all.length } };
    },
  },

  "equipements-etat": {
    module: "equipments",
    title: "Équipements par état physique",
    columns: [
      { key: "etat_physique", label: "État physique" },
      { key: "equipments", label: "Nombre d'équipements" },
    ],
    filters: [],
    run() {
      const data = grouped({
        select: "e.etat_physique, count(*) as equipments",
        from: "equipments e", where: [], params: [],
        groupBy: "e.etat_physique", order: "equipments desc",
      });
      return { ...data, summary: { total: data.items.reduce((n, r) => n + r.equipments, 0) } };
    },
  },

  "equipements-presence": {
    module: "equipments",
    title: "Équipements par présence",
    columns: [
      { key: "presence", label: "Présence" },
      { key: "equipments", label: "Nombre d'équipements" },
    ],
    filters: [],
    run() {
      const data = grouped({
        select: "e.presence, count(*) as equipments",
        from: "equipments e", where: [], params: [],
        groupBy: "e.presence", order: "equipments desc",
      });
      return { ...data, summary: { total: data.items.reduce((n, r) => n + r.equipments, 0) } };
    },
  },

  "equipements-statut": {
    module: "equipments",
    title: "Équipements par statut de gestion",
    columns: [
      { key: "statut_gestion", label: "Statut de gestion" },
      { key: "equipments", label: "Nombre d'équipements" },
    ],
    filters: [],
    run() {
      const data = grouped({
        select: "e.statut_gestion, count(*) as equipments",
        from: "equipments e", where: [], params: [],
        groupBy: "e.statut_gestion", order: "equipments desc",
      });
      return { ...data, summary: { total: data.items.reduce((n, r) => n + r.equipments, 0) } };
    },
  },

  emplacements: {
    module: "locations",
    title: "Emplacements",
    columns: [
      { key: "code", label: "Code" },
      { key: "name", label: "Nom" },
      { key: "kind", label: "Type" },
      { key: "city", label: "Ville" },
      { key: "is_active", label: "Actif" },
      { key: "equipments", label: "Équipements" },
      { key: "kits", label: "Kits" },
      { key: "consumables", label: "Références de consommables" },
    ],
    filters: [
      { name: "q", type: "text" },
      { name: "kind", type: "enum", values: ["STOCK", "SITE", "ATELIER", "PRESTATAIRE"] },
      { name: "active", type: "flag" },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.q) { where.push("(lower(l.code) like ? or lower(l.name) like ?)"); params.push(`%${f.q.toLowerCase()}%`, `%${f.q.toLowerCase()}%`); }
      if (f.kind) { where.push("l.kind = ?"); params.push(f.kind); }
      if (f.active !== undefined) { where.push("l.is_active = ?"); params.push(f.active); }
      const data = paged({
        select: `l.id, l.code, l.name, l.kind, l.city, l.is_active,
                 (select count(*) from equipments e where e.location_id = l.id) as equipments,
                 (select count(*) from kits k where k.location_id = l.id) as kits,
                 (select count(*) from consumables c where c.location_id = l.id) as consumables`,
        from: "locations l", where, params, order: "l.name asc", page, limit,
      });
      return { ...data, summary: { locations: data.total } };
    },
  },

  kits: {
    module: "kits",
    title: "Kits et composition",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "name", label: "Nom" },
      { key: "model", label: "Modèle" },
      { key: "statut_gestion", label: "Statut de gestion" },
      { key: "presence", label: "Présence" },
      { key: "location", label: "Emplacement" },
      { key: "components", label: "Composants attachés" },
      { key: "expected_components", label: "Composants attendus" },
    ],
    filters: [
      { name: "q", type: "text" },
      { name: "statut_gestion", type: "enum", values: STATUTS_GESTION },
      { name: "location_id", type: "int" },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.q) { where.push("(lower(k.reference) like ? or lower(k.name) like ?)"); params.push(`%${f.q.toLowerCase()}%`, `%${f.q.toLowerCase()}%`); }
      if (f.statut_gestion) { where.push("k.statut_gestion = ?"); params.push(f.statut_gestion); }
      if (f.location_id) { where.push("k.location_id = ?"); params.push(f.location_id); }
      const data = paged({
        select: `k.id, k.reference, k.name, km.code as model, k.statut_gestion, k.presence, l.name as location,
                 (select count(*) from kit_equipments ke where ke.kit_id = k.id and ke.detached_at is null) as components,
                 (select coalesce(sum(l2.required_quantity),0) from kit_model_lines l2 where l2.kit_model_id = k.kit_model_id) as expected_components`,
        from: `kits k join kit_models km on km.id = k.kit_model_id left join locations l on l.id = k.location_id`,
        where, params, order: "k.reference asc", page, limit,
      });
      const incomplete = data.items.filter((r) => r.components < r.expected_components).length;
      return { ...data, summary: { kits: data.total, incomplets_page: incomplete } };
    },
  },

  equipes: {
    module: "teams",
    title: "Équipes",
    columns: [
      { key: "code", label: "Code" },
      { key: "name", label: "Nom" },
      { key: "site", label: "Site" },
      { key: "status", label: "Statut" },
      { key: "members", label: "Membres actifs" },
      { key: "active_assignments", label: "Affectations actives" },
    ],
    filters: [{ name: "status", type: "enum", values: ["ACTIVE", "SUSPENDUE"] }],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("t.status = ?"); params.push(f.status); }
      const data = paged({
        select: `t.id, t.code, t.name, l.name as site, t.status,
                 (select count(*) from members m where m.team_id = t.id and m.status = 'ACTIF') as members,
                 (select count(*) from assignments a where a.beneficiary_team_id = t.id and a.status <> 'CLOTUREE') as active_assignments`,
        from: "teams t left join locations l on l.id = t.site_location_id",
        where, params, order: "t.name asc", page, limit,
      });
      return { ...data, summary: { teams: data.total } };
    },
  },

  affectations: {
    module: "assignments",
    title: "Affectations",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "object_reference", label: "Objet" },
      { key: "object_type", label: "Type d'objet" },
      { key: "beneficiary", label: "Bénéficiaire" },
      { key: "beneficiary_type", label: "Type de bénéficiaire" },
      { key: "status", label: "Statut" },
      { key: "assigned_at", label: "Affecté le" },
      { key: "closed_at", label: "Clôturé le" },
    ],
    filters: [
      { name: "status", type: "enum", values: ASSIGNMENT_STATUSES },
      { name: "object_type", type: "enum", values: ["EQUIPEMENT", "KIT"] },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("a.status = ?"); params.push(f.status); }
      if (f.object_type) { where.push("(case when a.equipment_id is not null then 'EQUIPEMENT' else 'KIT' end) = ?"); params.push(f.object_type); }
      if (f.from) { where.push("a.assigned_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("a.assigned_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `a.id, a.reference, a.status, a.assigned_at, a.closed_at,
                 coalesce(e.reference, k.reference) as object_reference,
                 case when a.equipment_id is not null then 'EQUIPEMENT' else 'KIT' end as object_type,
                 coalesce(m.first_name || ' ' || m.last_name, t.name) as beneficiary,
                 case when a.beneficiary_member_id is not null then 'PERSONNE' else 'EQUIPE' end as beneficiary_type`,
        from: `assignments a
               left join equipments e on e.id = a.equipment_id
               left join kits k on k.id = a.kit_id
               left join members m on m.id = a.beneficiary_member_id
               left join teams t on t.id = a.beneficiary_team_id`,
        where, params, order: "a.assigned_at desc, a.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when a.status <> 'CLOTUREE' then 1 else 0 end) as actives,
                sum(case when a.status = 'CLOTUREE' then 1 else 0 end) as cloturees
         from assignments a ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  mouvements: {
    module: "movements",
    title: "Mouvements et manifestes",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "type", label: "Type" },
      { key: "object_reference", label: "Objet" },
      { key: "origin", label: "Origine" },
      { key: "destination", label: "Destination" },
      { key: "manifest_number", label: "Manifeste" },
      { key: "status", label: "Statut" },
      { key: "occurred_at", label: "Date" },
    ],
    filters: [
      { name: "type", type: "enum", values: MOVEMENT_TYPES },
      { name: "status", type: "enum", values: ["EN_TRANSIT", "TERMINE", "RETOUR_EN_COURS", "ANNULE"] },
      { name: "location_id", type: "int" },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.type) { where.push("mv.type = ?"); params.push(f.type); }
      if (f.status) { where.push("mv.status = ?"); params.push(f.status); }
      if (f.location_id) { where.push("(mv.from_location_id = ? or mv.to_location_id = ?)"); params.push(f.location_id, f.location_id); }
      if (f.from) { where.push("mv.occurred_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("mv.occurred_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `mv.id, mv.reference, mv.type, mv.status, mv.occurred_at,
                 coalesce(e.reference, k.reference) as object_reference,
                 lo.name as origin, ld.name as destination, mf.number as manifest_number`,
        from: `asset_movements mv
               left join equipments e on e.id = mv.equipment_id
               left join kits k on k.id = mv.kit_id
               left join locations lo on lo.id = mv.from_location_id
               left join locations ld on ld.id = mv.to_location_id
               left join manifests mf on mf.id = mv.manifest_id`,
        where, params, order: "mv.occurred_at desc, mv.id desc", page, limit,
      });
      return { ...data, summary: { movements: data.total } };
    },
  },

  retours: {
    module: "returns",
    title: "Retours",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "assignment_reference", label: "Affectation" },
      { key: "object_reference", label: "Objet" },
      { key: "status", label: "Statut" },
      { key: "returned_at", label: "Rendu le" },
      { key: "closed_at", label: "Clôturé le" },
      { key: "lines", label: "Lignes" },
      { key: "presents", label: "Présents" },
      { key: "absents", label: "Absents" },
      { key: "refuses", label: "Refusés" },
    ],
    filters: [
      { name: "status", type: "enum", values: RETURN_STATUSES },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("r.status = ?"); params.push(f.status); }
      if (f.from) { where.push("r.returned_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("r.returned_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `r.id, r.reference, r.status, r.returned_at, r.closed_at,
                 a.reference as assignment_reference,
                 coalesce(e.reference, k.reference) as object_reference,
                 (select count(*) from return_lines rl where rl.return_id = r.id) as lines,
                 (select count(*) from return_lines rl where rl.return_id = r.id and rl.constat = 'PRESENT') as presents,
                 (select count(*) from return_lines rl where rl.return_id = r.id and rl.constat = 'ABSENT') as absents,
                 (select count(*) from return_lines rl where rl.return_id = r.id and rl.constat = 'REFUSE') as refuses`,
        from: `returns r
               join assignments a on a.id = r.assignment_id
               left join equipments e on e.id = r.equipment_id
               left join kits k on k.id = r.kit_id`,
        where, params, order: "r.returned_at desc, r.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when r.status <> 'CLOTURE' then 1 else 0 end) as ouverts,
                sum(case when r.status = 'RETOUR_PARTIEL' then 1 else 0 end) as partiels,
                sum(case when r.status = 'CLOTURE' then 1 else 0 end) as clotures
         from returns r ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  resolutions: {
    module: "resolutions",
    title: "Résolutions",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "equipment_reference", label: "Équipement" },
      { key: "equipment_name", label: "Nom" },
      { key: "resolution_type", label: "Type" },
      { key: "status", label: "Statut" },
      { key: "decided_at", label: "Décidé le" },
      { key: "closed_at", label: "Clôturé le" },
    ],
    filters: [
      { name: "status", type: "enum", values: RESOLUTION_STATUSES },
      { name: "resolution_type", type: "enum", values: RESOLUTION_TYPES },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("cr.status = ?"); params.push(f.status); }
      if (f.resolution_type) { where.push("cr.resolution_type = ?"); params.push(f.resolution_type); }
      if (f.from) { where.push("cr.decided_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("cr.decided_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `cr.id, cr.reference, cr.resolution_type, cr.status, cr.decided_at, cr.closed_at,
                 e.reference as equipment_reference, e.name as equipment_name`,
        from: "component_resolutions cr join equipments e on e.id = cr.equipment_id",
        where, params, order: "cr.decided_at desc, cr.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when cr.status = 'EN_COURS' then 1 else 0 end) as en_cours,
                sum(case when cr.status = 'RESOLU' then 1 else 0 end) as resolues
         from component_resolutions cr ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  litiges: {
    module: "disputes",
    title: "Litiges",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "equipment_reference", label: "Équipement" },
      { key: "constat", label: "Constat" },
      { key: "priority", label: "Priorité" },
      { key: "status", label: "Statut" },
      { key: "opened_at", label: "Ouvert le" },
      { key: "closed_at", label: "Clôturé le" },
    ],
    filters: [
      { name: "status", type: "enum", values: DISPUTE_STATUSES },
      { name: "priority", type: "enum", values: DISPUTE_PRIORITIES },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("d.status = ?"); params.push(f.status); }
      if (f.priority) { where.push("d.priority = ?"); params.push(f.priority); }
      if (f.from) { where.push("d.opened_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("d.opened_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `d.id, d.reference, d.constat, d.priority, d.status, d.opened_at, d.closed_at,
                 e.reference as equipment_reference`,
        from: "disputes d join equipments e on e.id = d.equipment_id",
        where, params, order: "d.opened_at desc, d.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when d.status <> 'CLOTURE' then 1 else 0 end) as ouverts,
                sum(case when d.priority = 'HAUTE' and d.status <> 'CLOTURE' then 1 else 0 end) as hautes_ouvertes
         from disputes d ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  maintenances: {
    module: "maintenance",
    title: "Maintenances",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "equipment_reference", label: "Équipement" },
      { key: "intervention_type", label: "Intervention" },
      { key: "provider", label: "Prestataire" },
      { key: "status", label: "Statut" },
      { key: "opened_at", label: "Ouvert le" },
      { key: "returned_at", label: "Retourné le" },
      { key: "verified_at", label: "Vérifié le" },
      { key: "closed_at", label: "Clôturé le" },
    ],
    filters: [
      { name: "status", type: "enum", values: MAINTENANCE_STATUSES },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("mo.status = ?"); params.push(f.status); }
      if (f.from) { where.push("mo.opened_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("mo.opened_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `mo.id, mo.reference, mo.intervention_type, mo.provider, mo.status,
                 mo.opened_at, mo.returned_at, mo.verified_at, mo.closed_at,
                 e.reference as equipment_reference`,
        from: "maintenance_orders mo join equipments e on e.id = mo.equipment_id",
        where, params, order: "mo.opened_at desc, mo.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when mo.status in ('OUVERT','EN_COURS') then 1 else 0 end) as en_cours,
                sum(case when mo.status = 'CLOTURE' then 1 else 0 end) as cloturees
         from maintenance_orders mo ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  inventaires: {
    module: "inventories",
    title: "Inventaires physiques",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "perimeter", label: "Périmètre" },
      { key: "status", label: "Statut" },
      { key: "started_at", label: "Début" },
      { key: "closed_at", label: "Clôture" },
      { key: "lines", label: "Relevés" },
      { key: "found", label: "Trouvés" },
      { key: "gaps", label: "Écarts" },
    ],
    filters: [
      { name: "status", type: "enum", values: INVENTORY_STATUSES },
      { name: "location_id", type: "int" },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.status) { where.push("i.status = ?"); params.push(f.status); }
      if (f.location_id) { where.push("i.perimeter_location_id = ?"); params.push(f.location_id); }
      if (f.from) { where.push("i.started_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("i.started_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `i.id, i.reference, i.status, i.started_at, i.closed_at, l.name as perimeter,
                 (select count(*) from inventory_lines il where il.inventory_id = i.id) as lines,
                 (select count(*) from inventory_lines il where il.inventory_id = i.id and il.constat = 'TROUVE') as found,
                 (select count(*) from inventory_lines il where il.inventory_id = i.id and il.constat <> 'TROUVE') as gaps`,
        from: "inventories i left join locations l on l.id = i.perimeter_location_id",
        where, params, order: "i.started_at desc, i.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when i.status = 'EN_COURS' then 1 else 0 end) as en_cours,
                sum(case when i.status = 'CLOTURE' then 1 else 0 end) as clotures
         from inventories i ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  consommables: {
    module: "consumables",
    title: "Consommables et stocks",
    columns: [
      { key: "reference", label: "Référence" },
      { key: "name", label: "Nom" },
      { key: "category", label: "Catégorie" },
      { key: "unit", label: "Unité" },
      { key: "quantity", label: "Quantité" },
      { key: "min_quantity", label: "Seuil minimum" },
      { key: "stock_status", label: "État du stock" },
      { key: "location", label: "Emplacement" },
      { key: "updated_at", label: "Dernière mise à jour" },
    ],
    filters: [
      { name: "q", type: "text" },
      { name: "category", type: "text" },
      { name: "location_id", type: "int" },
      { name: "low_stock", type: "flag" },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.q) {
        const needle = `%${f.q.toLowerCase()}%`;
        where.push("(lower(c.reference) like ? or lower(c.name) like ?)");
        params.push(needle, needle);
      }
      if (f.category) { where.push("c.category = ?"); params.push(f.category); }
      if (f.location_id) { where.push("c.location_id = ?"); params.push(f.location_id); }
      if (f.low_stock) { where.push("c.quantity <= c.min_quantity"); }
      const data = paged({
        select: `c.id, c.reference, c.name, c.category, c.unit, c.quantity, c.min_quantity,
                 c.updated_at, l.name as location,
                 case when c.quantity = 0 then 'RUPTURE'
                      when c.quantity <= c.min_quantity then 'ALERTE'
                      else 'OK' end as stock_status`,
        from: "consumables c left join locations l on l.id = c.location_id",
        where, params, order: "c.reference asc", page, limit,
      });
      const summary = scalar(
        `select count(*) as "references",
                coalesce(sum(c.quantity),0) as quantite_totale,
                sum(case when c.quantity = 0 then 1 else 0 end) as ruptures,
                sum(case when c.quantity > 0 and c.quantity <= c.min_quantity then 1 else 0 end) as alertes
         from consumables c ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },

  "consommables-mouvements": {
    module: "consumables",
    title: "Mouvements de consommables",
    columns: [
      { key: "created_at", label: "Date" },
      { key: "consumable_reference", label: "Référence consommable" },
      { key: "consumable_name", label: "Nom" },
      { key: "unit", label: "Unité" },
      { key: "type", label: "Type" },
      { key: "quantity_delta", label: "Variation" },
      { key: "quantity_after", label: "Quantité après" },
      { key: "reason", label: "Motif" },
      { key: "operator", label: "Auteur" },
      { key: "location", label: "Emplacement" },
    ],
    filters: [
      { name: "consumable_id", type: "int" },
      { name: "type", type: "enum", values: STOCK_MOVEMENT_TYPES },
      { name: "location_id", type: "int" },
      { name: "from", type: "date" },
      { name: "to", type: "date", end: true },
    ],
    run(f, page, limit) {
      const where = [];
      const params = [];
      if (f.consumable_id) { where.push("cm.consumable_id = ?"); params.push(f.consumable_id); }
      if (f.type) { where.push("cm.type = ?"); params.push(f.type); }
      if (f.location_id) { where.push("c.location_id = ?"); params.push(f.location_id); }
      if (f.from) { where.push("cm.created_at >= ?"); params.push(f.from); }
      if (f.to) { where.push("cm.created_at <= ?"); params.push(f.to); }
      const data = paged({
        select: `cm.id, cm.created_at, c.reference as consumable_reference, c.name as consumable_name,
                 c.unit, cm.type, cm.quantity_delta, cm.quantity_after, cm.reason,
                 u.username as operator, l.name as location`,
        from: `consumable_movements cm
               join consumables c on c.id = cm.consumable_id
               left join users u on u.id = cm.operator_id
               left join locations l on l.id = c.location_id`,
        where, params, order: "cm.created_at desc, cm.id desc", page, limit,
      });
      const summary = scalar(
        `select count(*) as total,
                sum(case when cm.type = 'ENTREE' then 1 else 0 end) as entrees,
                sum(case when cm.type = 'SORTIE' then 1 else 0 end) as sorties,
                sum(case when cm.type = 'AJUSTEMENT' then 1 else 0 end) as ajustements
         from consumable_movements cm join consumables c on c.id = cm.consumable_id
         ${where.length ? `where ${where.join(" and ")}` : ""}`, params);
      return { ...data, summary };
    },
  },
};

export function getReportDefinition(key) {
  const def = REPORTS[key];
  if (!def) throw Errors.notFound(`Rapport inconnu : ${key}.`);
  return def;
}

export function listReports(isReadable) {
  return Object.entries(REPORTS).map(([key, def]) => ({
    key,
    title: def.title,
    module: def.module,
    columns: def.columns,
    filters: (def.filters ?? []).map((f) => ({ name: f.name, type: f.type, values: f.values ?? null })),
    readable: isReadable(def.module),
  }));
}

export function buildReport(key, params, { page = 1, limit = 100 } = {}) {
  const def = getReportDefinition(key);
  const filters = parseFilters(def, params);
  const data = def.run(filters, page, limit);
  return {
    report: key,
    title: def.title,
    module: def.module,
    generated_at: new Date().toISOString(),
    filters,
    columns: def.columns,
    ...data,
  };
}

const RISKY_CELL = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  let s = String(value);
  if (RISKY_CELL.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c.key])).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function exportStamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildCsv(key, params, { limit = MAX_EXPORT_ROWS } = {}) {
  const def = getReportDefinition(key);
  const filters = parseFilters(def, params);
  const capped = Math.min(Math.max(1, limit), MAX_EXPORT_ROWS);
  const data = def.run(filters, 1, capped);
  return {
    report: key,
    title: def.title,
    module: def.module,
    filters,
    filename: `atos-${key}-${exportStamp()}.csv`,
    csv: toCsv(def.columns, data.items),
    rows: data.items.length,
    total: data.total,
    truncated: data.total > data.items.length,
  };
}
