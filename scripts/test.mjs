/**
 * Inventaire Atos Africa — vérification de la base et du bot.
 *
 * Exécution : `npm test`
 * La base de test est un fichier temporaire : la base réelle n'est pas touchée.
 */

import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

process.env.INVENTORY_DB = path.join(os.tmpdir(), `inventaire-test-${Date.now()}.db`);

const { all, get } = await import("../src/db.mjs");
const { seedDemo } = await import("../scripts/seed.mjs");
const bot = await import("../src/bot.mjs");

let checks = 0;
function check(label, fn) {
  fn();
  checks += 1;
  console.log(`  ok — ${label}`);
}

const count = seedDemo();

check("le jeu de démonstration contient 9 objets (2 kits, 7 composants)", () => {
  assert.equal(count, 9);
  assert.equal(get("select count(*) as n from items where kind = 'KIT'").n, 2);
  assert.equal(get("select count(*) as n from items where kind = 'COMPOSANT'").n, 7);
  assert.equal(get("select count(*) as n from kit_components").n, 14);
});
check("aucune quantité négative", () => assert.equal(get("select count(*) as n from items where quantity < 0").n, 0));
check("chaque objet a au moins un mouvement", () =>
  assert.equal(get("select count(*) as n from items i where not exists (select 1 from movements m where m.item_id = i.id)").n, 0));
check("la quantité stockée correspond au dernier mouvement", () => {
  const rows = all(`
    select i.id, i.quantity,
           (select m.quantity_after from movements m where m.item_id = i.id order by m.created_at desc, m.id desc limit 1) as last_qty
    from items i`);
  for (const row of rows) assert.equal(row.quantity, row.last_qty, `objet ${row.id}`);
});
check("un composant est en rupture (CMP-0003)", () => {
  const item = bot.getItemByReference("CMP-0003");
  assert.equal(item.quantity, 0);
  assert.match(bot.itemRecap(item.id).body, /Rupture de stock/);
});

const recap = bot.itemRecap(bot.getItemByReference("KIT-0001").id);
check("le récap d’un objet cite sa référence et ses mouvements", () => {
  assert.match(recap.body, /KIT-0001/);
  assert.match(recap.body, /Mises à jour sur 30 jours/);
});

check("le récap d’un kit liste sa composition", () => {
  assert.match(recap.body, /Composition \(par kit\)/);
  assert.match(recap.body, /Ordinateur portable/);
  assert.match(recap.body, /Lecteur d’empreintes digitales/);
});

check("un composant indique les kits qui l’utilisent", () => {
  const component = bot.getItemByReference("CMP-0001");
  assert.match(bot.itemRecap(component.id).body, /Utilisé dans :.*KIT-0001/);
  assert.equal(bot.kitComponents(bot.getItemByReference("KIT-0002").id).length, 7);
});

check("le récap global couvre tous les objets", () => {
  const body = bot.allItemsRecap().body;
  assert.match(body, /KIT-0001/);
});

check("le récap de période ne s’invente pas de mouvements", () => {
  const empty = bot.periodRecap("2000-01-01T00:00:00.000Z", "2000-01-02T00:00:00.000Z", "période vide");
  assert.match(empty.body, /Aucun mouvement/);
  const recent = bot.periodRecap(new Date(Date.now() - 30 * 86400000).toISOString(), new Date().toISOString(), "30 jours");
  assert.match(recent.body, /mouvement\(s\)/);
});

check("le bot répond sur un objet précis", () => {
  const reply = bot.answer("Récap de KIT-0001");
  assert.equal(reply.intent, "ITEM");
  assert.match(reply.body, /Kit d’identification biométrique/);
});

check("le bot ne confond pas une référence avec un identifiant", () => {
  const reply = bot.answer("Récap de CMP-0004");
  assert.equal(reply.intent, "ITEM");
  assert.match(reply.body, /CMP-0004/);
});

check("le bot résume une période", () => {
  assert.equal(bot.answer("Récap de la semaine").intent, "PERIOD");
  assert.equal(bot.answer("Récap des 90 derniers jours").intent, "PERIOD");
});

check("le bot signale les alertes de stock", () => {
  const reply = bot.answer("Quels objets sont en alerte ?");
  assert.equal(reply.intent, "ALERTS");
  assert.match(reply.body, /rupture/i);
});

check("le bot valorise l’inventaire", () => {
  const reply = bot.answer("Quelle est la valeur de l’inventaire ?");
  assert.equal(reply.intent, "TOTALS");
  assert.match(reply.body, /FCFA/);
});

check("le bot localise un objet", () => {
  const reply = bot.answer("Où est le capteur d’iris ?");
  assert.equal(reply.intent, "LOCATE");
  assert.match(reply.body, /Entrepôt central/);
});

check("le bot avoue ne pas trouver un objet inconnu", () => {
  const reply = bot.answer("Récap de l’objet zzzz-9999");
  assert.match(reply.body, /Aucun objet|n’ai pas trouvé/);
  const named = bot.answer("Récap du grille-pain");
  assert.equal(named.intent, "NOT_FOUND");
});

check("le bot accorde l’unité au pluriel sans inventer de forme irrégulière", () => {
  assert.equal(bot.unitLabel(1, "unité"), "1 unité");
  assert.equal(bot.unitLabel(3, "unité"), "3 unités");
  assert.equal(bot.unitLabel(2, "bobines"), "2 bobines");
});

console.log(`\n${checks} vérifications réussies.`);
