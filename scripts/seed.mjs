/**
 * Inventaire Atos Africa — jeu de démonstration ANID.
 *
 * Contenu fondé sur les publications officielles du projet e-ID Togo :
 * l'ANID (Agence Nationale d'Identification) pilote le projet, mis en œuvre
 * par le consortium Atos–IDEMIA ; les kits d'identification biométrique
 * déployés sur les sites d'enregistrement sont composés d'un ordinateur,
 * d'un lecteur d'empreintes digitales, d'un capteur d'iris, d'une imprimante
 * avec scanner, de trépieds, de lumières et de tableaux blancs.
 *
 * Les quantités, références, emplacements et mouvements ci-dessous sont des
 * **données de démonstration**, à remplacer par l'inventaire réel.
 *
 * Rejouable : `npm run seed` (ou `node scripts/seed.mjs`).
 */

import { all, get, run } from "../src/db.mjs";

const CATEGORIES = ["Kits biométriques", "Informatique", "Biométrie", "Impression", "Logistique"];

const LOCATIONS = [
  { name: "Entrepôt central", city: "Lomé" },
  { name: "Site d’enrôlement — Aného", city: "Aného" },
  { name: "Atelier technique", city: "Lomé" },
];

const OPERATORS = [
  { name: "Ama Kossi", role: "Magasinière" },
  { name: "Koffi Adjo", role: "Technicien" },
  { name: "Équipe déploiement", role: "Terrain" },
];

