/**
 * Inventaire Atos Africa — moteur du bot « Récap ».
 *
 * Le bot est strictement adossé à la base : chaque phrase provient d'une
 * ligne de `items`, `movements` ou d'un agrégat SQL. Aucune donnée n'est
 * inventée ; si une information manque, le bot le dit.
 */

import { all, get, isoDaysFromNow, nowIso } from "./db.mjs";

export const STATUS = {
  EN_SERVICE: "En service",
  EN_STOCK: "En stock",
  EN_REPARATION: "En réparation",
  REFORME: "Réformé",
  PERDU: "Perdu",
};

export const CONDITION = { NEUF: "Neuf", BON: "Bon", USE: "Usé", HS: "Hors service" };

export const MOVE = {
  ENTREE: "Entrée",
  SORTIE: "Sortie",
  AJUSTEMENT: "Ajustement",
  TRANSFERT: "Transfert",
  CHANGEMENT_ETAT: "Changement d’état",
  MAINTENANCE: "Maintenance",
};

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

const ITEMS_SQL = `
  select i.*, c.name as category, l.name as location, l.city as city,
         coalesce((select sum(m.quantity_delta) from movements m
                   where m.item_id = i.id and m.quantity_delta > 0), 0) as received,
         coalesce((select -sum(m.quantity_delta) from movements m
                   where m.item_id = i.id and m.quantity_delta < 0), 0) as issued,
         case when i.condition = 'HS' then i.quantity else 0 end as defective
  from items i
  left join categories c on c.id = i.category_id
  left join locations l on l.id = i.location_id`;

