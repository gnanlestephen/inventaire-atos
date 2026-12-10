import { getDb } from "./db.mjs";
import { transaction } from "./tx.mjs";
import { Errors } from "./errors.mjs";
import { V } from "./validate.mjs";
import { writeAudit } from "./audit.mjs";
import { nextReference } from "./refs.mjs";
import { kitCompleteness, kitComposition } from "./kits.mjs";

const nowIso = () => new Date().toISOString();
const MANIFEST_STATUSES = ["BROUILLON", "SCELLE", "EN_TRANSIT", "RECEPTIONNE", "ANNULE"];
const CONSTATS = ["RECU", "ABSENT", "REFUSE", "A_CONFIRMER"];
const RECEPTION_TYPES = ["RECU", "RECU_AVEC_RESERVE", "REFUSE", "A_CONFIRMER"];

function mapDbError(e) {
  const msg = String(e?.message ?? e);
  if (/UNIQUE constraint failed/i.test(msg)) throw Errors.conflict("Doublon détecté.");
  if (/FOREIGN KEY constraint failed/i.test(msg)) throw Errors.validation("Référence inexistante.");
  if (/présence incompatible|kit et statut|axes/i.test(msg)) throw Errors.ruleViolation("AXES_INCOHERENTS", msg);
  if (/manifeste scellé|immuable|figées/i.test(msg)) throw Errors.ruleViolation("MANIFEST_IMMUTABLE", msg);
  if (/modèle utilisé/i.test(msg)) throw Errors.ruleViolation("MODEL_IN_USE", msg);
  throw e;
}

function requireExists(table, id, label) {
  if (id === null || id === undefined) return;
  if (!getDb().prepare(`select id from ${table} where id = ?`).get(id)) throw Errors.validation(`${label} inconnu.`);
}

function activeKitComponents(kitId) {
  return getDb().prepare(`select ke.equipment_id, e.reference as equipment_reference, e.name as equipment_name
    from kit_equipments ke join equipments e on e.id = ke.equipment_id
    where ke.kit_id = ? and ke.detached_at is null order by ke.id`).all(kitId);
}

/** Dernier constat connu par équipement pour un manifeste (événements ajoutés, jamais mis à jour). */
function latestConstatMap(manifestId) {
  const rows = getDb().prepare(`select rl.equipment_id, rl.constat, rl.comment, rl.id as line_id, rl.reception_id,
      r.reference as reception_reference, r.received_at
    from reception_lines rl join receptions r on r.id = rl.reception_id
    where r.manifest_id = ? order by r.id asc, rl.id asc`).all(manifestId);
  const map = new Map();
  for (const row of rows) map.set(row.equipment_id, row);
  return map;
}

function receptionState(manifestId) {
  const lines = getDb().prepare("select equipment_id, included from manifest_lines where manifest_id = ? order by id").all(manifestId);
  const map = latestConstatMap(manifestId);
  const included = lines.filter((l) => l.included).map((l) => l.equipment_id);
  const constats = included.map((id) => {
    const row = map.get(id);
    return {
      equipment_id: id,
      constat: row?.constat ?? null,
      comment: row?.comment ?? "",
      line_id: row?.line_id ?? null,
      reception_id: row?.reception_id ?? null,
      reception_reference: row?.reception_reference ?? null,
      received_at: row?.received_at ?? null,
    };
  });
  return {
    constats,
    pending: constats.filter((c) => c.constat === null).map((c) => c.equipment_id),
    a_confirmer: constats.filter((c) => c.constat === "A_CONFIRMER").map((c) => c.equipment_id),
    received: constats.filter((c) => c.constat === "RECU").length,
    total: constats.length,
  };
}

function kitSealIssues(manifest, lines, exclusions) {
  const issues = [];
  if (!manifest.kit_id) return issues;
  const kit = getDb().prepare("select statut_gestion from kits where id = ?").get(manifest.kit_id);
  if (!kit) issues.push("Kit introuvable.");
  else if (kit.statut_gestion !== "DISPONIBLE") issues.push(`Kit non disponible (${kit.statut_gestion}).`);
  const active = activeKitComponents(manifest.kit_id);
  const activeIds = new Set(active.map((a) => a.equipment_id));
  const included = lines.filter((l) => l.included);
  for (const line of included) {
    if (!activeIds.has(line.equipment_id)) issues.push(`${line.equipment_reference} n'est plus un composant actif du kit.`);
  }
  for (const a of active) {
    if (!included.some((l) => l.equipment_id === a.equipment_id)) issues.push(`${a.equipment_reference} n'est pas inclus dans le manifeste.`);
  }
  if (!included.length) issues.push("Aucune ligne incluse.");
  const pending = (exclusions || []).filter((e) => e.status === "EN_ATTENTE");
  if (pending.length) issues.push(`${pending.length} exclusion(s) en attente de décision.`);
  return issues;
}