/** Un kit est une nomenclature : `components` décrit ce qu'il contient. */
const COMPONENTS = [
  {
    reference: "CMP-0001",
    name: "Ordinateur portable",
    category: "Informatique",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 485000,
    movements: [
      { type: "ENTREE", qty: 6, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0002",
    name: "Lecteur d’empreintes digitales",
    category: "Biométrie",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 180000,
    movements: [
      { type: "ENTREE", qty: 6, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0003",
    name: "Capteur d’iris",
    category: "Biométrie",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 220000,
    movements: [
      { type: "ENTREE", qty: 5, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0004",
    name: "Imprimante avec scanner",
    category: "Impression",
    location: "Entrepôt central",
    min: 1,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 320000,
    movements: [
      { type: "ENTREE", qty: 5, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0005",
    name: "Trépied photo",
    category: "Logistique",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 45000,
    movements: [
      { type: "ENTREE", qty: 8, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0006",
    name: "Lumière de prise de vue",
    category: "Logistique",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 65000,
    movements: [
      { type: "ENTREE", qty: 8, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "CMP-0007",
    name: "Tableau blanc",
    category: "Logistique",
    location: "Entrepôt central",
    min: 2,
    condition: "NEUF",
    supplier: "Fournisseur Atos",
    price: 25000,
    movements: [
      { type: "ENTREE", qty: 8, daysAgo: 30, reason: "Réception pour les kits d’enrôlement", operator: "Ama Kossi" },
      { type: "SORTIE", qty: 5, daysAgo: 21, reason: "Montage des kits d’identification", operator: "Koffi Adjo" },
    ],
  },
];

const KITS = [
  {
    reference: "KIT-0001",
    name: "Kit d’identification biométrique — site d’Aného",
    category: "Kits biométriques",
    location: "Site d’enrôlement — Aného",
    unit: "kit",
    min: 0,
    condition: "BON",
    supplier: "Consortium Atos–IDEMIA",
    price: 0,
    components: COMPONENTS.map((c) => ({ reference: c.reference, quantity: 1 })),
    movements: [
      { type: "ENTREE", qty: 4, daysAgo: 22, reason: "Réception des 4 kits du site d’enrôlement", operator: "Ama Kossi" },
      { type: "TRANSFERT", to: "Site d’enrôlement — Aného", daysAgo: 20, reason: "Déploiement sur le site d’enrôlement", operator: "Équipe déploiement" },
      { type: "MAINTENANCE", daysAgo: 6, reason: "Contrôle du lecteur d’empreintes et du capteur d’iris", operator: "Koffi Adjo" },
    ],
  },
  {
    reference: "KIT-0002",
    name: "Kit d’identification biométrique — secours",
    category: "Kits biométriques",
    location: "Entrepôt central",
    unit: "kit",
    min: 0,
    condition: "NEUF",
    supplier: "Consortium Atos–IDEMIA",
    price: 0,
    components: COMPONENTS.map((c) => ({ reference: c.reference, quantity: 1 })),
    movements: [
      { type: "ENTREE", qty: 1, daysAgo: 24, reason: "Réception du kit de secours", operator: "Ama Kossi" },
    ],
  },
];

const iso = (daysAgo, hour = 9) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hour, 12, 0, 0);
  return d.toISOString();
};

function resetAll() {
  run("delete from bot_messages");
  run("delete from recaps");
  run("delete from kit_components");
  run("delete from movements");
  run("delete from items");
  run("delete from operators");
  run("delete from locations");
  run("delete from categories");
}

function insertItem(item, { kind, categoryId, locationId }) {
  const movements = [...item.movements].sort((a, b) => b.daysAgo - a.daysAgo);
  const createdAt = iso(movements[0].daysAgo + 1, 8);

  run(
    `insert into items (reference, name, kind, category_id, location_id, quantity, min_quantity, unit, serial,
      status, condition, holder, supplier, purchase_date, purchase_price, notes, created_at, updated_at)
     values (?, ?, ?, ?, ?, 0, ?, ?, ?, 'EN_SERVICE', ?, '', ?, ?, ?, '', ?, ?)`,
    item.reference,
    item.name,
    kind,
    categoryId,
    locationId,
    item.min,
    item.unit ?? "unité",
    item.serial ?? "",
    item.condition,
    item.supplier,
    item.purchasedDaysAgo ? iso(item.purchasedDaysAgo, 8).slice(0, 10) : null,
    item.price,
    createdAt,
    createdAt,
  );

  const id = get("select id from items where reference = ?", item.reference).id;
  let quantity = 0;
  let status = "EN_SERVICE";
  let location = item.location;
  let lastDate = createdAt;

  for (const m of movements) {
    const before = quantity;
    const beforeStatus = status;
    let delta = 0;

    if (m.type === "ENTREE") {
      delta = m.qty;
      quantity += m.qty;
    } else if (m.type === "SORTIE") {
      delta = -m.qty;
      quantity -= m.qty;
    } else if (m.type === "AJUSTEMENT") {
      delta = m.set - quantity;
      quantity = m.set;
    } else if (m.type === "CHANGEMENT_ETAT" || m.type === "MAINTENANCE") {
      if (m.status) status = m.status;
    } else if (m.type === "TRANSFERT") {
      location = m.to;
    }
    if (quantity < 0) throw new Error(`Stock négatif pour ${item.reference} au mouvement ${m.type}`);

    const at = iso(m.daysAgo, 9 + (m.daysAgo % 6));
    lastDate = at;
    run(
      `insert into movements (item_id, type, quantity_delta, quantity_after, from_location, to_location,
        status_before, status_after, reason, operator, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      m.type,
      delta,
      quantity,
      m.type === "TRANSFERT" ? item.location : "",
      m.type === "TRANSFERT" ? m.to : "",
      beforeStatus,
      status,
      m.reason ?? "",
      m.operator ?? "",
      at,
    );
    if (before !== quantity) run("update items set quantity = ? where id = ?", quantity, id);
  }

  run(
    "update items set quantity = ?, status = ?, location_id = ?, updated_at = ? where id = ?",
    quantity,
    status,
    locationId,
    lastDate,
    id,
  );
  return id;
}

export function seedDemo() {
  resetAll();

  const categoryId = new Map();
  for (const name of CATEGORIES) {
    run("insert into categories (name) values (?)", name);
    categoryId.set(name, get("select id from categories where name = ?", name).id);
  }
  const locationId = new Map();
  for (const loc of LOCATIONS) {
    run("insert into locations (name, city) values (?, ?)", loc.name, loc.city);
    locationId.set(loc.name, get("select id from locations where name = ?", loc.name).id);
  }
  for (const op of OPERATORS) run("insert into operators (name, role) values (?, ?)", op.name, op.role);

  const ids = new Map();
  for (const component of COMPONENTS) {
    ids.set(
      component.reference,
      insertItem(component, {
        kind: "COMPOSANT",
        categoryId: categoryId.get(component.category),
        locationId: locationId.get(component.location),
      }),
    );
  }
  for (const kit of KITS) {
    const kitId = insertItem(kit, {
      kind: "KIT",
      categoryId: categoryId.get(kit.category),
      locationId: locationId.get(kit.location),
    });
    ids.set(kit.reference, kitId);
    for (const component of kit.components) {
      run(
        "insert into kit_components (kit_id, component_id, quantity) values (?, ?, ?)",
        kitId,
        ids.get(component.reference),
        component.quantity,
      );
    }
  }

  run("insert into settings (key, value) values ('demo', '1') on conflict (key) do update set value = excluded.value");
  run("insert into settings (key, value) values ('initialized', '1') on conflict (key) do update set value = excluded.value");
  return all("select count(*) as n from items")[0].n;
}

const isDirectRun = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("scripts/seed.mjs");
if (isDirectRun) {
  const count = seedDemo();
  console.log(`[seed] jeu de démonstration ANID chargé : ${count} objets (kits et composants).`);
}
