# Plan de validation technique

**Objet :** ordonner la validation du DDL, des vues, des triggers et des 18 scénarios, sur une base de **recette vierge**.
**Statut :** plan. **Rien n'a été exécuté.** Aucune base créée, aucune migration lancée.

---

## 0. Règles de sécurité de l'exécution (non négociables)

| Règle | Détail |
|---|---|
| Base de travail | fichier **neuf** `recette/inventaire-recette.db` (répertoire jetable), jamais `.data/inventaire.db` |
| Interdiction | aucune commande ne cible `.data/` en écriture |
| Sauvegarde préalable | `VACUUM INTO` de la base réelle **avant toute opération**, même en lecture (cf. §2) |
| Réversibilité | la recette est supprimable intégralement : aucun objet de production n'y est référencé |
| Traçabilité | chaque étape produit une sortie conservée (log + résultat de requête) |
| Porte de sortie | si une étape échoue, on **s'arrête** : pas de correction « à chaud » du DDL pendant la recette |

**Chemins proposés** (à créer plus tard, hors périmètre) :
```
recette/
  inventaire-recette.db
  rapports/
    01-ddl.txt
    02-integrity.txt
    03-scenarios.txt
    04-vues.txt
```

---

## 1. Séquence de validation (8 portes)

| Porte | Objet | Critère de passage |
|---|---|---|
| **G0** | Sauvegarde de la base réelle | copie cohérente + `integrity_check` = ok + comptes identiques |
| **G1** | Création du schéma | 38 tables, 16 vues, 0 erreur SQL |
| **G2** | Intégrité structurelle | `integrity_check` ok, `foreign_key_check` vide, index présents |
| **G3** | Jeu de données minimal | insertion complète sans violation |
| **G4** | Contraintes déclaratives | 6 tests `CHECK`/`UNIQUE` échouent comme prévu |
| **G5** | Triggers | 12 scénarios déclenchent l'erreur attendue |
| **G6** | Vues | colonnes et agrégats conformes |
| **G7** | Non-régression applicative | `npm test` sur base de recette (plus tard) |

---

## 2. G0 — Sauvegarde compatible WAL (procédure, **non exécutée**)

### 2.1. Pourquoi une copie de fichier ne suffit pas
Constat sur la base actuelle : `inventaire.db` = 139 264 octets, `inventaire.db-wal` = 82 432 octets. **Ouverte en lecture seule sur une copie du seul `.db`, la base paraît vide** : les transactions utiles sont dans le WAL. Une copie de fichier unique n'est **pas** une sauvegarde.

### 2.2. Procédure recommandée — `VACUUM INTO`
```bash
# 1. arrêter le serveur applicatif (aucun écrivain actif)
# 2. produire un instantané cohérent, WAL inclus
node -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(".data/inventaire.db", { readOnly: true });
  db.exec("VACUUM INTO \x27sauvegardes/inventaire-2026-12-08.db\x27");
  db.close();
'
# 3. vérifier la copie
node -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync("sauvegardes/inventaire-2026-12-08.db", { readOnly: true });
  console.log(db.prepare("PRAGMA integrity_check").get());
  console.log(db.prepare("PRAGMA foreign_key_check").all());
  db.close();
'
```
> `VACUUM INTO` accepte une base ouverte en lecture seule et produit un fichier **cohérent**, incluant le contenu du WAL. C'est la méthode à privilégier.

### 2.3. Alternative — point de contrôle puis copie
```sql
PRAGMA wal_checkpoint(TRUNCATE);   -- écrit dans le .db, exige l'exclusivité
```
puis copie des **trois** fichiers (`.db`, `-wal`, `-shm`). **Risque** : si un écrivain reprend entre le checkpoint et la copie, l'instantané est incohérent. À réserver aux arrêts de service complets.

### 2.4. API de sauvegarde
`node:sqlite` (v24) expose une fonction `backup()` dans certaines versions ; elle doit être vérifiée sur la version cible avant usage. **À défaut, `VACUUM INTO` reste la référence.**

### 2.5. Contrôles de la sauvegarde
| Contrôle | Attendu |
|---|---|
| `PRAGMA integrity_check` | `ok` |
| `PRAGMA foreign_key_check` | 0 ligne |
| Nombre de lignes par table | identique à la source |
| `settings` | `initialized` et `demo` présents, **valeurs inchangées** |
| Restauration testée | ouverture de la copie et lecture d'une table |