function sealIssues(manifest, lines, exclusions) {
  const issues = [];
  if (!lines.some((l) => l.included)) issues.push("Aucune ligne incluse.");
  const pending = (exclusions || []).filter((e) => e.status === "EN_ATTENTE");
  if (pending.length) issues.push(`${pending.length} exclusion(s) en attente de décision.`);
  issues.push(...kitSealIssues(manifest, lines, exclusions));
  return issues;
}

/** Applique le constat à l'équipement et trace le mouvement. Un kit garde ses composants DANS_KIT. */
function applyConstatEffect({ manifest, equipmentId, constat, locationId, now, actorId, departureId, receivedAt, movementRef }) {
  if (constat === "RECU") {
    if (manifest.kit_id) {
      getDb().prepare("update equipments set presence = 'PRESENT', location_id = ?, updated_at = ? where id = ?").run(locationId, now, equipmentId);
    } else {
      getDb().prepare("update equipments set presence = 'PRESENT', statut_gestion = 'DISPONIBLE', location_id = ?, updated_at = ? where id = ?").run(locationId, now, equipmentId);
    }
    if (movementRef) {
      getDb().prepare(`insert into asset_movements (reference, type, equipment_id, to_location_id, manifest_id, departure_id, status, occurred_at, recorded_at, recorded_by, notes)
        values (?, 'RECEPTION', ?, ?, ?, ?, 'TERMINE', ?, ?, ?, ?)`).run(movementRef, equipmentId, locationId, manifest.id, departureId, receivedAt, now, actorId ?? null, manifest.kit_id ? "Réception de kit" : "Réception");
    }
  } else if (constat === "ABSENT") {
    getDb().prepare("update equipments set presence = 'NON_LOCALISE', updated_at = ? where id = ?").run(now, equipmentId);
  } else if (constat === "REFUSE") {
    getDb().prepare("update equipments set presence = 'PRESENT', updated_at = ? where id = ?").run(now, equipmentId);
  }
}

/** Recalcule le statut du manifeste et la disponibilité du kit à partir des derniers constats. */
function refreshReceptionState(manifestId, now, locationId) {
  const manifest = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  const state = receptionState(manifestId);
  const unresolved = state.pending.length + state.a_confirmer.length;
  if (unresolved === 0 && state.total > 0) {
    getDb().prepare("update manifests set status = 'RECEPTIONNE' where id = ? and status = 'EN_TRANSIT'").run(manifestId);
  } else {
    // Un constat A_CONFIRMER laisse le manifeste en transit : la confirmation est un nouvel événement.
    getDb().prepare("update manifests set status = 'EN_TRANSIT' where id = ? and status IN ('SCELLE','EN_TRANSIT')").run(manifestId);
  }
  if (manifest.kit_id) {
    const allRecu = state.total > 0 && state.constats.every((c) => c.constat === "RECU");
    if (allRecu) {
      getDb().prepare("update kits set statut_gestion = 'DISPONIBLE', presence = 'PRESENT', location_id = coalesce(?, location_id), updated_at = ? where id = ?").run(locationId ?? null, now, manifest.kit_id);
    }
  }
  return { state, manifest };
}

// ---------- Manifestes ----------

