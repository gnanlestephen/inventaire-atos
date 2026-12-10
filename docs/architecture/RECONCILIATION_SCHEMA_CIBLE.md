# Réconciliation du schéma cible

**Objet :** expliquer les écarts entre la référence de travail (30 tables, 20 vues), la proposition documentaire (38 tables, 22 triggers, 16 vues) et le modèle réel (11 tables).
**Statut :** document d'analyse. Aucune base modifiée, aucun DDL exécuté.

---

## 1. Avertissement sur les chiffres de référence

Les nombres **30 tables / 20 vues / 84 règles** proviennent du **brief de travail**, pas d'un document retrouvé. Les documents *Architecture v1.1.4* et *Complément révision 3* sont **absents du dépôt**. Par conséquent :

- je **ne peux pas** affirmer que la cible respecte l'architecture v1.1.4 ;
- je **ne peux pas** expliquer un écart avec un document que je n'ai pas ;
- je peux seulement expliquer l'écart entre **le brief** (30/20) et **ma proposition** (38/16), et démontrer que chaque objet ajouté correspond à un besoin identifié dans les 25 écrans et les règles énoncées.

**Aucun chiffre n'a été ajusté pour « retomber » sur 30 ou 20.**

---

## 2. D'où viennent les 38 tables

### 2.1. Décomposition arithmétique

| Poste | Nombre |
|---|---|
| Domaines fonctionnels listés dans le brief (1 à 29) | 29 |
| Rubrique 30 « tables complémentaires strictement nécessaires » | 1 rubrique, pas 1 table |
| **Tables nécessaires pour couvrir les 29 domaines** | **34** |
| Tables de complément (réglages, pièces, deux tables existantes conservées) | **4** |
| **Total** | **38** |

Le brief comptait donc **30 rubriques fonctionnelles**, pas 30 tables. Quatre domaines exigent structurellement plusieurs tables :

| Domaine | Tables | Pourquoi plusieurs |
|---|---|---|
| 4 — Comptes d'accès | `users`, `roles`, `role_permissions`, `sessions` | un compte, un rôle de référence, une matrice de droits, des sessions techniques |
| 14 — Manifestes | `manifests`, `manifest_lines` | un en-tête et ses lignes (1..n), quantités et exclusions par ligne |
| 19 — Retours de composants | `returns`, `return_lines` | un retour et le constat de chaque composant (1..n) |
| 21 — Litiges | `disputes`, `dispute_events` | un litige et son suivi (décisions, pièces, relances) |

### 2.2. Les 4 tables de complément
| Table | Nature | Justification |
|---|---|---|
| `settings` | technique, **existante** | configuration runtime (déjà dans le schéma actuel) |
| `documents` | ajout | pièces justificatives des litiges et résolutions |
| `recaps` | **existante conservée** | dépendance du bot actuel (`src/bot.mjs`) |
| `bot_messages` | **existante conservée** | historique de conversation du bot |

---

## 3. Justification individuelle des 38 tables

Colonnes : **Nature** = `CŒUR` (domaine métier), `SÉPARATION` (table techniquement nécessaire à un domaine), `AJOUT` (non listée explicitement), `EXISTANT` (conservée du modèle actuel).
**Fusion ?** = une fusion serait-elle possible ? (O/N + raison)