### 2.6. Conservation
3 générations minimum, une copie hors machine, test de restauration trimestriel. **Ne jamais** considérer la copie comme validée sans avoir rouvert le fichier.

---

## 3. G1 — Création du schéma sur base vierge

```bash
rm -rf recette && mkdir -p recette/rapports
node -e '
  const { DatabaseSync } = require("node:sqlite");
  const fs = require("node:fs");
  const db = new DatabaseSync("recette/inventaire-recette.db");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(fs.readFileSync("docs/architecture/schema.cible.proposition.sql", "utf8"));
  db.close();
' 2>&1 | tee recette/rapports/01-ddl.txt
```
**Attention** : le fichier de proposition contient `BEGIN;`/`COMMIT;` et des `PRAGMA` — il devra être **relu** avant exécution, et les triggers (non présents dans le fichier) ajoutés dans un second script. **Cette commande n'a pas été lancée.**

### Contrôles G1
| Contrôle | Attendu |
|---|---|
| Erreurs SQL | **0** |
| `SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'` | **38** |
| `... type='view'` | **16** |
| `... type='trigger'` | **22** (après le script triggers) |
| `... type='index'` | ≥ 40 |

---

## 4. G2 — Intégrité structurelle

```sql
PRAGMA integrity_check;       -- ok
PRAGMA foreign_key_check;     -- vide
SELECT name, sql FROM sqlite_master WHERE type='table' AND sql IS NULL;  -- vide
```
Vérifier aussi que `PRAGMA foreign_keys` est **ON** dans la session de test : sinon les FK ne sont pas appliquées et la recette ne prouve rien.

| Piège | Contrôle |
|---|---|
| FK non activées | `PRAGMA foreign_keys;` → `1` |
| Index partiels absents | `SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'ux_%'` → 7 minimum |
| Table mal nommée | `asset_movements` existe, `movements` **non** (elle appartient au modèle actuel) |

---

## 5. G3 — Jeu de données minimal

Un `seed-recette.sql` (à écrire) doit insérer, **dans l'ordre des dépendances** :
1 rôle ×5, 1 utilisateur par rôle, 2 catégories, 2 emplacements, 1 équipe, 2 membres ;
3 équipements ; 1 modèle de kit + 2 lignes ; 1 kit + 2 composants ;
1 affectation ; 1 manifeste + 2 lignes ; 1 départ ; 1 réception + 2 constats ;
1 retour + 2 constats ; 1 résolution ; 1 litige ; 1 maintenance ;
1 consommable + 1 mouvement ; 1 inventaire + 2 relevés.

**Critère** : insertion sans erreur, puis `foreign_key_check` vide.

---

## 6. G4 — Contraintes déclaratives (6 tests)

| # | Action | Attendu |
|---|---|---|
| C-1 | `INSERT assignments` avec `equipment_id` **et** `kit_id` | échec `CHECK` |
| C-2 | `INSERT assignments` avec deux bénéficiaires | échec `CHECK` |
| C-3 | 2ᵉ affectation active du même équipement | échec index unique |
| C-4 | Même équipement dans 2 kits | échec `ux_kit_equipments_active` |
| C-5 | 2ᵉ résolution `RESOLU` sur le même constat | échec index unique |
| C-6 | `presence='A_CONFIRMER'` sur un équipement | échec `CHECK` (valeur interdite) |

---

## 7. G5 — Triggers : les 18 scénarios

À exécuter dans l'ordre, chacun dans une transaction annulée (`BEGIN … ROLLBACK`) pour ne pas polluer le jeu de test.