export function listManifests({ q = "", status, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (q) { const l = `%${String(q).toLowerCase()}%`; where.push("(lower(number) like ?)"); params.push(l); }
  if (status) { where.push("status = ?"); params.push(V.enum(status, MANIFEST_STATUSES, { label: "status" })); }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select m.*, o.name as origin_name, d.name as destination_name
    from manifests m left join locations o on o.id = m.origin_location_id left join locations d on d.id = m.destination_location_id
    ${w} order by m.id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from manifests ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getManifest(id) {
  const row = getDb().prepare(`select m.*, o.name as origin_name, d.name as destination_name
    from manifests m left join locations o on o.id = m.origin_location_id left join locations d on d.id = m.destination_location_id
    where m.id = ?`).get(id);
  if (!row) throw Errors.notFound("Manifeste introuvable.");
  const lines = getDb().prepare(`select ml.*, e.reference as equipment_reference, e.name as equipment_name, e.statut_gestion
    from manifest_lines ml join equipments e on e.id = ml.equipment_id where ml.manifest_id = ? order by ml.id`).all(id);
  const exclusions = getDb().prepare(`select me.*, e.reference as equipment_reference, e.name as equipment_name
    from manifest_exclusions me join equipments e on e.id = me.equipment_id where me.manifest_id = ? order by me.id`).all(id);
  const departure = getDb().prepare("select * from departures where manifest_id = ?").get(id);
  const receptions = getDb().prepare("select * from receptions where manifest_id = ? order by id").all(id);
  const state = receptionState(id);
  const issues = sealIssues(row, lines, exclusions);
  const out = {
    ...row, lines, exclusions, departure: departure || null, receptions,
    reception_state: state,
    seal_checks: { ok: issues.length === 0, issues },
  };
  if (row.kit_id) {
    try {
      out.kit = {
        id: row.kit_id,
        composition: kitComposition(row.kit_id),
        completeness: kitCompleteness(row.kit_id),
      };
    } catch { out.kit = null; }
  }
  return out;
}

export function createManifest(input, actorId) {
  const eqRaw = input?.equipment_id ?? input?.equipmentId;
  const kitRaw = input?.kit_id ?? input?.kitId;
  const hasEq = eqRaw !== undefined && eqRaw !== null && eqRaw !== "";
  const hasKit = kitRaw !== undefined && kitRaw !== null && kitRaw !== "";
  if (hasEq === hasKit) throw Errors.validation("Objet du manifeste : équipement XOR kit requis.");
  const equipmentId = hasEq ? V.int(eqRaw, { min: 1, label: "équipement" }) : null;
  const kitId = hasKit ? V.int(kitRaw, { min: 1, label: "kit" }) : null;
  if (equipmentId !== null) requireExists("equipments", equipmentId, "Équipement");
  if (kitId !== null) requireExists("kits", kitId, "Kit");
  const originId = input?.origin_location_id ?? input?.originLocationId;
  const origin = originId !== undefined && originId !== null && originId !== "" ? V.int(originId, { min: 1, label: "origine" }) : null;
  if (origin !== null) requireExists("locations", origin, "Origine");
  const destId = input?.destination_location_id ?? input?.destinationLocationId;
  if (destId === undefined || destId === null || destId === "") throw Errors.validation("Destination requise.");
  const dest = V.int(destId, { min: 1, label: "destination" });
  requireExists("locations", dest, "Destination");
  if (origin !== null && origin === dest) throw Errors.validation("Origine et destination identiques.");
  // availability
  if (equipmentId !== null) {
    const eq = getDb().prepare("select statut_gestion from equipments where id = ?").get(equipmentId);
    if (eq.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("OBJECT_NOT_AVAILABLE", "Équipement non disponible.");
  }
  if (kitId !== null) {
    const kit = getDb().prepare("select statut_gestion from kits where id = ?").get(kitId);
    if (kit.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("OBJECT_NOT_AVAILABLE", "Kit non disponible.");
    if (!activeKitComponents(kitId).length) throw Errors.ruleViolation("EMPTY_KIT", "Kit sans composant : manifeste impossible.");
  }
  const number = nextReference("MANIFEST");
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into manifests (number, equipment_id, kit_id, origin_location_id, destination_location_id, status, created_at, created_by)
        values (?, ?, ?, ?, ?, 'BROUILLON', ?, ?)`).run(number, equipmentId, kitId, origin, dest, now, actorId ?? null);
      const row = getDb().prepare("select * from manifests where number = ?").get(number);
      // auto line for equipment, snapshot of the real kit composition for a kit
      if (equipmentId !== null) {
        getDb().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?, ?, 1)").run(row.id, equipmentId);
      }
      if (kitId !== null) {
        for (const component of activeKitComponents(kitId)) {
          getDb().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?, ?, 1)").run(row.id, component.equipment_id);
        }
      }
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "create", entityType: "manifest", entityId: row.id, entityRef: row.number, after: { number, equipmentId, kitId, origin, dest } });
      return getManifest(row.id);
    });
  } catch (e) { mapDbError(e); throw e; }
  return created;
}

export function addManifestLine(manifestId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  if (m.status !== "BROUILLON") throw Errors.ruleViolation("MANIFEST_NOT_DRAFT", "Manifeste non modifiable.");
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  requireExists("equipments", equipmentId, "Équipement");
  if (m.kit_id) {
    const component = getDb().prepare("select 1 from kit_equipments where kit_id = ? and equipment_id = ? and detached_at is null").get(m.kit_id, equipmentId);
    if (!component) throw Errors.ruleViolation("NOT_KIT_COMPONENT", "Cet équipement n'est pas un composant actif du kit.");
  } else {
    const eq = getDb().prepare("select statut_gestion from equipments where id = ?").get(equipmentId);
    if (eq.statut_gestion !== "DISPONIBLE") throw Errors.ruleViolation("OBJECT_NOT_AVAILABLE", "Équipement non disponible.");
  }
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare("insert into manifest_lines (manifest_id, equipment_id, included) values (?, ?, 1)").run(manifestId, equipmentId);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "add_line", entityType: "manifest_line", entityId: equipmentId, entityRef: String(equipmentId), after: { manifestId, equipmentId } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getManifest(manifestId);
}

export function removeManifestLine(manifestId, lineId, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  if (m.status !== "BROUILLON") throw Errors.ruleViolation("MANIFEST_NOT_DRAFT", "Manifeste non modifiable.");
  const line = getDb().prepare("select * from manifest_lines where id = ? and manifest_id = ?").get(lineId, manifestId);
  if (!line) throw Errors.notFound("Ligne introuvable.");
  const now = nowIso();
  transaction(() => {
    getDb().prepare("delete from manifest_lines where id = ?").run(lineId);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "remove_line", entityType: "manifest_line", entityId: lineId, entityRef: String(lineId), before: { equipmentId: line.equipment_id } });
  });
  return getManifest(manifestId);
}

// ---------- Exclusions ----------

export function addExclusion(manifestId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  if (m.status !== "BROUILLON") throw Errors.ruleViolation("MANIFEST_NOT_DRAFT", "Manifeste non modifiable.");
  const equipmentId = V.int(input?.equipment_id ?? input?.equipmentId, { min: 1, label: "équipement" });
  requireExists("equipments", equipmentId, "Équipement");
  const reason = V.string(input?.reason, { min: 1, max: 400, label: "motif" });
  const ref = nextReference("EXCLUSION");
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare(`insert into manifest_exclusions (reference, manifest_id, equipment_id, reason, status, decided_by, decided_at)
        values (?, ?, ?, ?, 'EN_ATTENTE', ?, ?)`).run(ref, manifestId, equipmentId, reason, actorId ?? null, now);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "exclusion", entityType: "manifest_exclusion", entityId: equipmentId, entityRef: ref, after: { manifestId, equipmentId, reason } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getManifest(manifestId);
}

export function validateExclusion(manifestId, exclusionId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  if (m.status !== "BROUILLON") throw Errors.ruleViolation("MANIFEST_NOT_DRAFT", "Manifeste non modifiable.");
  const exc = getDb().prepare("select * from manifest_exclusions where id = ? and manifest_id = ?").get(exclusionId, manifestId);
  if (!exc) throw Errors.notFound("Exclusion introuvable.");
  if (exc.status !== "EN_ATTENTE") throw Errors.ruleViolation("EXCLUSION_DECIDED", "Exclusion déjà traitée.");
  const decision = V.enum(input?.decision ?? input?.status, ["VALIDEE", "REJETEE"], { label: "décision" });
  const now = nowIso();
  transaction(() => {
    getDb().prepare("update manifest_exclusions set status = ?, validated_by = ?, validated_at = ? where id = ?").run(decision, actorId ?? null, now, exclusionId);
    writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "validate_exclusion", entityType: "manifest_exclusion", entityId: exclusionId, entityRef: exc.reference, before: { status: "EN_ATTENTE" }, after: { status: decision } });
  });
  return getManifest(manifestId);
}

// ---------- Scellement ----------

export function sealManifest(manifestId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  const sealNumber = V.string(input?.seal_number ?? input?.sealNumber, { min: 1, max: 80, label: "numéro de scellé" });
  // idempotent: already sealed with same seal number
  if (m.status === "SCELLE") {
    if (m.seal_number === sealNumber) return getManifest(manifestId);
    throw Errors.conflict("Manifeste déjà scellé avec un autre numéro.");
  }
  if (m.status !== "BROUILLON") throw Errors.ruleViolation("MANIFEST_NOT_DRAFT", "Manifeste non scellable.");
  // preconditions
  const includedCount = getDb().prepare("select count(*) as n from manifest_lines where manifest_id = ? and included = 1").get(manifestId).n;
  if (includedCount < 1) throw Errors.ruleViolation("EMPTY_MANIFEST", "Manifeste vide.");
  const pending = getDb().prepare("select count(*) as n from manifest_exclusions where manifest_id = ? and status = 'EN_ATTENTE'").get(manifestId).n;
  if (pending > 0) throw Errors.ruleViolation("PENDING_EXCLUSION", "Exclusion en attente.");
  if (m.kit_id) {
    const lines = getDb().prepare(`select ml.*, e.reference as equipment_reference from manifest_lines ml join equipments e on e.id = ml.equipment_id where ml.manifest_id = ?`).all(manifestId);
    const exclusions = getDb().prepare("select * from manifest_exclusions where manifest_id = ?").all(manifestId);
    const issues = kitSealIssues(m, lines, exclusions);
    if (issues.length) throw Errors.ruleViolation("KIT_MANIFEST_NOT_SEALABLE", issues.join(" "));
  }
  const used = getDb().prepare("select count(*) as n from manifests where seal_number = ?").get(sealNumber).n;
  if (used > 0) throw Errors.ruleViolation("SEAL_ALREADY_USED", "Numéro de scellé déjà utilisé.");
  const now = nowIso();
  try {
    transaction(() => {
      const upd = getDb().prepare("update manifests set status = 'SCELLE', seal_number = ?, sealed_at = ?, sealed_by = ? where id = ? and status = 'BROUILLON'").run(sealNumber, now, actorId ?? null, manifestId);
      if (upd.changes === 0) throw Errors.conflict("Manifeste déjà traité.");
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "manifests", action: "seal", entityType: "manifest", entityId: manifestId, entityRef: m.number, before: { status: "BROUILLON" }, after: { status: "SCELLE", seal_number: sealNumber } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getManifest(manifestId);
}

// ---------- Départs ----------

export function declareDeparture(manifestId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  if (m.status !== "SCELLE") throw Errors.ruleViolation("MANIFEST_NOT_SEALED", "Manifeste non scellé.");
  const sealNumber = V.string(input?.seal_number ?? input?.sealNumber ?? m.seal_number, { min: 1, max: 80, label: "scellé" });
  if (sealNumber !== m.seal_number) throw Errors.ruleViolation("SEAL_MISMATCH", "Numéro de scellé incorrect.");
  const existing = getDb().prepare("select * from departures where manifest_id = ?").get(manifestId);
  if (existing) throw Errors.conflict("Départ déjà déclaré.");
  const departedAt = input?.departed_at ?? input?.departedAt ?? nowIso();
  if (departedAt < m.sealed_at) throw Errors.ruleViolation("INVALID_DATE", "Date de départ antérieure au scellement.");
  const ref = nextReference("DEPARTURE");
  const lines = getDb().prepare("select equipment_id from manifest_lines where manifest_id = ? and included = 1").all(manifestId);
  const equipIds = lines.map((l) => l.equipment_id);
  const mvRefs = equipIds.map(() => nextReference("MOVEMENT"));
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare(`insert into departures (reference, manifest_id, departed_at, declared_by, seal_number, status, created_at)
        values (?, ?, ?, ?, ?, 'A_DEPART', ?)`).run(ref, manifestId, departedAt, actorId ?? null, sealNumber, now);
      getDb().prepare("update manifests set status = 'EN_TRANSIT' where id = ?").run(manifestId);
      if (m.kit_id) {
        // Le kit est l'objet transporté : ses composants restent DANS_KIT (trigger T-02).
        getDb().prepare("update kits set statut_gestion = 'EN_TRANSIT', updated_at = ? where id = ?").run(now, m.kit_id);
      } else {
        for (const eid of equipIds) {
          getDb().prepare("update equipments set statut_gestion = 'EN_TRANSIT', updated_at = ? where id = ?").run(now, eid);
        }
      }
      equipIds.forEach((eid, i) => {
        const eq = getDb().prepare("select location_id from equipments where id = ?").get(eid);
        getDb().prepare(`insert into asset_movements (reference, type, equipment_id, from_location_id, to_location_id, manifest_id, departure_id, status, occurred_at, recorded_at, recorded_by, notes)
          values (?, 'TRANSFERT', ?, ?, ?, ?, (select id from departures where manifest_id = ?), 'EN_TRANSIT', ?, ?, ?, ?)`).run(
          mvRefs[i], eid, eq.location_id, m.destination_location_id, manifestId, manifestId, departedAt, now, actorId ?? null, "Départ physique");
      });
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "departures", action: "declare", entityType: "departure", entityId: manifestId, entityRef: ref, after: { manifestId, departedAt } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getManifest(manifestId);
}

// ---------- Réceptions ----------

export function recordReception(manifestId, input, actorId) {
  const m = getDb().prepare("select * from manifests where id = ?").get(manifestId);
  if (!m) throw Errors.notFound("Manifeste introuvable.");
  const parent = input?.parent_reception_id ?? input?.parentReceptionId;
  const parentId = parent !== undefined && parent !== null && parent !== "" ? V.int(parent, { min: 1, label: "réception parent" }) : null;
  if (m.status !== "EN_TRANSIT") throw Errors.ruleViolation("NO_DEPARTURE_OR_TRANSIT", "Manifeste non en transit.");
  const dep = getDb().prepare("select * from departures where manifest_id = ?").get(manifestId);
  if (!dep) throw Errors.ruleViolation("NO_DEPARTURE", "Aucun départ enregistré.");
  const type = V.enum(input?.type, RECEPTION_TYPES, { label: "type" });
  const receivedAt = input?.received_at ?? input?.receivedAt ?? nowIso();
  if (receivedAt < dep.departed_at) throw Errors.ruleViolation("INVALID_DATE", "Date de réception antérieure au départ.");
  const locationId = input?.location_id ?? input?.locationId;
  const loc = locationId !== undefined && locationId !== null && locationId !== "" ? V.int(locationId, { min: 1, label: "emplacement" }) : m.destination_location_id;
  if (loc !== null) requireExists("locations", loc, "Emplacement");
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const lines = Array.isArray(input?.lines) ? input.lines : [];
  if (!lines.length) throw Errors.validation("Lignes de réception requises.");
  // validate lines
  const included = getDb().prepare("select equipment_id from manifest_lines where manifest_id = ? and included = 1").all(manifestId).map((r) => r.equipment_id);
  const excludedIds = getDb().prepare("select equipment_id from manifest_exclusions where manifest_id = ? and status = 'VALIDEE'").all(manifestId).map((r) => r.equipment_id);
  const seen = new Set();
  for (const ln of lines) {
    const eid = V.int(ln.equipment_id ?? ln.equipmentId, { min: 1, label: "équipement" });
    if (!included.includes(eid)) throw Errors.ruleViolation("LINE_NOT_IN_MANIFEST", `Équipement ${eid} non prévu.`);
    if (excludedIds.includes(eid)) throw Errors.ruleViolation("LINE_EXCLUDED", `Équipement ${eid} exclu.`);
    if (seen.has(eid)) throw Errors.conflict("Doublon de constat.");
    seen.add(eid);
    if (!CONSTATS.includes(ln.constat)) throw Errors.validation("Constat invalide.");
  }
  const ref = nextReference("RECEPTION");
  const mvRefs = lines.filter((ln) => ln.constat === "RECU").map(() => nextReference("MOVEMENT"));
  const now = nowIso();
  try {
    transaction(() => {
      getDb().prepare(`insert into receptions (reference, manifest_id, departure_id, type, received_at, location_id, agent_id, comment, created_at, parent_reception_id)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ref, manifestId, dep.id, type, receivedAt, loc, actorId ?? null, comment, now, parentId);
      const rec = getDb().prepare("select * from receptions where reference = ?").get(ref);
      for (const ln of lines) {
        const eid = V.int(ln.equipment_id ?? ln.equipmentId, { min: 1 });
        const constat = ln.constat;
        const c = ln.comment !== undefined ? V.string(ln.comment, { max: 400, label: "commentaire" }) : "";
        getDb().prepare("insert into reception_lines (reception_id, equipment_id, constat, comment) values (?, ?, ?, ?)").run(rec.id, eid, constat, c);
      }
      // Effets par constat, puis recalcul du statut du manifeste et du kit.
      let mvIndex = 0;
      for (const ln of lines) {
        const eid = V.int(ln.equipment_id ?? ln.equipmentId, { min: 1 });
        const constat = ln.constat;
        applyConstatEffect({
          manifest: m, equipmentId: eid, constat, locationId: loc, now, actorId,
          departureId: dep.id, receivedAt, movementRef: constat === "RECU" ? mvRefs[mvIndex++] : null,
        });
      }
      refreshReceptionState(manifestId, now, loc);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "receptions", action: "record", entityType: "reception", entityId: rec.id, entityRef: ref, after: { manifestId, type, receivedAt } });
    });
  } catch (e) { mapDbError(e); throw e; }
  return getManifest(manifestId);
}

