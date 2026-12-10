/**
 * B3.6 — Consommables (stocks non sérialisés).
 * Tables : consumables, consumable_movements.
 * Le stock n'est jamais modifié à la main : chaque changement passe par un
 * mouvement tracé (trigger T-17 recalcule et vérifie quantity_after).
 */
import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";

const nowIso = () => new Date().toISOString();
const MOVEMENT_TYPES = ["ENTREE", "SORTIE", "AJUSTEMENT"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Référence de consommable déjà utilisée.");
  if (/quantité après mouvement incohérente/i.test(msg)) throw Errors.ruleViolation("T-17", "Quantité après mouvement incohérente.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  if (/CHECK constraint failed/i.test(msg)) throw Errors.validation("Valeur refusée par le schéma.");
  throw e;
}

function getConsumableOrThrow(id) {
  const row = getDb().prepare("select * from consumables where id = ?").get(id);
  if (!row) throw Errors.notFound("Consommable introuvable.");
  return row;
}

export function listConsumables({ q, category, locationId, lowStock, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const p = Math.max(1, page);
  const where = [];
  const params = [];
  if (q) {
    const needle = `%${String(q).toLowerCase()}%`;
    where.push("(lower(c.reference) like ? or lower(c.name) like ?)");
    params.push(needle, needle);
  }
  if (category) { where.push("c.category = ?"); params.push(V.string(category, { max: 80, label: "catégorie" })); }
  if (locationId !== undefined && locationId !== null && locationId !== "") {
    where.push("c.location_id = ?");
    params.push(V.int(locationId, { min: 1, label: "emplacement" }));
  }
  if (lowStock === true || lowStock === "1" || lowStock === "true") {
    where.push("c.quantity <= c.min_quantity");
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb()
    .prepare(`select c.*, l.name as location_name,
                     case when c.quantity = 0 then 'RUPTURE'
                          when c.quantity <= c.min_quantity then 'ALERTE'
                          else 'OK' end as stock_status
              from consumables c left join locations l on l.id = c.location_id
              ${w} order by c.reference asc limit ? offset ?`)
    .all(...params, lim, (p - 1) * lim);
  const total = getDb().prepare(`select count(*) as n from consumables c ${w}`).get(...params).n;
  return { items, page: p, limit: lim, total };
}

export function getConsumable(id) {
  const row = getDb()
    .prepare(`select c.*, l.name as location_name,
                     case when c.quantity = 0 then 'RUPTURE'
                          when c.quantity <= c.min_quantity then 'ALERTE'
                          else 'OK' end as stock_status
              from consumables c left join locations l on l.id = c.location_id
              where c.id = ?`)
    .get(id);
  if (!row) throw Errors.notFound("Consommable introuvable.");
  return row;
}

export function listCategories() {
  return getDb()
    .prepare(`select category as name, count(*) as consumables, coalesce(sum(quantity),0) as total_quantity
              from consumables where trim(category) <> ''
              group by category order by category asc`)
    .all();
}

export function stockSummary() {
  const row = getDb()
    .prepare(`select count(*) as "references",
                     coalesce(sum(quantity),0) as total_quantity,
                     sum(case when quantity = 0 then 1 else 0 end) as ruptures,
                     sum(case when quantity > 0 and quantity <= min_quantity then 1 else 0 end) as alertes
              from consumables`)
    .get();
  const byCategory = getDb()
    .prepare(`select category, count(*) as "references", coalesce(sum(quantity),0) as total_quantity
              from consumables group by category order by category asc`)
    .all();
  return { ...row, by_category: byCategory };
}

export function createConsumable(input, actorId) {
  const name = V.string(input?.name, { min: 1, max: 200, label: "nom" });
  const category = input?.category !== undefined ? V.string(input.category, { max: 80, label: "catégorie" }) : "";
  const unit = input?.unit !== undefined && input.unit !== "" ? V.string(input.unit, { max: 30, label: "unité" }) : "unité";
  const minQuantity = input?.min_quantity !== undefined && input?.min_quantity !== null && input?.min_quantity !== ""
    ? V.int(input.min_quantity, { min: 0, label: "seuil minimum" })
    : 0;
  const locationRaw = input?.location_id ?? input?.locationId;
  const locationId = locationRaw !== undefined && locationRaw !== null && locationRaw !== ""
    ? V.int(locationRaw, { min: 1, label: "emplacement" })
    : null;
  if (locationId !== null && !getDb().prepare("select id from locations where id = ?").get(locationId)) {
    throw Errors.validation("Emplacement inconnu.");
  }
  const reference = nextReference("CONSUMABLE");
  const now = nowIso();
  try {
    const created = transaction(() => {
      getDb().prepare(`insert into consumables (reference, name, category, unit, quantity, min_quantity, location_id, created_at, updated_at)
        values (?, ?, ?, ?, 0, ?, ?, ?, ?)`).run(reference, name, category, unit, minQuantity, locationId, now, now);
      const row = getDb().prepare("select * from consumables where reference = ?").get(reference);
      writeAudit({
        occurredAt: now, actorId: actorId ?? null, module: "consumables", action: "create",
        entityType: "consumable", entityId: row.id, entityRef: row.reference,
        after: { name, category, unit, minQuantity, locationId, quantity: 0 },
      });
      return getConsumable(row.id);
    });
    return created;
  } catch (e) { mapDbError(e); throw e; }
}

export function updateConsumable(id, input, actorId) {
  const current = getConsumableOrThrow(id);
  const next = {
    name: input?.name !== undefined ? V.string(input.name, { min: 1, max: 200, label: "nom" }) : current.name,
    category: input?.category !== undefined ? V.string(input.category, { max: 80, label: "catégorie" }) : current.category,
    unit: input?.unit !== undefined ? V.string(input.unit, { max: 30, label: "unité" }) : current.unit,
    min_quantity: input?.min_quantity !== undefined && input?.min_quantity !== null && input?.min_quantity !== ""
      ? V.int(input.min_quantity, { min: 0, label: "seuil minimum" })
      : current.min_quantity,
    location_id: current.location_id,
  };
  const locationRaw = input?.location_id ?? input?.locationId;
  if (locationRaw !== undefined) {
    if (locationRaw === null || locationRaw === "") next.location_id = null;
    else {
      next.location_id = V.int(locationRaw, { min: 1, label: "emplacement" });
      if (!getDb().prepare("select id from locations where id = ?").get(next.location_id)) {
        throw Errors.validation("Emplacement inconnu.");
      }
    }
  }
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare(`update consumables set name = ?, category = ?, unit = ?, min_quantity = ?, location_id = ?, updated_at = ?
        where id = ?`).run(next.name, next.category, next.unit, next.min_quantity, next.location_id, now, id);
      writeAudit({
        occurredAt: now, actorId: actorId ?? null, module: "consumables", action: "update",
        entityType: "consumable", entityId: id, entityRef: current.reference,
        before: { name: current.name, category: current.category, unit: current.unit, minQuantity: current.min_quantity, locationId: current.location_id },
        after: { name: next.name, category: next.category, unit: next.unit, minQuantity: next.min_quantity, locationId: next.location_id },
      });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getConsumable(id);
}

/**
 * Enregistre un mouvement de stock.
 * ENTREE / SORTIE : `quantity` strictement positive.
 * AJUSTEMENT : `quantity_delta` signé et motif obligatoire.
 */
export function recordMovement(consumableId, input, actorId) {
  if (!actorId) throw Errors.unauthenticated("Auteur du mouvement requis.");
  const type = V.enum(input?.type, MOVEMENT_TYPES, { label: "type de mouvement" });
  let delta;
  let reason;
  if (type === "AJUSTEMENT") {
    const raw = input?.quantity_delta ?? input?.delta;
    if (raw === undefined || raw === null || raw === "") throw Errors.validation("quantité_delta requis pour un ajustement.");
    delta = V.int(raw, { label: "quantité_delta" });
    if (delta === 0) throw Errors.validation("Un ajustement ne peut pas être nul.");
    reason = V.string(input?.reason ?? "", { min: 3, max: 300, label: "motif d'ajustement" });
  } else {
    const qty = V.int(input?.quantity, { min: 1, label: "quantité" });
    delta = type === "ENTREE" ? qty : -qty;
    reason = input?.reason !== undefined ? V.string(input.reason, { max: 300, label: "motif" }) : "";
  }
  const now = nowIso();
  let movement;
  try {
    movement = transaction(() => {
      const current = getDb().prepare("select * from consumables where id = ?").get(consumableId);
      if (!current) throw Errors.notFound("Consommable introuvable.");
      const after = current.quantity + delta;
      if (after < 0) {
        throw Errors.ruleViolation("STOCK_INSUFFISANT", `Stock insuffisant : ${current.quantity} ${current.unit} disponibles.`, {
          available: current.quantity, requested: Math.abs(delta),
        });
      }
      getDb().prepare(`insert into consumable_movements (consumable_id, type, quantity_delta, quantity_after, reason, operator_id, created_at)
        values (?, ?, ?, ?, ?, ?, ?)`).run(consumableId, type, delta, after, reason, actorId, now);
      const row = getDb().prepare("select * from consumable_movements where id = last_insert_rowid()").get();
      writeAudit({
        occurredAt: now, actorId, module: "consumables", action: `movement_${type.toLowerCase()}`,
        entityType: "consumable_movement", entityId: row.id, entityRef: current.reference,
        before: { quantity: current.quantity }, after: { quantity: after, delta, reason, movementId: row.id },
      });
      return getConsumable(consumableId);
    });
  } catch (e) { mapDbError(e); throw e; }
  return movement;
}

function normalizePeriod(from, to, label) {
  let f = null; let t = null;
  if (from) {
    f = /^\d{4}-\d{2}-\d{2}$/.test(from) ? `${from}T00:00:00.000Z` : V.string(from, { max: 40, label });
    if (!/^\d{4}-\d{2}-\d{2}T/.test(f)) throw Errors.validation(`${label} "from" invalide (format attendu AAAA-MM-JJ).`);
  }
  if (to) {
    t = /^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : V.string(to, { max: 40, label });
    if (!/^\d{4}-\d{2}-\d{2}T/.test(t)) throw Errors.validation(`${label} "to" invalide (format attendu AAAA-MM-JJ).`);
  }
  return { from: f, to: t };
}

/**
 * Historique des mouvements, par consommable ou global, avec période, type et
 * emplacement du consommable. Aucune donnée n'est recalculée.
 */
export function listMovements({ consumableId, type, from, to, locationId, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const p = Math.max(1, page);
  const period = normalizePeriod(from, to, "période");
  const where = [];
  const params = [];
  if (consumableId !== undefined && consumableId !== null && consumableId !== "") {
    where.push("cm.consumable_id = ?");
    params.push(V.int(consumableId, { min: 1, label: "consommable" }));
  }
  if (type) { where.push("cm.type = ?"); params.push(V.enum(type, MOVEMENT_TYPES, { label: "type" })); }
  if (period.from) { where.push("cm.created_at >= ?"); params.push(period.from); }
  if (period.to) { where.push("cm.created_at <= ?"); params.push(period.to); }
  if (locationId !== undefined && locationId !== null && locationId !== "") {
    where.push("c.location_id = ?");
    params.push(V.int(locationId, { min: 1, label: "emplacement" }));
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb()
    .prepare(`select cm.id, cm.consumable_id, c.reference as consumable_reference, c.name as consumable_name,
                     c.unit, l.name as location_name, cm.type, cm.quantity_delta, cm.quantity_after,
                     cm.reason, u.username as operator, cm.created_at
              from consumable_movements cm
              join consumables c on c.id = cm.consumable_id
              left join locations l on l.id = c.location_id
              left join users u on u.id = cm.operator_id
              ${w} order by cm.created_at desc, cm.id desc limit ? offset ?`)
    .all(...params, lim, (p - 1) * lim);
  const total = getDb()
    .prepare(`select count(*) as n from consumable_movements cm join consumables c on c.id = cm.consumable_id ${w}`)
    .get(...params).n;
  return { items, page: p, limit: lim, total };
}