| # | Table | Domaine | Nature | Justification | Fusion ? |
|---|---|---|---|---|---|
| 1 | `categories` | 1 | CŒUR | Référentiel des types d'équipement ; sert aussi de **type attendu** dans les modèles de kits | N — référentiel partagé |
| 2 | `locations` | 2 | CŒUR | Sites, stocks, ateliers, prestataires ; `kind` distingue les natures de lieu | N |
| 3 | `teams` | 5 | CŒUR | Bénéficiaire « équipe », responsable, site de rattachement | N |
| 4 | `members` | 6 | CŒUR | Personnes affectables ; distinct des comptes (un membre peut ne pas avoir de compte) | N — un membre ≠ un compte |
| 5 | `roles` | 4 | SÉPARATION | Référentiel des 5 rôles, référencé par `users` et `role_permissions` | N |
| 6 | `role_permissions` | 4 | SÉPARATION | Matrice module × rôle, modifiable sans migration | N — un JSON dans `roles` serait non contraint et non indexable |
| 7 | `users` | 3 | CŒUR | Comptes d'accès, mot de passe haché, rattachement facultatif à un membre | N |
| 8 | `sessions` | 4 | SÉPARATION | Sessions serveur, expiration, révocation, IP ; **existante** | N — données volatiles, purge propre |
| 9 | `equipments` | 7 | CŒUR | Objet sérialisé, **trois axes séparés**, localisation, kit courant | N — cœur du modèle |
| 10 | `kit_models` | 8 | CŒUR | Modèle théorique versionné (`BROUILLON`/`ACTIF`/`ARCHIVE`) | N |
| 11 | `kit_model_lines` | 9 | CŒUR | Composition attendue **par catégorie** et quantité | N — c'est ce qui permet de vérifier le type présent |
| 12 | `kits` | 10 | CŒUR | Kit réel, rattaché à un modèle, localisé | N |
| 13 | `kit_equipments` | 11 | CŒUR | Composition réelle **historique** (attache/détache datés) | N — supprimer la ligne effacerait l'historique |
| 14 | `assignments` | 12 | CŒUR | Affectation administrative, XOR objet / XOR bénéficiaire | N |
| 15 | `manifests` | 14 | CŒUR | En-tête de manifeste, scellement, destination | N |
| 16 | `manifest_lines` | 14 | SÉPARATION | Objets embarqués ; porte `included` pour la traçabilité des retraits | N — un tableau JSON rendrait l'unicité et les FK impossibles |
| 17 | `manifest_exclusions` | 15 | CŒUR | Exclusion motivée, décidée, validée, immuable après scellement | N |
| 18 | `departures` | 16 | CŒUR | Événement de départ, numéro de scellé, un seul par manifeste | N |
| 19 | `receptions` | 17 | CŒUR | Événement de réception immuable, type global, confirmation via `parent_reception_id` | N |
| 20 | `reception_lines` | 18 | CŒUR | Constat **par composant** (`RECU`/`ABSENT`/`REFUSE`/`A_CONFIRMER`) | N |
| 21 | `returns` | 19 | CŒUR | Retour physique unique rattaché à une affectation | N |
| 22 | `return_lines` | 19 | SÉPARATION | Constat par composant retourné | N |
| 23 | `component_resolutions` | 20 | CŒUR | Issue terminale unique **par constat d'origine** | N |
| 24 | `disputes` | 21 | CŒUR | Litige lié à un constat, priorité, clôture explicite | N |
| 25 | `dispute_events` | 21 | SÉPARATION | Suivi du litige : décisions, pièces, relances | N — `audit_log` trace l'action technique, pas la vie du litige |
| 26 | `documents` | complément | AJOUT | Pièces justificatives (métadonnées + empreinte), pas de BLOB en base | N — plusieurs pièces par entité |
| 27 | `maintenance_orders` | 22 | CŒUR | Ordre d'intervention, transitions, transfert associé | N |
| 28 | `asset_movements` | 13 | CŒUR | Mouvement **physique** distinct de l'affectation ; nommée ainsi pour éviter la collision avec `movements` existante | N — fusionner avec `assignments` nierait la séparation exigée |
| 29 | `consumables` | 23 | CŒUR | Stock non sérialisé, quantité, seuil | N |
| 30 | `consumable_movements` | 24 | CŒUR | Journal des entrées/sorties, `quantity_after` vérifié | N — sans journal, le stock n'est pas justifiable |
| 31 | `kit_consumable_links` | 25 | CŒUR | Dotation en consommables d'un modèle ou d'un kit | N |
| 32 | `inventories` | 26 | CŒUR | Campagne, périmètre, responsable, clôture | N |
| 33 | `inventory_lines` | 27 | CŒUR | Relevé par objet, écart constaté, agrégats calculés par vue | N |
| 34 | `audit_log` | 28 | CŒUR | Journal en ajout seul, acteur, avant/après | N — c'est la traçabilité |
| 35 | `reference_counters` | 29 | CŒUR | Numérotation transactionnelle par préfixe et année | N — `MAX(id)+1` est faux en cas de suppression |
| 36 | `settings` | complément | EXISTANT | Réglages clé/valeur, extensible (délai d'alerte `A_CONFIRMER`) | N |
| 37 | `recaps` | complément | EXISTANT | Récaps du bot, conservés pour ne rien casser | N |
| 38 | `bot_messages` | complément | EXISTANT | Historique de conversation du bot | N |

### Répartition
| Nature | Nombre |
|---|---|
| Cœur métier | 26 |
| Séparation technique nécessaire | 8 |
| Complément / ajout | 1 (`documents`) |
| Existant conservé | 3 (`settings`, `recaps`, `bot_messages`) |
| **Total** | **38** |

> `sessions` est à la fois « séparation » et existante ; comptée une fois.

---

## 4. Tables envisagées puis écartées (fusion)

| Piste de fusion | Verdict | Raison |
|---|---|---|
| `role_permissions` → JSON dans `roles` | **Écartée** | perte des contraintes (`can_write ⇒ can_read`), pas d'index, matrice illisible en SQL |
| `manifest_lines` → JSON dans `manifests` | **Écartée** | unicité (manifeste, objet) et FK vers `equipments` impossibles, exclusions incohérentes |
| `return_lines` → colonnes dans `returns` | **Écartée** | un retour de kit a plusieurs composants |
| `dispute_events` → `audit_log` seul | **Écartée** | l'audit est technique et immuable ; le suivi métier a besoin de pièces et de commentaires |
| `documents` → colonnes `photo1..3` | **Écartée** | nombre de pièces variable, métadonnées propres |
| `kit_model_lines` → JSON | **Écartée** | vérification du type attendu par catégorie |
| `inventories` + `inventory_lines` | **Écartée** | un relevé par objet et par campagne |
| `recaps` + `bot_messages` | **Conservée séparée** | fonctionnalités distinctes, déjà en production |
| `settings` → variables d'environnement | **Écartée** | le délai d'alerte doit être modifiable sans redéploiement |

**Aucune fusion n'est recommandée.** Le nombre de tables n'est pas un objectif : chaque table supplémentaire correspond à une cardinalité (1..n) ou à une contrainte que SQLite ne sait pas exprimer autrement.

---

## 5. Tables encore hypothétiques

| Table | Statut | Ce qui manque |
|---|---|---|
| `documents` | **HYPOTHÈSE** | mode de stockage des fichiers non tranché (point 19 des arbitrages) |
| `kit_consumable_links` | **HYPOTHÈSE** | aucune donnée d'exemple, sémantique modèle/kit à confirmer |
| `dispute_events` | **HYPOTHÈSE** | granularité (une ligne par décision ? par pièce ?) non validée |
| `role_permissions` | **PROPOSÉ** | matrice non validée par le métier |
| `recaps`, `bot_messages` | **À DÉCIDER** | le bot est-il conservé en V2 ? Si non, ces tables deviennent inutiles (mais ne seront pas supprimées sans décision) |
| `sessions` | CONFIRMÉ | reprise de l'existant |

---

## 6. Réconciliation du modèle existant (11 tables)

| Table actuelle | Devient | Sort |
|---|---|---|
| `categories` | `categories` | **étendue** (code, actif, horodatages) |
| `locations` | `locations` | **étendue** (code, kind, actif) |
| `operators` | — | **dépréciée**, conservée (remplacée par `members`/`users`) |
| `items` | `equipments` + `kits` + `kit_models` | **transformée**, conservée en lecture pour le bot |
| `kit_components` | `kit_model_lines` + `kit_equipments` | **transformée**, conservée |
| `movements` | `asset_movements` + `consumable_movements` | **conservée** (dépréciée) — la cible porte un autre nom |
| `recaps` | `recaps` | **conservée** |
| `users` | `users` | **transformée** (`role` → `role_id`) |
| `sessions` | `sessions` | **étendue** (`revoked_at`, `ip`, `user_agent`) |
| `bot_messages` | `bot_messages` | **conservée** |
| `settings` | `settings` | **étendue** (`updated_at`) |

Aucune table existante n'est supprimée. 11 tables actuelles → 42 objets au total après migration additive (38 proposés + 4 conservés : `items`, `kit_components`, `movements`, `operators`).

---

## 7. Réconciliation des vues : 20 annoncées, 13 au catalogue, 12 au DDL

### 7.1. Divergence 13 / 12 — **résolue**
Le catalogue listait `v_audit_recent` que le DDL n'avait pas encore. Le DDL a été **complété** (document), pas le catalogue amputé.

### 7.2. Ensemble final : **16 vues**, présentes à l'identique
Contrôle exécuté : `grep -c "^CREATE VIEW"` = **16**, et 16 lignes au catalogue.

| # | Vue | Finalité | Nécessaire ? |
|---|---|---|---|
| V-01 | `v_equipment_overview` | fiche équipement, liste, export | **Oui** — remplace 5 jointures dans le code |
| V-02 | `v_kit_composition` | composition réelle d'un kit | **Oui** |
| V-03 | `v_kit_completeness` | écart modèle/réel | **Oui** — corrige l'indicateur faux du prototype (D-47) |
| V-04 | `v_active_assignments` | affectations en cours | **Oui** |
| V-05 | `v_manifest_summary` | état complet d'un manifeste | **Oui** |
| V-06 | `v_reception_summary` | agrégats par réception | **Oui** |
| V-07 | `v_return_progress` | avancement et blocage de clôture | **Oui** |
| V-08 | `v_open_disputes` | litiges ouverts | **Oui** |
| V-09 | `v_stock_alerts` | consommables sous seuil | **Oui** |
| V-10 | `v_inventory_summary` | agrégats de campagne | **Oui** — corrige D-37/D-39 |
| V-11 | `v_maintenance_open` | ordres ouverts | **Oui** |
| V-12 | `v_dashboard_kpis` | 10 indicateurs | **Oui** |
| V-13 | `v_audit_recent` | derniers événements | **Oui** |
| V-14 | `v_equipment_history` | historique physique | **Oui** — fiche équipement |
| V-15 | `v_reception_line_detail` | constats lisibles | **Oui** — litiges et recette |
| V-16 | `v_resolution_pending` | constats sans résolution | **Oui** — alerte et blocage |

### 7.3. Les 20 vues de la référence : évaluation
Le chiffre 20 **ne peut pas être vérifié**. Plutôt que d'ajouter 4 vues pour l'atteindre — ce qui serait exactement la réduction/expansion artificielle à éviter — j'ai évalué 4 vues candidates et les ai **écartées** :

| Candidate | Verdict | Raison |
|---|---|---|
| `v_monthly_activity` | **Écartée** | agrégat de reporting ; à produire par requête paramétrée, pas une vue figée sur une période |
| `v_operator_workload` | **Écartée** | notion de charge non définie (mouvements ? litiges ? inventaires ?) ; aucune règle métier |
| `v_category_tree` | **Écartée** | les catégories sont plates ; aucune hiérarchie décidée |
| `v_legacy_items` | **Écartée** | vue de compatibilité temporaire ; inutile dès la bascule, et elle exposerait l'ancien modèle |

**Conclusion** : 16 vues justifiées par des écrans ou des règles ; les 4 manquantes par rapport à 20 sont des hypothèses non étayées. Le chiffre 16 est assumé et documenté, pas subi.

---

## 8. Triggers : 20 proposés → 22

| Lot | Nombre | Contenu |
|---|---|---|
| Catalogue initial | 20 (T-01 à T-20) | intégrité, immutabilité, unicité conditionnelle |
| Compléments liés aux arbitrages | 2 (T-21, T-22) | effet de `REFORME` ; exclusions immuables après scellement |
| **Total** | **22** | |

T-21 et T-22 ne sont pas des ajouts de confort : ils appliquent les décisions 1 et 2. Sans eux, ces décisions resteraient déclaratives.

---

## 9. Ce que cette réconciliation ne prouve pas

- Elle ne démontre **aucune conformité** à l'architecture v1.1.4 (documents absents).
- Elle ne valide **aucune performance** (aucune mesure, aucune exécution).
- Elle ne garantit **aucune correction syntaxique** du DDL : rien n'a été compilé par SQLite.
- Elle ne remplace pas la validation métier des 6 points listés dans `ARBITRAGES_METIER_PROPOSES.md`.