export function listDepartures({ page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const items = getDb().prepare("select * from departures order by id desc limit ? offset ?").all(lim, off);
  const total = getDb().prepare("select count(*) as n from departures").get().n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function listReceptions({ page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const items = getDb().prepare(`select r.*, m.number as manifest_number, m.kit_id,
      l.name as location_name,
      (select count(*) from reception_lines rl where rl.reception_id = r.id) as lines_count,
      (select r2.reference from receptions r2 where r2.id = r.parent_reception_id) as parent_reference
    from receptions r join manifests m on m.id = r.manifest_id left join locations l on l.id = r.location_id
    order by r.id desc limit ? offset ?`).all(lim, off);
  const total = getDb().prepare("select count(*) as n from receptions").get().n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

export function getReception(id) {
  const row = getDb().prepare(`select r.*, m.number as manifest_number, m.equipment_id as manifest_equipment_id, m.kit_id,
      l.name as location_name, u.display_name as agent_name,
      (select r2.reference from receptions r2 where r2.id = r.parent_reception_id) as parent_reference
    from receptions r join manifests m on m.id = r.manifest_id
    left join locations l on l.id = r.location_id
    left join users u on u.id = r.agent_id
    where r.id = ?`).get(id);
  if (!row) throw Errors.notFound("Réception introuvable.");
  const lines = getDb().prepare(`select rl.*, e.reference as equipment_reference, e.name as equipment_name,
      e.statut_gestion, e.presence,
      (select rl2.id from reception_lines rl2 join receptions r2 on r2.id = rl2.reception_id
        where r2.parent_reception_id = rl.reception_id and rl2.equipment_id = rl.equipment_id limit 1) as confirmation_line_id,
      (select r3.reference from reception_lines rl3 join receptions r3 on r3.id = rl3.reception_id
        where r3.parent_reception_id = rl.reception_id and rl3.equipment_id = rl.equipment_id limit 1) as confirmation_reference
    from reception_lines rl join equipments e on e.id = rl.equipment_id
    where rl.reception_id = ? order by rl.id`).all(id);
  const confirmations = getDb().prepare(`select r.id, r.reference, r.received_at, u.display_name as agent_name, rl.equipment_id, rl.constat, rl.comment
    from receptions r join reception_lines rl on rl.reception_id = r.id left join users u on u.id = r.agent_id
    where r.parent_reception_id = ? order by r.id`).all(id);
  return { ...row, lines, confirmations };
}

export function listReceptionLines({ manifestId, equipmentId, constat, pending, page = 1, limit = 50 } = {}) {
  const lim = Math.min(Math.max(1, limit), 200);
  const off = (Math.max(1, page) - 1) * lim;
  const where = []; const params = [];
  if (manifestId !== undefined && manifestId !== null && manifestId !== "") {
    where.push("r.manifest_id = ?"); params.push(V.int(manifestId, { min: 1, label: "manifeste" }));
  }
  if (equipmentId !== undefined && equipmentId !== null && equipmentId !== "") {
    where.push("rl.equipment_id = ?"); params.push(V.int(equipmentId, { min: 1, label: "équipement" }));
  }
  if (constat) { where.push("rl.constat = ?"); params.push(V.enum(constat, CONSTATS, { label: "constat" })); }
  const confirmationExists = `exists (select 1 from reception_lines rl2 join receptions r2 on r2.id = rl2.reception_id
      where r2.parent_reception_id = r.id and rl2.equipment_id = rl.equipment_id)`;
  if (pending === "1" || pending === 1 || pending === true) {
    where.push("rl.constat = 'A_CONFIRMER'");
    where.push(`not ${confirmationExists}`);
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const items = getDb().prepare(`select rl.*, r.reference as reception_reference, r.received_at, r.manifest_id,
      r.parent_reception_id, m.number as manifest_number, m.kit_id,
      e.reference as equipment_reference, e.name as equipment_name, e.statut_gestion, e.presence,
      l.name as location_name, u.display_name as agent_name,
      ${confirmationExists} as confirmed,
      (select r3.reference from reception_lines rl3 join receptions r3 on r3.id = rl3.reception_id
        where r3.parent_reception_id = r.id and rl3.equipment_id = rl.equipment_id limit 1) as confirmation_reference
    from reception_lines rl join receptions r on r.id = rl.reception_id
    join manifests m on m.id = r.manifest_id
    join equipments e on e.id = rl.equipment_id
    left join locations l on l.id = r.location_id
    left join users u on u.id = r.agent_id
    ${w} order by r.id desc, rl.id desc limit ? offset ?`).all(...params, lim, off);
  const total = getDb().prepare(`select count(*) as n from reception_lines rl join receptions r on r.id = rl.reception_id ${w}`).get(...params).n;
  return { items, page: Math.max(1, page), limit: lim, total };
}

const CONFIRM_CONSTATS = ["RECU", "ABSENT", "REFUSE"];

/** Confirmation d'un constat A_CONFIRMER : nouvel événement de réception, jamais une mise à jour. */
export function confirmReceptionLine(lineId, input, actorId) {
  const origin = getDb().prepare(`select rl.*, r.manifest_id, r.departure_id, r.location_id as reception_location_id,
      r.id as origin_reception_id, r.reference as origin_reference
    from reception_lines rl join receptions r on r.id = rl.reception_id where rl.id = ?`).get(lineId);
  if (!origin) throw Errors.notFound("Ligne de réception introuvable.");
  if (origin.constat !== "A_CONFIRMER") throw Errors.ruleViolation("NOT_A_CONFIRMER", "Ce constat n'est pas A_CONFIRMER.");
  const already = getDb().prepare(`select rl2.id from reception_lines rl2 join receptions r2 on r2.id = rl2.reception_id
    where r2.parent_reception_id = ? and rl2.equipment_id = ?`).get(origin.origin_reception_id, origin.equipment_id);
  if (already) throw Errors.conflict("Constat déjà confirmé.");
  const manifest = getDb().prepare("select * from manifests where id = ?").get(origin.manifest_id);
  if (!manifest) throw Errors.notFound("Manifeste introuvable.");
  if (manifest.status !== "EN_TRANSIT") throw Errors.ruleViolation("MANIFEST_NOT_IN_TRANSIT", "Manifeste non en transit : confirmation impossible.");
  const departure = getDb().prepare("select * from departures where id = ?").get(origin.departure_id);
  if (!departure) throw Errors.ruleViolation("NO_DEPARTURE", "Aucun départ enregistré.");
  const constat = V.enum(input?.constat ?? input?.confirmation, CONFIRM_CONSTATS, { label: "constat de confirmation" });
  const comment = input?.comment !== undefined ? V.string(input.comment, { max: 400, label: "commentaire" }) : "";
  const locationInput = input?.location_id ?? input?.locationId;
  const loc = locationInput !== undefined && locationInput !== null && locationInput !== ""
    ? V.int(locationInput, { min: 1, label: "emplacement" })
    : (origin.reception_location_id ?? manifest.destination_location_id);
  if (loc !== null) requireExists("locations", loc, "Emplacement");
  const type = constat === "RECU" ? "RECU" : (constat === "REFUSE" ? "REFUSE" : "RECU_AVEC_RESERVE");
  const receivedAt = nowIso();
  // T-09 exige un manifeste encore en transit ; la confirmation ne réécrit jamais l'événement initial.
  if (receivedAt < departure.departed_at) throw Errors.ruleViolation("INVALID_DATE", "Date de confirmation antérieure au départ.");
  const ref = nextReference("RECEPTION");
  const mvRef = constat === "RECU" ? nextReference("MOVEMENT") : null;
  const now = nowIso();
  let created;
  try {
    created = transaction(() => {
      getDb().prepare(`insert into receptions (reference, manifest_id, departure_id, type, received_at, location_id, agent_id, comment, created_at, parent_reception_id)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ref, manifest.id, departure.id, type, receivedAt, loc, actorId ?? null, comment, now, origin.origin_reception_id);
      const rec = getDb().prepare("select * from receptions where reference = ?").get(ref);
      getDb().prepare("insert into reception_lines (reception_id, equipment_id, constat, comment) values (?, ?, ?, ?)").run(rec.id, origin.equipment_id, constat, comment);
      applyConstatEffect({ manifest, equipmentId: origin.equipment_id, constat, locationId: loc, now, actorId, departureId: departure.id, receivedAt, movementRef: mvRef });
      refreshReceptionState(manifest.id, now, loc);
      writeAudit({ occurredAt: now, actorId: actorId ?? null, module: "receptions", action: "confirm", entityType: "reception_line", entityId: lineId, entityRef: ref, before: { constat: "A_CONFIRMER", reception: origin.origin_reference }, after: { constat, reception: ref } });
      return rec;
    });
  } catch (e) { mapDbError(e); throw e; }
  return { reception: getReception(created.id), manifest: getManifest(manifest.id) };
}