export function dateFr(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function dateTimeFr(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${dateFr(iso)} à ${hh}:${mm}`;
}

export const fcfa = (n) => `${new Intl.NumberFormat("fr-FR").format(Number(n) || 0)} FCFA`;
export const numberFr = (n) => new Intl.NumberFormat("fr-FR").format(Number(n) || 0);

/** « 1 unité », « 3 unités », « 2 bobines » — sans inventer de pluriel irrégulier. */
export const unitLabel = (quantity, unit) =>
  `${numberFr(quantity)} ${unit}${Number(quantity) > 1 && !/s$/i.test(unit) ? "s" : ""}`;

export function getItem(id) {
  return get(`${ITEMS_SQL} where i.id = ?`, Number(id));
}

export function getItemByReference(reference) {
  return get(`${ITEMS_SQL} where lower(i.reference) = lower(?)`, String(reference ?? ""));
}

export function listItems(filters = {}) {
  const where = [];
  const params = [];
  if (filters.q) {
    where.push("(lower(i.name) like ? or lower(i.reference) like ? or lower(i.serial) like ? or lower(i.holder) like ?)");
    const like = `%${String(filters.q).toLowerCase()}%`;
    params.push(like, like, like, like);
  }
  if (filters.status) {
    where.push("i.status = ?");
    params.push(filters.status);
  }
  if (filters.categoryId) {
    where.push("i.category_id = ?");
    params.push(Number(filters.categoryId));
  }
  if (filters.locationId) {
    where.push("i.location_id = ?");
    params.push(Number(filters.locationId));
  }
  if (filters.kind) {
    where.push("i.kind = ?");
    params.push(filters.kind);
  }
  const sql = `${ITEMS_SQL}${where.length ? " where " + where.join(" and ") : ""} order by i.updated_at desc`;
  return all(sql, ...params);
}

/** Nomenclature d'un kit : composants et quantité par kit. */
export function kitComponents(kitId) {
  return all(
    `select kc.quantity as per_kit, i.id, i.reference, i.name, i.quantity as stock, i.min_quantity, i.unit
     from kit_components kc join items i on i.id = kc.component_id
     where kc.kit_id = ? order by i.reference`,
    Number(kitId),
  );
}

/** Kits dans lesquels un composant est utilisé. */
export function componentKits(componentId) {
  return all(
    `select i.id, i.reference, i.name, kc.quantity as per_kit
     from kit_components kc join items i on i.id = kc.kit_id
     where kc.component_id = ? order by i.reference`,
    Number(componentId),
  );
}

export function itemMovements(itemId, limit = 40) {
  return all("select * from movements where item_id = ? order by created_at desc, id desc limit ?", Number(itemId), limit);
}

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const STOP = new Set(["recap", "resume", "synthese", "bilan", "objet", "objets", "article", "des", "les", "une", "pour", "avec", "dans", "sur", "que", "qui", "quoi", "est", "sont", "fait", "faire", "mise", "mises", "jour", "jours", "plus"]);

export function findItems(query, limit = 5) {
  const words = norm(query)
    .replace(/[^a-z0-9-]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return [];
  return all(ITEMS_SQL)
    .map((row) => {
      const hay = norm(`${row.reference} ${row.name} ${row.category ?? ""} ${row.serial ?? ""}`);
      let score = 0;
      for (const w of words) {
        if (hay.includes(w)) score += 1;
        else if (w.length > 4 && hay.includes(w.replace(/s$/, ""))) score += 0.9;
      }
      if (norm(row.reference) === norm(query).trim()) score += 5;
      return { row, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
    .slice(0, limit)
    .map((x) => x.row);
}

function lastMovement(itemId) {
  return get("select * from movements where item_id = ? order by created_at desc, id desc limit 1", Number(itemId));
}

function movementLine(m, withItem = false) {
  const parts = [];
  parts.push(`${MOVE[m.type] ?? m.type}`);
  if (m.quantity_delta) parts.push(`${m.quantity_delta > 0 ? "+" : ""}${numberFr(m.quantity_delta)}`);
  if (m.type === "TRANSFERT" && m.to_location) parts.push(`vers ${m.to_location}`);
  if (m.status_after && m.status_after !== m.status_before) parts.push(`→ ${STATUS[m.status_after] ?? m.status_after}`);
  if (m.reason) parts.push(`« ${m.reason} »`);
  if (m.operator) parts.push(`par ${m.operator}`);
  const head = withItem ? `${m.item_reference} ${m.item_name} — ` : "";
  return `- ${dateTimeFr(m.created_at)} — ${head}${parts.join(" ")} (quantité après : ${numberFr(m.quantity_after)})`;
}

function itemAlerts(item) {
  const alerts = [];
  if (item.quantity === 0) alerts.push(`Rupture de stock (${unitLabel(0, item.unit)})`);
  else if (item.quantity <= item.min_quantity) alerts.push(`Stock au seuil : ${numberFr(item.quantity)} / seuil ${numberFr(item.min_quantity)}`);
  if (item.status === "REFORME") alerts.push("Objet réformé, à sortir de l’inventaire actif");
  if (item.status === "PERDU") alerts.push("Objet déclaré perdu");
  if (item.condition === "HS") alerts.push("État hors service");
  const last = lastMovement(item.id);
  if (!last) alerts.push("Aucun mouvement enregistré");
  else {
    const days = Math.floor((Date.now() - new Date(last.created_at).getTime()) / 86400000);
    if (days > 90) alerts.push(`Aucune mise à jour depuis ${days} jours`);
  }
  return alerts;
}

/** Récap détaillé d'un objet + de ses mises à jour. */
export function itemRecap(itemId, days = 30) {
  const item = getItem(itemId);
  if (!item) return { body: "Objet introuvable dans la base.", item: null };
  const since = isoDaysFromNow(-days);
  const recent = all(
    "select * from movements where item_id = ? and created_at >= ? order by created_at desc, id desc",
    item.id,
    since,
  );
  const total = get("select count(*) as n from movements where item_id = ?", item.id).n;
  const byType = all(
    "select type, count(*) as n from movements where item_id = ? and created_at >= ? group by type order by n desc",
    item.id,
    since,
  );
  const alerts = itemAlerts(item);

  const lines = [];
  lines.push(`**${item.reference} · ${item.name}**`);
  lines.push(
    `Statut : ${STATUS[item.status] ?? item.status} · État : ${CONDITION[item.condition] ?? item.condition} · Quantité : ${unitLabel(item.quantity, item.unit)} (seuil ${numberFr(item.min_quantity)})`,
  );
  lines.push(`Emplacement : ${item.location ?? "non renseigné"}${item.city ? ` (${item.city})` : ""}`);
  if (item.holder) lines.push(`Détenteur / affectation : ${item.holder}`);
  if (item.serial) lines.push(`Numéro de série : ${item.serial}`);
  if (item.purchase_price > 0 || item.supplier) {
    const value = item.purchase_price > 0 ? `Valeur d’achat : ${fcfa(item.purchase_price)}` : "Valeur d’achat non renseignée";
    lines.push(`${value}${item.supplier ? ` · Fournisseur : ${item.supplier}` : ""}`);
  }
  lines.push(`Créé le ${dateFr(item.created_at)} · Dernière mise à jour ${dateTimeFr(item.updated_at)}`);

  if (item.kind === "KIT") {
    const components = kitComponents(item.id);
    lines.push("");
    if (components.length) {
      lines.push(`**Composition (par kit) :** ${components.length} composant(s)`);
      for (const c of components) {
        const gap = c.stock === 0 ? " · rupture de stock de rechange" : c.stock <= c.min_quantity ? " · stock de rechange au seuil" : "";
        lines.push(`- ${c.per_kit} × ${c.reference} ${c.name} — stock de rechange : ${unitLabel(c.stock, c.unit)}${gap}`);
      }
    } else {
      lines.push("**Composition :** non renseignée pour ce kit.");
    }
  } else {
    const usedIn = componentKits(item.id);
    if (usedIn.length) {
      lines.push("");
      lines.push(`**Utilisé dans :** ${usedIn.map((k) => `${k.reference} (${k.per_kit} par kit)`).join(", ")}`);
    }
  }
  lines.push("");
  lines.push(
    `**Mises à jour sur ${days} jours :** ${recent.length}${byType.length ? ` (${byType.map((t) => `${MOVE[t.type] ?? t.type} ${t.n}`).join(", ")})` : ""} — ${total} au total.`,
  );
  if (recent.length) {
    lines.push("");
    for (const m of recent.slice(0, 8)) lines.push(movementLine(m));
  } else {
    lines.push("Aucun mouvement sur la période.");
  }
  lines.push("");
  lines.push(alerts.length ? `**Points d’attention :** ${alerts.join(" · ")}` : "**Points d’attention :** aucun.");
  return { body: lines.join("\n"), item };
}

/** Récap compact objet par objet. */
export function allItemsRecap() {
  const rows = listItems();
  if (!rows.length) return { body: "La base ne contient encore aucun objet.", count: 0 };
  const kits = rows.filter((r) => r.kind === "KIT").length;
  const lines = [
    `**Récap de l’inventaire — ${dateFr(nowIso())}**`,
    `${rows.length} objet(s) : ${kits} kit(s) et ${rows.length - kits} composant(s).`,
    "",
  ];
  let alerts = 0;
  for (const item of rows) {
    const a = itemAlerts(item);
    if (a.length) alerts += 1;
    const state = `${STATUS[item.status] ?? item.status}, ${unitLabel(item.quantity, item.unit)}`;
    lines.push(`- **${item.reference}** ${item.name} — ${state}${item.location ? ` · ${item.location}` : ""}${a.length ? ` · ⚠ ${a[0]}` : ""}`);
  }
  lines.push("");
  lines.push(`**Synthèse :** ${alerts} objet(s) avec au moins un point d’attention.`);
  return { body: lines.join("\n"), count: rows.length };
}

/** Récap de toutes les mises à jour d'une période. */
export function periodRecap(fromIso, toIso, label) {
  const movements = all(
    `select m.*, i.reference as item_reference, i.name as item_name
     from movements m join items i on i.id = m.item_id
     where m.created_at >= ? and m.created_at <= ?
     order by m.created_at desc, m.id desc`,
    fromIso,
    toIso,
  );
  const lines = [`**Récap des mises à jour — ${label}**`];
  if (!movements.length) {
    lines.push("Aucun mouvement enregistré sur cette période.");
    return { body: lines.join("\n"), movements };
  }
  const items = new Set(movements.map((m) => m.item_id));
  const operators = new Set(movements.map((m) => m.operator).filter(Boolean));
  const byType = new Map();
  for (const m of movements) byType.set(m.type, (byType.get(m.type) ?? 0) + 1);
  const delta = movements.reduce((s, m) => s + m.quantity_delta, 0);

  lines.push(
    `${movements.length} mouvement(s) sur ${items.size} objet(s)${operators.size ? `, par ${operators.size} opérateur(s)` : ""} · variation nette des quantités : ${delta > 0 ? "+" : ""}${numberFr(delta)}.`,
  );
  lines.push(
    `Répartition : ${[...byType.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${MOVE[t] ?? t} ${n}`).join(" · ")}.`,
  );
  lines.push("");
  lines.push("**Dernières mises à jour :**");
  for (const m of movements.slice(0, 10)) lines.push(movementLine(m, true));

  const touched = listItems().filter((i) => items.has(i.id));
  const flagged = touched.filter((i) => itemAlerts(i).length);
  if (flagged.length) {
    lines.push("");
    lines.push("**Points d’attention :**");
    for (const i of flagged.slice(0, 6)) lines.push(`- ${i.reference} ${i.name} — ${itemAlerts(i)[0]}`);
  }
  return { body: lines.join("\n"), movements };
}

export function alertsRecap() {
  const rows = listItems();
  const flagged = rows
    .map((i) => ({ item: i, alerts: itemAlerts(i) }))
    .filter((x) => x.alerts.length);
  if (!flagged.length) return { body: "**Aucune alerte** : tous les objets sont au-dessus de leur seuil et à jour." };
  const lines = [`**${flagged.length} objet(s) à surveiller**`, ""];
  for (const { item, alerts } of flagged) {
    lines.push(`- **${item.reference}** ${item.name} — ${unitLabel(item.quantity, item.unit)} · ${alerts.join(" · ")}`);
  }
  return { body: lines.join("\n") };
}

export function totalsRecap() {
  const row = get(`
    select count(*) as items,
           coalesce(sum(quantity), 0) as units,
           coalesce(sum(quantity * purchase_price), 0) as value,
           coalesce(sum(case when quantity = 0 then 1 else 0 end), 0) as out,
           coalesce(sum(case when quantity > 0 and quantity <= min_quantity then 1 else 0 end), 0) as low,
           coalesce(sum(case when condition = 'HS' then quantity else 0 end), 0) as defective
    from items`);
  const byStatus = all("select status, count(*) as n from items group by status order by n desc");
  const kinds = get(
    "select sum(case when kind = 'KIT' then 1 else 0 end) as kits, sum(case when kind = 'COMPOSANT' then 1 else 0 end) as components from items",
  );
  const lines = [`**Inventaire — ${dateFr(nowIso())}**`];
  lines.push(
    `${numberFr(row.items)} objet(s) dont ${numberFr(kinds.kits)} kit(s) et ${numberFr(kinds.components)} composant(s), ${numberFr(row.units)} unité(s), valeur d’achat ${fcfa(row.value)}.`,
  );
  lines.push(`Statuts : ${byStatus.map((s) => `${STATUS[s.status] ?? s.status} ${s.n}`).join(" · ")}.`);
  lines.push(`Alertes : ${numberFr(row.out)} rupture(s), ${numberFr(row.low)} au seuil.`);
  lines.push(
    `Défectueux (hors service) : ${numberFr(row.defective)} unité(s) · pièces restantes : ${numberFr(row.units - row.defective)}.`,
  );
  return { body: lines.join("\n") };
}

export function whereIs(query) {
  const found = findItems(query, 3);
  if (!found.length) return { body: `Aucun objet ne correspond à « ${query.trim()} » dans la base.` };
  const lines = [];
  for (const item of found) {
    lines.push(
      `**${item.reference}** ${item.name} — ${item.location ?? "emplacement non renseigné"}${item.city ? ` (${item.city})` : ""} · ${STATUS[item.status] ?? item.status} · ${unitLabel(item.quantity, item.unit)}${item.holder ? ` · détenu par ${item.holder}` : ""}`,
    );
  }
  return { body: lines.join("\n") };
}

const HELP = `Je travaille uniquement sur les données de votre inventaire.

**Consulter**
- « Combien de tableaux blancs me reste-t-il ? »
- « Récap de la semaine » · « Récap de KIT-0001 »
- « Quels articles sont épuisés ? » · « Total des défectueux »
- « Où est le capteur d’iris ? »

**Agir** (je propose, vous confirmez)
- « Ajoute un article Lampe de bureau, quantité 2 »
- « J’ai reçu 5 tableaux blancs » · « Sors 2 imprimantes »
- « Mets le stock de CMP-0007 à 12 »
- « Passe CMP-0006 en réparation » · « Renomme CMP-0007 en Tableau mural »`;

/* ---------------- Actions proposées par l’assistant ----------------
 *
 * Le bot ne modifie jamais la base tout seul : il prépare une action
 * (création, mouvement, modification de fiche) que l’utilisateur confirme.
 * L’exécution repasse par les contrôles du serveur (validation + journal).
 */

const ACTION_WORDS = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5,
  six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
};

const COMMAND_STOP = new Set([
  ...STOP,
  "ajoute", "ajouter", "ajoutez", "ajout", "cree", "creer", "creez", "enregistre", "enregistrer", "saisis", "saisir",
  "nouveau", "nouvel", "nouvelle", "modifie", "modifier", "change", "changer", "mets", "mettre", "met", "passe", "passer",
  "renomme", "renommer", "deplace", "deplacer", "transfere", "transferer", "retire", "retirer", "sors", "sortir",
  "attribue", "attribuer", "recu", "recois", "reception", "receptionne", "livre", "livree", "livraison", "approvisionne",
  "approvisionnement", "stock", "quantite", "qte", "nombre", "combien", "reste", "restent", "disponible", "disponibles",
  "prix", "unitaire", "seuil", "categorie", "emplacement", "site", "lieu", "entrepot", "vers", "dans", "pour", "avec", "sur",
  "aux", "au", "et", "est", "sont", "en", "le", "la", "les", "du", "des", "une", "l",
]);

function resolveMention(text) {
  const ref = String(text).match(/\b([A-Za-z]{2,5}-\d{2,6})\b/);
  if (ref) {
    const direct = getItemByReference(ref[1]);
    if (direct) return direct;
  }
  const words = norm(text)
    .replace(/[^a-z0-9-]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 2 && !COMMAND_STOP.has(w));
  if (!words.length) return null;
  const found = findItems(words.join(" "), 3);
  return found.length ? found[0] : null;
}

/** Premier nombre du texte, en ignorant les références (CMP-0007). */
function actionQuantity(text) {
  const clean = String(text).replace(/\b[A-Za-z]{2,5}-\d{2,6}\b/g, " ");
  const digits = clean.match(/(\d{1,6})/);
  if (digits) return Number(digits[1]);
  const words = norm(clean).match(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)\b/);
  return words ? ACTION_WORDS[words[1]] : null;
}