| # | Scénario | Trigger | Message attendu (extrait) |
|---|---|---|---|
| S-01 | Sceller un manifeste vide | T-05 | `scellement impossible` |
| S-02 | Sceller avec exclusion en attente | T-05 | `scellement impossible` |
| S-03 | Ajouter une ligne après scellement | T-04 | `contenu figé` |
| S-04 | Départ sur manifeste brouillon | T-07 | `départ incompatible` |
| S-05 | Réception sans départ | T-09 | `réception sans départ` |
| S-06 | Constat sur objet exclu | T-10 | `non expédié ou exclu` |
| S-07 | `UPDATE` d'une réception | T-08 | `immuable` |
| S-08 | Clore un retour avec composant non résolu | T-13 | `composant non résolu` |
| S-09 | Deux résolutions terminales | index | contrainte unique |
| S-10 | Deux litiges ouverts sur le même équipement | index | contrainte unique |
| S-11 | Clore un litige sans décision | T-16 | `clôture de litige incomplète` |
| S-12 | Désactiver le dernier administrateur | T-11 | `dernier administrateur` |
| S-13 | Affectation à deux bénéficiaires | CHECK | contrainte |
| S-14 | Affecter un objet déjà affecté | index | contrainte unique |
| S-15 | Équipement dans deux kits | index | contrainte unique |
| S-16 | `PERDU` + `DISPONIBLE` | T-01 | `présence incompatible` |
| S-17 | Mouvement de consommable incohérent | T-17 | `quantité après mouvement` |
| S-18 | `UPDATE` du journal d'audit | T-18 | `ajout seul` |

### Scénarios complémentaires (décisions 1 et 2)
| # | Scénario | Trigger | Attendu |
|---|---|---|---|
| S-19 | Résolution `REFORME` → `RESOLU` | T-21 | objet `HORS_SERVICE` + `RETIRE` |
| S-20 | `DELETE` d'une exclusion après scellement | T-22 | `exclusions figées` |
| S-21 | Confirmation d'un `A_CONFIRMER` | service | nouvel événement avec `parent_reception_id`, l'ancien **non modifié** |

**Rappel** : aucun de ces scénarios n'a été joué. Leur succès ne sera établi qu'après exécution.

---

## 8. G6 — Vues

| Contrôle | Attendu |
|---|---|
| `SELECT count(*) FROM sqlite_master WHERE type='view'` | **16** |
| `SELECT * FROM v_kit_completeness` sur un kit complet | `missing_quantity = 0` |
| idem sur un kit à 1 composant sur 4 | `missing_quantity = 3` |
| `v_dashboard_kpis` | 10 colonnes, valeurs = comptages manuels |
| `v_inventory_summary` | `found` + `gaps` = `lines_total` |
| `v_open_disputes` | aucune ligne pour un litige `CLOTURE` |
| `v_resolution_pending` | aucune ligne pour un constat résolu |
| `v_audit_recent` | ≤ 200 lignes, tri décroissant |
| `EXPLAIN QUERY PLAN` sur v_kit_completeness | pas de `SCAN` complet inattendu sur les grosses tables |

**Aucune mesure de performance n'est promise** : `EXPLAIN QUERY PLAN` sert à détecter un scan absurde, pas à certifier une latence.

---

## 9. G7 — Non-régression applicative (étape ultérieure)

Hors périmètre de cette mission. Consistera à :
1. faire pointer `INVENTORY_DB` vers la base de recette ;
2. lancer `npm test` (18 + 30 contrôles) ;
3. vérifier qu'aucune fonctionnalité existante ne casse avec `foreign_keys = ON` et les `RESTRICT`.

---

## 10. Portes de décision et responsabilités

| Porte | Décideur | Preuve à produire |
|---|---|---|
| G0 sauvegarde | technique | `integrity_check` + comptes |
| G1-G2 schéma | technique | log DDL + `sqlite_master` |
| G3-G4 données | technique | log d'insertion + 6 échecs attendus |
| G5 triggers | technique **et** métier (règles) | 21 sorties de scénarios |
| G6 vues | technique | résultats comparés |
| G7 non-régression | technique | `npm test` vert |
| **Go/No-Go migration** | **métier + technique** | toutes les portes vertes + arbitrages signés |

---

## 11. Ce qui bloque le démarrage de cette validation

| Bloqueur | Origine |
|---|---|
| 6 arbitrages non tranchés | `ARBITRAGES_METIER_PROPOSES.md` |
| Matrice des rôles non validée | `MATRICE_ROLES_CIBLE.md` |
| Table de correspondance des rôles `operateur` vide | idem §7.2 |
| Scripts `seed-recette.sql` et `triggers.sql` non écrits | à produire |
| DDL non relu par un tiers | aucun pair-review effectué |

**Aucune étape de ce plan n'a été exécutée.** Le plan est prêt ; la validation ne commencera qu'après validation des arbitrages.
