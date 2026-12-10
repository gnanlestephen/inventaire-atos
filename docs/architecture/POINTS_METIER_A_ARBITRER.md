# Points métier à arbitrer

Ce document liste les décisions **non tranchées par les sources disponibles**. Les documents *Architecture v1.1.4* et *Complément révision 3* sont absents du dépôt : aucune réponse ci-dessous n'est présentée comme officielle.

**Statut de chaque point** : `BLOQUANT` (empêche d'écrire le DDL définitif ou le service), `IMPORTANT` (modifie le comportement, peut être ajusté ensuite), `MINEUR`.

| # | Sujet | Statut |
|---|---|---|
| 1 | `RETIRE` ou `REFORME` | BLOQUANT |
| 2 | Affecter un kit à une personne | IMPORTANT |
| 3 | Exclusions après scellement | BLOQUANT |
| 4 | Unicité des résolutions terminales | IMPORTANT |
| 5 | Statut et traitement des retours partiels | BLOQUANT |
| 6 | Sémantique et délai de `A_CONFIRMER` | BLOQUANT |
| 7 | Permissions exactes par rôle | IMPORTANT |
| 8 | Numérotation officielle des références | IMPORTANT |
| 9 | Un objet dans plusieurs kits / kits imbriqués | BLOQUANT |
| 10 | Composant de kit affecté individuellement | IMPORTANT |
| 11 | Unicité des litiges (objet ou constat) | IMPORTANT |
| 12 | Preuve exigée pour `RETOUR_PHYSIQUE` | IMPORTANT |
| 13 | Statut de l'objet après retour | IMPORTANT |
| 14 | Consommables liés au modèle ou au kit réel | MINEUR |
| 15 | Clôture d'inventaire avec écarts non traités | IMPORTANT |
| 16 | Correspondance des rôles legacy | BLOQUANT (migration) |
| 17 | Rétention / suppression vs immutabilité | IMPORTANT |
| 18 | Fuseau horaire et format des dates | MINEUR |
| 19 | Stockage des pièces justificatives | IMPORTANT |

---

## 1. `RETIRE` ou `REFORME` — **BLOQUANT**

- **Constat** : le prototype et les consignes utilisent `RETIRE` ; le schéma actuel utilise `REFORME` (`items.status`).
- **Options** : (a) `RETIRE` seul et conversion de `REFORME` → `RETIRE` ; (b) `REFORME` seul ; (c) deux valeurs distinctes (`RETIRE` = sorti du parc pour réemploi, `REFORME` = détruit/réformé).
- **Impact** : énumération `equipments.statut_gestion`, contrainte `CHECK`, libellés UI, conversion de migration, rapports.
- **Hypothèse actuelle** : (a) — `RETIRE` unique, `REFORME` converti.
- **Recommandation** : (a) pour rester aligné sur le prototype, **sauf** si les documents distinguent juridiquement les deux.
- **Bloque** : DDL final, matrice §2, libellés.

## 2. Affecter un kit à une personne — **IMPORTANT**

- **Constat** : la cible autorise `assignments.beneficiary_member_id` sur un kit comme sur un équipement.
- **Options** : (a) kit → équipe uniquement ; (b) kit → personne autorisée (responsable de kit).
- **Impact** : validation API + contrainte éventuelle (`CHECK` conditionnel).
- **Hypothèse** : (b) — le prototype affecte déjà un kit à une équipe et un équipement à une personne ; rien n'interdit le kit à une personne.
- **Recommandation** : (b), avec un indicateur « responsable de kit » dans l'UI.

## 3. Exclusions après scellement — **BLOQUANT**

- **Constat** : le prototype illustre une exclusion `EN_ATTENTE` sur un manifeste `SCELLE` (anomalies D-18/D-19), ce qui contredit la règle énoncée.
- **Options** : (a) aucune exclusion après scellement, seule l'annulation du manifeste est possible ; (b) exclusion possible mais tracée et validée par un administrateur ; (c) déscellement explicite avec nouveau numéro de scellé.
- **Impact** : triggers T-04/T-05/T-06, statuts de manifeste, API `POST /manifests/:id/exclusions`.
- **Hypothèse** : (a) — figé après scellement.
- **Recommandation** : (a) + (c) si un déscellement est opérationnellement nécessaire (procédure rare, administrateur uniquement, nouveau scellé).

## 4. Unicité des résolutions terminales — **IMPORTANT**

- **Constat** : la consigne impose l'unicité de la résolution terminale par constat initial ; le prototype contient deux résolutions concurrentes sur EQP-0007 (D-29).
- **Options** : (a) une seule résolution terminale par **ligne de constat**, les autres restent `EN_COURS` puis sont annulées ; (b) unicité par **composant**, tous constats confondus ; (c) unicité par composant **et par cycle de retour**.
- **Impact** : index uniques partiels, service S-6, messages d'erreur.
- **Hypothèse** : (a) — unicité par ligne de constat, garantie par `ux_resolution_retour_terminal` / `ux_resolution_reception_terminal`.
- **Recommandation** : (a), car un même composant peut légitimement avoir un constat de réception **et** un constat de retour distincts.
- **⚠️** : si les documents imposent (b), l'index doit porter sur `equipment_id`, ce qui interdit deux constats historiques distincts — à vérifier absolument.

## 5. Retours partiels — **BLOQUANT**

- **Constat** : `RETOUR_PARTIEL` existe dans le prototype, sans règle sur le reliquat.
- **Questions** : un retour partiel ouvre-t-il un **second** retour pour le reste ? L'affectation reste-t-elle ouverte ? Le reliquat devient-il un litige automatiquement ? Combien de temps attend-on avant de considérer le composant comme absent ?
- **Impact** : `returns.status`, unicité du retour ouvert, service S-5, KPI.
- **Hypothèse** : retour partiel = retour ouvert avec composants non rendus ; le reliquat reste sur **le même** retour, qui ne peut être clos qu'après résolution de chaque composant non présent.
- **Recommandation** : cette hypothèse, plus simple et sans duplication de retour.

## 6. `A_CONFIRMER` — **BLOQUANT**

- **Constat** : le prototype l'utilise comme constat de réception (correct) mais aussi comme statut global sans délai ni mécanisme de confirmation.
- **Questions** : qui confirme ? dans quel délai ? que devient l'objet entre-temps (`EN_TRANSIT` ? `PRESENT` ?) ? La confirmation est-elle un nouvel événement (immuabilité) ou une mise à jour ?
- **Impact** : `receptions.type`, immutabilité T-08, statut des objets, relances.
- **Hypothèse** : (i) `A_CONFIRMER` est un **constat de ligne**, pas un état de présence ; (ii) la confirmation crée un **nouvel** événement de réception référençant le précédent ; (iii) délai proposé : 72 h, au-delà → `NON_LOCALISE` et litige.
- **Recommandation** : valider (i) et (ii) ; fixer le délai en paramètre (`settings`), pas en dur.

## 7. Permissions exactes par rôle — **IMPORTANT**

- **Constat** : la matrice du prototype (17 modules × 5 rôles) est une proposition d'affichage, jamais validée.
- **Questions** : le MAGASINIER peut-il sceller un manifeste ? le TECHNICIEN peut-il ouvrir un litige ? le GESTIONNAIRE peut-il gérer les utilisateurs ? un LECTEUR peut-il exporter ?
- **Impact** : `role_permissions`, middleware, tous les écrans.
- **Hypothèse** : matrice de `API_CIBLE_PROPOSITION.md` §4.
- **Recommandation** : atelier de validation avec les utilisateurs métier ; la base doit permettre de changer la matrice **sans migration** (c'est le cas).

## 8. Numérotation des références — **IMPORTANT**

- **Constat** : le prototype mélange `EQP-0001`, `MOD-ENR-01`, `MOD-ENR-0004`, `CON-TONER-01` (D-06 de la revue de code).
- **Questions** : préfixe par type ? année incluse (`MAN-2026-014`) ? remise à zéro annuelle ? nombre de chiffres ? les références sont-elles visibles par l'utilisateur final ?
- **Impact** : `reference_counters`, services, exports, étiquettes.
- **Hypothèse** : `EQP-0001` (4 chiffres, sans année, jamais réutilisé) ; `MAN-2026-014` (année + 3 chiffres) ; consommables `CON-0001` (sans catégorie dans la référence).
- **Recommandation** : figer la table des formats avant la première écriture, car une référence ne se renumérote pas.

## 9. Un objet dans plusieurs kits / kits imbriqués — **BLOQUANT**

- **Constat** : la cible interdit un équipement dans deux kits (index unique partiel). Le prototype viole déjà la règle (EQP-0007 dans KIT-0003 et en retour).
- **Questions** : un kit peut-il contenir un autre kit (kit de kits) ? un composant peut-il être « en réserve » hors kit tout en étant rattaché administrativement ?
- **Impact** : `kit_equipments`, profondeur de composition, calcul de complétude.
- **Hypothèse** : pas d'imbrication (un kit contient des équipements, pas des kits) ; un composant est dans **un** kit au plus.
- **Recommandation** : confirmer l'absence d'imbrication ; sinon, la structure doit devenir récursive et la complétude aussi.

## 10. Composant de kit affecté individuellement — **IMPORTANT**

- **Constat** : un composant est soit dans un kit, soit affecté — jamais les deux, par construction (`statut_gestion` unique).
- **Questions** : peut-on sortir un scanner d'un kit pour l'affecter à une personne sans casser la complétude du kit ? Le kit doit-il alors être marqué incomplet et le manifeste suivant corrigé ?
- **Impact** : transitions `DANS_KIT → AFFECTE`, calcul de complétude, historique.
- **Hypothèse** : oui, via un détachement daté ; le kit devient incomplet tant que le composant n'est pas remplacé.
- **Recommandation** : autoriser, avec un motif obligatoire et une trace d'audit.

## 11. Unicité des litiges — **IMPORTANT**

- **Constat** : la cible impose **un seul litige ouvert par équipement**. Un même objet peut pourtant cumuler un litige de réception et un litige de retour sur deux composants différents… pour un kit.
- **Questions** : unicité par **équipement** ou par **constat** ? Un kit peut-il avoir plusieurs litiges ouverts (un par composant) ?
- **Impact** : `ux_disputes_open_equipment`, ouverture automatique.
- **Hypothèse** : unicité par équipement ; pour un kit, un litige par composant, donc plusieurs litiges ouverts sur le **kit** mais un seul par **équipement**.
- **Recommandation** : conserver l'unicité par équipement ; l'UI affiche les litiges du kit agrégés.

## 12. Preuve exigée pour `RETOUR_PHYSIQUE` — **IMPORTANT**

- **Constat** : le prototype associe `RES-0011` (`RETOUR_PHYSIQUE`) à `RCP-0003`, qui ne contient **aucune** restitution de cet objet.
- **Questions** : une résolution `RETOUR_PHYSIQUE` exige-t-elle une réception ou un retour **réellement constatés** ? Une photo ? Un bon signé ?
- **Impact** : service S-6, `documents`, contrainte de cohérence.
- **Hypothèse** : `RETOUR_PHYSIQUE` exige une référence à un constat `RECU` (réception) ou `PRESENT` (retour).
- **Recommandation** : rendre cette exigence **bloquante** ; sinon la résolution devient déclarative et sans preuve.

## 13. Statut de l'objet après retour — **IMPORTANT**

- **Constat** : la cible prévoit `DISPONIBLE` après clôture, mais un objet revenu peut être à réparer.
- **Questions** : un retour remet-il systématiquement l'objet en `DISPONIBLE` ? Faut-il une inspection obligatoire ? Qui décide de `EN_MAINTENANCE` ?
- **Impact** : service S-5, transitions, KPI « disponibles ».
- **Hypothèse** : `DISPONIBLE` si `etat_physique ∈ {NEUF, BON, USAGE}` ; `EN_MAINTENANCE` si `A_REPARER` ; `RETIRE` si `HORS_SERVICE`.
- **Recommandation** : automatiser selon l'état physique constaté, avec possibilité de correction tracée.

## 14. Consommables liés au modèle ou au kit réel — **MINEUR**

- **Constat** : `kit_consumable_links` accepte les deux (XOR). Aucune donnée d'exemple n'existe.
- **Hypothèse** : le lien décrit une **dotation théorique** → modèle ; le kit réel peut avoir un complément ponctuel.
- **Recommandation** : garder les deux, avec priorité au modèle dans l'UI.

## 15. Clôture d'inventaire avec écarts non traités — **IMPORTANT**

- **Questions** : peut-on clore une campagne avec des `NON_TROUVE` non résolus ? Les écarts ouvrent-ils automatiquement des litiges ? Modifient-ils `presence` ?
- **Impact** : service de clôture, `disputes`, `presence`.
- **Hypothèse** : clôture autorisée avec écarts, mais chaque `NON_TROUVE` ouvre un litige et passe l'objet en `NON_LOCALISE` (jamais `PERDU` automatiquement).
- **Recommandation** : valider cette hypothèse ; `PERDU` reste une décision humaine.

## 16. Correspondance des rôles legacy — **BLOQUANT (migration)**

- **Constat** : `users.role` vaut `admin` ou `operateur` ; la cible a 5 rôles.
- **Questions** : `operateur` devient GESTIONNAIRE, MAGASINIER ou TECHNICIEN ?
- **Impact** : migration des comptes, accès après bascule.
- **Hypothèse** : `admin` → ADMINISTRATEUR ; `operateur` → GESTIONNAIRE (le plus permissif non-admin).
- **Recommandation** : décider **avant** la migration ; un mauvais choix donne trop ou trop peu de droits. Alternative sûre : `operateur` → LECTEUR pendant la transition, puis élévation manuelle.

## 17. Rétention / suppression vs immutabilité — **IMPORTANT**

- **Constat** : les événements sont immuables ; aucune politique de purge n'existe.
- **Questions** : combien de temps conserve-t-on sessions, audit, documents, litiges clos ? Existe-t-il une obligation de suppression de données personnelles ?
- **Impact** : triggers d'immutabilité, procédure d'archivage, exports.
- **Hypothèse** : conservation illimitée des événements métier ; purge des sessions expirées > 30 j ; documents conservés tant que l'entité liée existe.
- **Recommandation** : écrire une politique explicite avant mise en production ; l'immutabilité ne dispense pas d'une procédure d'archivage.

## 18. Fuseau horaire et format des dates — **MINEUR**

- **Constat** : `today()` utilise `toISOString()` (UTC). Lomé est en UTC+0, donc sans impact aujourd'hui ; un déploiement dans un autre fuseau décalerait les dates « du jour ».
- **Hypothèse** : stockage UTC, affichage local `Africa/Lomé`.
- **Recommandation** : figer la règle dans `settings` et l'appliquer côté serveur.

## 19. Stockage des pièces justificatives — **IMPORTANT**

- **Questions** : fichiers sur disque, dans SQLite (BLOB), ou ailleurs ? Taille maximale ? Qui peut lire une pièce (données personnelles possibles) ?
- **Impact** : `documents`, sauvegarde, droits d'accès aux fichiers, empreinte SHA-256.
- **Hypothèse** : fichiers sur disque hors base, `documents` ne stocke que métadonnées + chemin + empreinte ; accès contrôlé par permission.
- **Recommandation** : ne **pas** stocker de BLOB en base (sauvegarde et WAL), et ne jamais présenter le SHA-256 comme une vérification faite par SQLite.

---

## Anomalies découvertes qui alimentent ces arbitrages

| Source | Constat | Point lié |
|---|---|---|
| D-01 | `PERDU` + `DISPONIBLE` | 1, 13 |
| D-18/D-19 | Exclusion en attente sur manifeste scellé, objet expédié **et** exclu | 3 |
| D-27 | Même composant dans deux retours ouverts | 5, 9 |
| D-28 | Résolution terminale + litige toujours ouvert | 4, 11 |
| D-29 | Deux résolutions concurrentes | 4 |
| D-37/D-39/D-40 | Agrégats d'inventaire faux | 15 |
| D-47 | Complétude calculée sur le nombre de lignes, pas sur le type attendu | 9 |
| — | `movements` legacy vs cible : collision de nom | 8 |
| — | `operators` legacy sans correspondance membre | 16 |

---

## Ce que ces arbitrages bloquent concrètement

| Décision | Bloque |
|---|---|
| 1, 3, 5, 6 | DDL définitif des énumérations et des triggers T-01, T-05, T-13 |
| 4, 11, 12 | index uniques et services S-6/S-7 |
| 7 | middleware de permissions et recette des rôles |
| 8, 16 | script de migration et `reference_counters` |
| 9, 10 | structure de `kit_equipments` et calcul de complétude |
| 17, 19 | politique de sauvegarde et modèle de `documents` |

Tant que ces points ne sont pas tranchés, **le DDL reste une proposition** et aucune migration ne doit être lancée.