const escapeLiteral = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stripLiteral = (text, literal) => text.replace(new RegExp(escapeLiteral(literal), "gi"), " ");

function findCategory(text) {
  const t = norm(text);
  return all("select * from categories").find((c) => t.includes(norm(c.name))) ?? null;
}

function findLocation(text) {
  const t = norm(text);
  return all("select * from locations").find((l) => t.includes(norm(l.name))) ?? null;
}

function unknownItem(query) {
  return {
    intent: "ACTION_ERROR",
    body: `Aucun article ne correspond à « ${String(query).trim()} ». Créez-le d’abord : « ajoute un article … ».`,
  };
}

function proposeCreate(text) {
  if (!/\b(ajoute[rz]?|cr[ée]e[rz]?|enregistre[rz]?|saisi[rs])\b/i.test(text)) return null;
  const keyword = text.match(/\b(?:article|objet|item|produit)\b\s*(?:nomm[ée]e?s?)?\s*:?\s*(.+)$/i);
  if (!keyword) return null;

  let raw = keyword[1];
  const qtyMatch = raw.match(/(?:quantit[ée]|qte|nombre)\s*(?:de\s*)?(\d{1,6})/i);
  const quantity = qtyMatch ? Number(qtyMatch[1]) : 0;
  const priceMatch = raw.match(/prix(?:\s*unitaire)?\s*(?:de\s*)?:?\s*(\d{1,7})/i);
  const price = priceMatch ? Number(priceMatch[1]) : 0;
  const category = findCategory(raw);
  const location = findLocation(raw);

  let name = raw
    .replace(/(?:quantit[ée]|qte|nombre)\s*(?:de\s*)?\d{1,6}/gi, " ")
    .replace(/prix(?:\s*unitaire)?\s*(?:de\s*)?:?\s*\d{1,7}/gi, " ")
    .replace(/\b(?:cat[ée]gorie|rayon|emplacement|site|lieu)\b\s*:?/gi, " ");
  if (category) name = stripLiteral(name, category.name);
  if (location) name = stripLiteral(name, location.name);
  name = name.replace(/\s+/g, " ").replace(/^[\s:,.\-–]+|[\s:,.\-–]+$/g, "").trim();

  if (name.length < 2) {
    return {
      intent: "ACTION_ERROR",
      body: "Précisez le nom de l’article. Exemple : « ajoute un article Imprimante laser, quantité 2 ». ",
    };
  }
  name = name.charAt(0).toUpperCase() + name.slice(1);
  const kind = /\bkit\b/i.test(name) ? "KIT" : "COMPOSANT";
  const unit = kind === "KIT" ? "kit" : "unité";

  const lines = [`**${name}**`, `Quantité : ${unitLabel(quantity, unit)}`];
  if (category) lines.push(`Catégorie : ${category.name}`);
  if (location) lines.push(`Emplacement : ${location.name}`);
  if (price) lines.push(`Prix unitaire : ${fcfa(price)}`);

  return {
    intent: "ACTION_CREATE",
    body: "Je peux créer cet article. Vérifiez les informations puis confirmez :",
    action: {
      kind: "CREATE_ITEM",
      title: "Créer l’article",
      lines,
      payload: {
        name,
        kind,
        quantity,
        unit,
        minQuantity: 0,
        purchasePrice: price,
        categoryId: category?.id ?? null,
        locationId: location?.id ?? null,
      },
    },
  };
}

function updateProposal(item, payload, title, lines) {
  return {
    intent: "ACTION_UPDATE",
    body: "Je peux modifier cette fiche. Vérifiez puis confirmez :",
    action: { kind: "UPDATE_ITEM", itemId: item.id, title, lines, payload },
  };
}

function proposeUpdate(text) {
  const rename = text.match(/\b(?:renomme[rz]?|renommer|change[rz]? le nom de|modifie[rz]? le nom de)\b\s*(.+?)\s+(?:en|par)\s+(.+)$/i);
  if (rename) {
    const item = resolveMention(rename[1]);
    const newName = rename[2].replace(/\s+/g, " ").trim();
    if (!item) return unknownItem(rename[1]);
    if (newName.length < 2) return { intent: "ACTION_ERROR", body: "Indiquez le nouveau nom après « en »." };
    return updateProposal(item, { name: newName }, "Renommer l’article", [
      `**${item.reference}** ${item.name}`,
      `Nouveau nom : ${newName}`,
    ]);
  }

  const move = text.match(/\b(?:d[ée]place[rz]?|transf[èe]re[rz]?|change[rz]? l['’]?emplacement de)\b\s*(.+?)\s+(?:vers|a|à|dans|sur)\s+(.+)$/i);
  if (move) {
    const item = resolveMention(move[1]);
    if (!item) return unknownItem(move[1]);
    const location = findLocation(move[2]);
    if (!location) {
      const known = all("select name from locations").map((l) => l.name).join(", ");
      return { intent: "ACTION_ERROR", body: `Emplacement inconnu : « ${move[2].trim()} ». Emplacements disponibles : ${known}.` };
    }
    return updateProposal(item, { locationId: location.id }, "Déplacer l’article", [
      `**${item.reference}** ${item.name}`,
      `De : ${item.location ?? "non affecté"}`,
      `Vers : ${location.name}`,
    ]);
  }

  const state = text.match(/\b(?:passe[rz]?|mets?|met|signale[rz]?|d[ée]clare[rz]?|remets?|remettre)\b\s*(.+?)\s+(?:en|comme)\s+([^,.;]+)$/i);
  if (state) {
    const item = resolveMention(state[1]);
    if (!item) return unknownItem(state[1]);
    const label = norm(state[2]);
    const patch = {};
    let summary = "";
    if (/hors service|panne|defectueux|\bhs\b/.test(label)) {
      patch.condition = "HS";
      summary = "État : hors service (compté comme défectueux)";
    } else if (/reparation/.test(label)) {
      patch.status = "EN_REPARATION";
      summary = "Statut : en réparation";
    } else if (/stock/.test(label)) {
      patch.status = "EN_STOCK";
      summary = "Statut : en stock";
    } else if (/service|bon etat|repare/.test(label)) {
      patch.condition = "BON";
      patch.status = "EN_SERVICE";
      summary = "État : bon · Statut : en service";
    } else if (/reforme/.test(label)) {
      patch.status = "REFORME";
      summary = "Statut : réformé";
    } else if (/perdu/.test(label)) {
      patch.status = "PERDU";
      summary = "Statut : perdu";
    } else {
      return null;
    }
    return updateProposal(item, patch, "Changer l’état", [`**${item.reference}** ${item.name}`, summary]);
  }

  const price = text.match(/\bprix(?:\s*unitaire)?\s+(?:de\s+|du\s+)?(.+?)\s+(?:a|à|:|=)\s*(\d{1,7})/i);
  if (price) {
    const item = resolveMention(price[1]);
    if (!item) return unknownItem(price[1]);
    return updateProposal(item, { purchasePrice: Number(price[2]) }, "Mettre à jour le prix", [
      `**${item.reference}** ${item.name}`,
      `Prix unitaire : ${fcfa(Number(price[2]))}`,
    ]);
  }

  const threshold = text.match(/\bseuil(?:\s*d['’]?alerte)?\s+(?:de\s+|du\s+|pour\s+)?(.+?)\s+(?:a|à|:|=)\s*(\d{1,6})/i);
  if (threshold) {
    const item = resolveMention(threshold[1]);
    if (!item) return unknownItem(threshold[1]);
    return updateProposal(item, { minQuantity: Number(threshold[2]) }, "Modifier le seuil d’alerte", [
      `**${item.reference}** ${item.name}`,
      `Seuil : ${numberFr(threshold[2])}`,
    ]);
  }

  return null;
}

function proposeMovement(text) {
  const t = norm(text);
  const adjust = /\b(stock|quantite|qte|nombre)\b/.test(t) && /\b(mets?|ajuste[rz]?|corrige[rz]?|ram[eè]ne[rz]?|passe[rz]?)\b/.test(t);
  const out = /\b(sors|sortie|sorti|retire[rz]?|retrait|attribue[rz]?|distribue[rz]?|consomme[rz]?|utilise[rz]?|enleve[rz]?)\b/.test(t);
  const inn = /\b(recu|recois|reception|receptionne[rz]?|livre[rz]?|livraison|approvisionne[rz]?|ajoute[rz]?|ajout|entree)\b/.test(t);
  if (!adjust && !out && !inn) return null;

  const item = resolveMention(text);
  if (!item) return null;
  const quantity = actionQuantity(text);
  if (!quantity || quantity <= 0) {
    return {
      intent: "ACTION_ERROR",
      body: `Précisez la quantité pour ${item.name}. Exemple : « ajoute 5 ${item.unit}s » ou « sors 2 ${item.unit}s ».`,
    };
  }

  let type;
  if (adjust) type = "AJUSTEMENT";
  else if (out) type = "SORTIE";
  else type = "ENTREE";

  if (type === "SORTIE" && quantity > item.quantity) {
    return {
      intent: "ACTION_ERROR",
      body: `Stock insuffisant : ${unitLabel(item.quantity, item.unit)} de ${item.name} disponible(s).`,
    };
  }

  const after = type === "AJUSTEMENT" ? quantity : type === "SORTIE" ? item.quantity - quantity : item.quantity + quantity;
  const lines = [`**${item.reference} · ${item.name}**`, `Stock actuel : ${unitLabel(item.quantity, item.unit)}`];
  if (type === "AJUSTEMENT") lines.push(`Quantité constatée : ${unitLabel(quantity, item.unit)}`);
  if (type === "SORTIE") lines.push(`Sortie : −${unitLabel(quantity, item.unit)}`);
  if (type === "ENTREE") lines.push(`Entrée : +${unitLabel(quantity, item.unit)}`);
  lines.push(`Après : ${unitLabel(Math.max(0, after), item.unit)}`);

  return {
    intent: "ACTION_MOVEMENT",
    itemId: item.id,
    body: "Je prépare ce mouvement. Vérifiez puis confirmez :",
    action: {
      kind: "MOVEMENT",
      itemId: item.id,
      title: "Enregistrer le mouvement",
      lines,
      payload: { type, quantity, reason: text.slice(0, 400), operator: "" },
    },
  };
}

function proposeAction(text) {
  return proposeCreate(text) ?? proposeUpdate(text) ?? proposeMovement(text);
}

function stockAnswer(item) {
  const remaining = Math.max(0, item.quantity - (item.defective ?? 0));
  return [
    `Il reste **${unitLabel(remaining, item.unit)}** (${item.name}).`,
    `Reçu : ${numberFr(item.received)} · Sortis : ${numberFr(item.issued)} · Défectueux : ${numberFr(item.defective)}.`,
    item.location ? `Emplacement : ${item.location}.` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function defectiveRecap() {
  const rows = listItems().filter((i) => Number(i.defective) > 0 || i.condition === "HS");
  if (!rows.length) return { body: "**Aucun article défectueux** : tout le parc est en état de service." };
  const total = rows.reduce((sum, i) => sum + Number(i.defective), 0);
  const lines = [`**${rows.length} article(s) défectueux**`, ""];
  for (const item of rows) {
    lines.push(
      `- **${item.reference}** ${item.name} — ${unitLabel(item.defective, item.unit)} hors service · ${item.location ?? "sans emplacement"}`,
    );
  }
  lines.push("", `Total : ${numberFr(total)} unité(s) défectueuse(s).`);
  return { body: lines.join("\n") };
}

function detectPeriod(text) {
  const t = norm(text);
  const months = t.match(/(\d+)\s*mois/);
  if (months) {
    const n = Math.min(120, Math.max(1, Number(months[1])));
    return { from: isoDaysFromNow(-n * 30), label: `${n * 30} derniers jours` };
  }
  const days = t.match(/(\d+)\s*jours?\b/);
  if (days) {
    const n = Math.min(3650, Math.max(1, Number(days[1])));
    return { from: isoDaysFromNow(-n), label: n === 1 ? "aujourd’hui" : `${n} derniers jours` };
  }
  if (/aujourd|today/.test(t)) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return { from: start.toISOString(), label: "aujourd’hui" };
  }
  if (/hier/.test(t)) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 1);
    const end = new Date(start);
    end.setHours(23, 59, 59, 999);
    return { from: start.toISOString(), to: end.toISOString(), label: "hier" };
  }
  if (/semaine/.test(t)) return { from: isoDaysFromNow(-7), label: "7 derniers jours" };
  if (/mois/.test(t)) return { from: isoDaysFromNow(-30), label: "30 derniers jours" };
  if (/annee|année|year/.test(t)) return { from: isoDaysFromNow(-365), label: "12 derniers mois" };
  return { from: isoDaysFromNow(-30), label: "30 derniers jours" };
}

/**
 * Réponse du bot à un message libre.
 * @returns {{intent: string, body: string, itemId?: number|null}}
 */
export function answer(message) {
  const text = String(message ?? "").trim();
  if (!text) return { intent: "HELP", body: HELP };
  const t = norm(text);

  if (/^(bonjour|salut|hello|bonsoir)\b/.test(t) && t.length < 25) {
    return { intent: "GREETING", body: `Bonjour. Je peux consulter votre inventaire et préparer des ajouts ou des modifications.\n\n${HELP}` };
  }
  if (/^(ca va|comment (vas|va)[- ]?tu|comment ca va|tu vas bien)/.test(t)) {
    return { intent: "SMALLTALK", body: `Très bien, merci. Je suis prêt : je peux consulter le stock et préparer un ajout ou une modification.\n\n${HELP}` };
  }
  if (/^(merci|super|parfait|nickel|top)\b/.test(t)) {
    return { intent: "SMALLTALK", body: "Avec plaisir. Que puis-je faire pour l’inventaire ?" };
  }
  if (/^(au revoir|a bientot|bye|a plus)\b/.test(t)) {
    return { intent: "SMALLTALK", body: "À bientôt. Vos données restent dans la base locale." };
  }
  if (/^(aide|help|comment|que (peux|sais)-tu)/.test(t)) return { intent: "HELP", body: HELP };

  const proposal = proposeAction(text);
  if (proposal) return proposal;

  if (/(combien|reste|restent|disponible)/.test(t) && !/(valeur|total|inventaire|alerte|seuil|rupture)/.test(t)) {
    const item = resolveMention(text);
    if (item) return { intent: "STOCK", itemId: item.id, body: stockAnswer(item) };
  }
  if (/(defectueux|hors service)/.test(t)) {
    return { intent: "DEFECTIVE", body: defectiveRecap().body };
  }

  if (/(alerte|seuil|rupture|stock faible|manque|surveiller|epuise|hors service|\bhs\b)/.test(t)) {
    return { intent: "ALERTS", body: alertsRecap().body };
  }
  if (/(valeur|combien|total|chiffre|valorisation)/.test(t)) {
    return { intent: "TOTALS", body: totalsRecap().body };
  }
  if (/(ou (est|se trouve)|emplacement|localisation|dans quel)/.test(t)) {
    return { intent: "LOCATE", body: whereIs(text).body };
  }
  if (/(recap|resume|synthese|bilan)/.test(t) && /(tout|tous|global|inventaire|objets)/.test(t)) {
    return { intent: "GLOBAL", body: allItemsRecap().body };
  }

  const wantsRecap = /(recap|resume|synthese|bilan|historique|mise[s]? a jour|mouvement|change|activite|quoi de neuf|journal)/.test(t);
  if (wantsRecap) {
    const reference = (text.match(/\b([A-Za-z]{2,4}-\d{2,6})\b/) ?? [])[1];
    const direct = reference ? getItemByReference(reference) : null;
    if (reference && !direct) {
      return { intent: "NOT_FOUND", body: `Aucun objet ne porte la référence ${reference} dans la base.` };
    }
    if (direct && /(recap|historique|resume)/.test(t)) {
      return { intent: "ITEM", itemId: direct.id, body: itemRecap(direct.id).body };
    }
    const found = findItems(text);
    if (found.length === 1 && /(recap|historique|resume)/.test(t)) {
      return { intent: "ITEM", itemId: found[0].id, body: itemRecap(found[0].id).body };
    }
    if (found.length > 1 && !/(semaine|mois|jour|annee|periode|global)/.test(t)) {
      const lines = ["Plusieurs objets correspondent. Précisez la référence :", ""];
      for (const item of found) lines.push(`- **${item.reference}** ${item.name}`);
      return { intent: "DISAMBIGUATE", body: lines.join("\n") };
    }
    const mentionsPeriod = /(semaine|mois|jour|annee|periode|global|mise[s]? a jour|mouvement|change|activite|journal|quoi de neuf)/.test(t);
    if (!found.length && !mentionsPeriod) {
      return {
        intent: "NOT_FOUND",
        body: `Aucun objet ne correspond à « ${text} ».\nPrécisez une référence (ex. « récap de INF-0001 ») ou demandez « récap de la semaine ».`,
      };
    }
    const period = detectPeriod(text);
    return { intent: "PERIOD", body: periodRecap(period.from, period.to ?? nowIso(), period.label).body };
  }

  if (/(cherche|trouve|montre|liste)/.test(t)) {
    const found = findItems(text, 8);
    if (!found.length) return { intent: "SEARCH", body: `Aucun objet ne correspond à « ${text} ».` };
    return {
      intent: "SEARCH",
      body: found
        .map((i) => `- **${i.reference}** ${i.name} — ${numberFr(i.quantity)} ${i.unit} · ${i.location ?? "sans emplacement"}`)
        .join("\n"),
    };
  }

  const found = findItems(text, 3);
  if (found.length === 1) return { intent: "ITEM", itemId: found[0].id, body: itemRecap(found[0].id).body };
  if (found.length > 1) {
    return {
      intent: "SEARCH",
      body: `J’ai trouvé ${found.length} objets :\n${found.map((i) => `- **${i.reference}** ${i.name}`).join("\n")}\n\nDemandez « récap de <référence> » pour le détail.`,
    };
  }

  return { intent: "HELP", body: `Je n’ai pas trouvé d’objet correspondant à « ${text} ».\n\n${HELP}` };
}
