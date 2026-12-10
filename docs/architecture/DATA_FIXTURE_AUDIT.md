# Audit de cohérence des données fictives

**Périmètre :** `prototype/atos-inventory-prototype.html`, objet `DATA` et indicateurs dérivés.
**Statut :** analyse seule. **Aucune donnée du prototype n'a été modifiée.**

**Méthode**
1. Contrôle automatisé exécuté dans la page, sur les données vivantes : 32 constats bruts (relations, statuts, compteurs, références).
2. Revue manuelle de la chaîne documentaire et des parcours illustratifs (`EQP-0009`, `RET-0044`, `RES-0011`, `LIT-0042`).
3. Comparaison des indicateurs affichés (tableau de bord, badges) avec les données réellement présentes.

**Légende gravité** — **H** : contredit une règle métier ou un indicateur affiché ; **M** : référence orpheline, lien erroné ou sémantique ambiguë ; **B** : compteur ou libellé cosmétique.

---

## 1. Synthèse

| Catégorie | Constats | Dont H |
|---|---|---|
| Équipements / trois axes | 5 | 4 |
| Kits et modèles | 7 | 3 |
| Affectations | 5 | 1 |
| Manifestes et exclusions | 6 | 3 |
| Réceptions | 3 | 2 |
| Retours et résolutions | 4 | 2 |
| Litiges | 2 | 1 |
| Maintenances | 1 | 1 |
| Consommables | 1 | 0 |
| Inventaires | 5 | 3 |
| Référentiels (catégories, lieux, équipes) | 5 | 0 |
| Indicateurs et badges | 2 | 1 |
| **Total** | **46 constats (40 anomalies, 6 constats positifs)** | **21** |

Les données fictives **ne sont pas cohérentes entre tous les écrans** : la composition des kits, les compteurs de référentiels et trois campagnes d'inventaire contredisent les objets qu'ils décrivent. En revanche, les **badges de navigation** sont exacts, et la **chaîne de références** (hors exceptions listées) est majoritairement résolue.

---

## 2. Équipements et trois axes

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-01 | EQP-0012 | `presence = PERDU` et `statut_gestion = DISPONIBLE`. Un objet perdu ne peut pas être proposé à l'affectation. | **H** | Passer à `RETIRE` (ou `NON_LOCALISE` + `RETIRE`) et documenter la règle : `PERDU/VOLE ⇒ statut ∉ {DISPONIBLE, AFFECTE, DANS_KIT}`. |
| D-02 | EQP-0010 | Rattaché à KIT-0003 (`EN_TRANSIT`) mais `location = Antenne Kara` (déjà à destination) et `statut = EN_TRANSIT`. Localisation et transit se contredisent. | M | Mettre `location = Entrepôt central` tant que le départ n'est pas réceptionné, ou passer le kit à `DANS_KIT`/`PRESENT` à Kara. |
| D-03 | EQP-0009 | `presence = PRESENT`, `statut = DANS_KIT`, alors qu'il est constaté **ABSENT** en réception (RCP-0003) puis **ABSENT** au retour (RET-0044). | **H** | `presence = NON_LOCALISE`, statut hors kit, litige LIT-0042 maintenu ouvert. |
| D-04 | EQP-0006 | `statut = DANS_KIT`, `presence = PRESENT`, alors que constaté **REFUSE** (RCP-0003) puis régularisé (RES-0012). | **H** | Sortir du kit (`kit = ""`, statut `DISPONIBLE` ou `EN_MAINTENANCE` selon la régularisation). |
| D-05 | EQP-0007 | Triple rattachement simultané : composant de KIT-0003, objet de l'affectation AFF-0003 en retour, et ordre de maintenance MNT-0030 ouvert. | **H** | Choisir **un** état de gestion : `EN_MAINTENANCE` **ou** `RETOUR_EN_COURS`; retirer de KIT-0003 et de la ligne du manifeste. |

---

## 3. Kits et modèles

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-06 | KIT-0002 | Les 4 composants listés (EQP-0001, 0008, 0004, 0014) ont `kit = ""` et `statut = DISPONIBLE` : la composition est « fantôme ». | **H** | Aligner les fiches équipement (`kit = KIT-0002`, statut `DANS_KIT`) ou retirer les lignes de la composition. |
| D-07 | KIT-0003 | Libellés de composants faux : **EQP-0010 « Switch réseau »** présenté comme « Ordinateur portable » ; **EQP-0007 « Ordinateur portable HP »** présenté comme « Scanner d'empreintes ». | **H** | Corriger les libellés et, surtout, la composition : le modèle MOD-ENR-02 exige portable + scanner + routeur. |
| D-08 | KIT-0003 | Composition 3/3 pour un modèle de 3 lignes → affiché **complet**, alors qu'aucun scanner n'est présent et qu'un switch occupe la place du portable. | **H** | Reconstituer la composition réelle (portable + scanner + routeur) ; la complétude doit se calculer par **type attendu**, pas par nombre de lignes. |
| D-09 | KIT-0004 | 1 composant (EQP-0016, un **trépied**) pour un modèle de 4 ; la barre affiche `1/1` = 100 % et le tableau de bord le compte comme complet. | **H** | Soit rattacher les 3 composants manquants (statut incomplet), soit assumer un kit en préparation avec `1/4`. |
| D-10 | KIT-0004 | Le composant unique est libellé « Ordinateur portable » alors que EQP-0016 est un trépied. | M | Même correctif que D-07. |
| D-11 | KIT-0001 | `aff = AFF-0002` alors que AFF-0002 est **CLOTUREE**, et `statut = DANS_KIT` alors que son retour RET-0044 est **CLOTURE**. | M | Vider `aff`, passer le kit à `DISPONIBLE` (ou ouvrir une nouvelle affectation). |
| D-12 | Modèles | MOD-ENR-01 déclare 4 composants ; deux kits l'utilisent avec 4 et 1 composant(s) — écart structurel non signalé dans le modèle. | M | Afficher l'écart modèle/kit dans la fiche modèle (« 2 kits, dont 1 incomplet »). |

---

## 4. Affectations

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-13 | AFF-0005 | Statut `ACTIVE` alors qu'un retour est ouvert sur elle (RET-0046) : l'affectation devrait être `RETOUR_EN_COURS`. | **H** | Passer AFF-0005 à `RETOUR_EN_COURS`, et à `CLOTUREE` après clôture du retour. |
| D-14 | AFF-0001 | Référence `MOV-2026-0041` **inexistante** dans `DATA.movements`. | M | Créer le mouvement ou mettre `—`. |
| D-15 | AFF-0005 | `mouvement = MOV-2026-0061`, qui est le **transfert maintenance d'EQP-0005**, sans rapport avec le kit. | M | Lier `MOV-2026-0062` (sortie KIT-0003) ou `MOV-2026-0064` (transfert). |
| D-16 | AFF-0003 | `mouvement = MOV-2026-0062` (sortie de KIT-0003) alors que l'affectation porte EQP-0007. | M | Lier `MOV-2026-0063` (`RETOUR_AFFECTATION` d'EQP-0007). |
| D-17 | AFF-0004 | Cohérente : EQP-0003 `AFFECTE`, bénéficiaire Équipe Aného, mouvement `MOV-2026-0058` existant. | ✔ | — |

---

## 5. Manifestes et exclusions

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-18 | MAN-2026-014 / EXC-0008 | EQP-0007 figure **à la fois** comme ligne embarquée (`attendu = true`) et comme exclusion. Interdit par la règle « expédié **ou** exclu ». | **H** | Choisir : soit la ligne est retirée et l'exclusion validée, soit l'exclusion est supprimée. |
| D-19 | MAN-2026-014 / EXC-0008 | Exclusion `EN_ATTENTE` sur un manifeste `SCELLE` : une exclusion non validée ne peut pas survivre au scellement. | **H** | Refuser le scellement tant qu'une exclusion est en attente (règle à porter en trigger). |
| D-20 | MAN-2026-012 | Statut `BROUILLON`, mais une réception `RCP-0004` existe et un départ `DEP-0012` est planifié. Un manifeste non scellé ne peut pas avoir été reçu. | **H** | Sceller le manifeste avant la réception, ou dater la réception après le scellement. |
| D-21 | MAN-2026-013 | `lignes = 4` alors que l'une des 4 lignes est exclue : le compteur inclut les exclusions. | B | Décider la sémantique (`lignes` = lignes du manifeste, exclusions comptées à part). |
| D-22 | MAN-2026-011 / EXC-0006 | Exclusion `REJETEE` et ligne EQP-0014 bien incluse : **cohérent**. | ✔ | — |
| D-23 | MAN-2026-011 | `RECEPTIONNE`, départ `DEP-0009`, réception `RCP-0002` : chaîne complète et datée correctement. | ✔ | — |

---

## 6. Réceptions

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-24 | RCP-0003 | Constat **REFUSE** sur EQP-0006, qui est **exclu** du manifeste MAN-2026-013 : on ne peut pas refuser un objet non expédié. | **H** | Retirer la ligne de constat, ou réintégrer EQP-0006 au manifeste (et retirer l'exclusion EXC-0007). |
| D-25 | RCP-0001 | `mouvement = MAN-2026-010`, manifeste **inexistant**, et ligne de constat sur EQP-0010 absent de tout manifeste. | **H** | Rattacher à un manifeste réel ou supprimer cette réception d'exemple. |
| D-26 | RCP-0001 | Statut global `A_CONFIRMER` sans délai ni règle de confirmation associée. | M | Spécifier la sémantique et le délai (voir `POINTS_METIER_A_ARBITRER.md`). |

---

## 7. Retours et résolutions

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-27 | EQP-0007 | Composant de **deux retours ouverts** : RET-0045 (retour d'affectation) et RET-0046 (retour du kit KIT-0003). | **H** | Un composant ne peut être engagé que dans un seul retour ouvert. Retirer EQP-0007 de RET-0046. |
| D-28 | RET-0044 / LIT-0042 | Retour `CLOTURE` avec EQP-0009 `ABSENT` **résolu** (RES-0011, statut `RESOLU`), mais le litige LIT-0042 est toujours `EN_COURS`. | **H** | Clôturer LIT-0042 avec décision, ou modifier RES-0011. |
| D-29 | EQP-0007 | **Deux résolutions** en cours sur le même composant : RES-0013 (régularisation) et RES-0014 (mise au rebut). Non terminales, donc la contrainte d'unicité n'est pas encore violée, mais le dossier est contradictoire. | M | Une seule résolution par constat ; l'autre devient une pièce du litige. |
| D-30 | RES-0013 | Régularisation liée à `RET-0046` alors que le constat d'origine retenu est `RET-0045` (litige LIT-0043). | M | Aligner `constat` sur la ligne réellement constatée. |
| D-31 | RET-0044 | Clôturé alors que l'affectation AFF-0002 est `CLOTUREE` **et** que KIT-0001 reste `DANS_KIT` avec cette affectation. Chaîne non refermée. | M | Même correctif que D-11. |

---

## 8. Litiges, maintenances, consommables

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-32 | LIT-0043 | Ouvert sur EQP-0007 alors que deux résolutions sont déjà en cours sur ce composant. | M | Rattacher le litige à un constat unique, ou le clôturer. |
| D-33 | LIT-0041 | `CLOTURE` avec EQP-0006 régularisé (RES-0012) : **cohérent**. | ✔ | — |
| D-34 | MNT-0030 / EQP-0007 | Ordre `OUVERT` alors que l'objet est simultanément en retour et composant de kit. | **H** | Même racine que D-05 : un seul état de gestion à la fois. |
| D-35 | Consommables | Aucun **mouvement de stock** n'existe, alors que `last` (dernier mouvement) est affiché. La couverture fonctionnelle « mouvements de consommables » n'est pas représentée dans le prototype. | M | Ajouter un jeu de mouvements et un écran/onglet dédié, ou retirer la colonne. |
| D-36 | Consommables | Statuts `OK`/`ALERTE` conformes aux seuils (8>5, 2≤10, 240>50, 4≤6) : **cohérent**. | ✔ | — |

---

## 9. Inventaires

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-37 | INV-2026-11 | `trouves = 9` et `ecarts = 3` alors que les 12 relevés donnent **8 trouvés** et **4 écarts**. | **H** | Recalculer les agrégats depuis les lignes (et le faire calculer par la base en phase cible). |
| D-38 | INV-2026-11 | Deux objets « trouvés » hors périmètre : EQP-0002 (Aného) et EQP-0007 (Kara) dans une campagne « Entrepôt central ». | M | Les marquer `ECART_LOCALISATION` ou les sortir du périmètre. |
| D-39 | INV-2026-10 | `attendu 6 / trouvés 6 / écarts 0` pour **une seule** ligne de relevé. | **H** | Fournir les 6 lignes ou corriger les compteurs. |
| D-40 | INV-2026-09 | `attendu 4 / trouvés 3 / écarts 1` pour **une seule** ligne. | **H** | Idem. |
| D-41 | INV-2026-09 | EQP-0005 « trouvé » à l'atelier alors que sa localisation est le prestataire TechnoFix. | M | Marquer l'écart de localisation. |

---

## 10. Référentiels

| ID | Objet | Anomalie | Grav. | Correction proposée |
|---|---|---|---|---|
| D-42 | CAT-05 | Compteur 2, réel 3 (EQP-0006, 0012, 0014). | B | Calculer, ne pas stocker. |
| D-43 | CAT-06 | Compteur 2, réel 1 (EQP-0016). | B | Idem. |
| D-44 | CAT-07 « Kits biométriques » | Compte **4 kits** dans une colonne intitulée « Équipements ». | M | Séparer « équipements » et « kits », ou renommer la colonne. |
| D-45 | LOC-01/02/03 | Compteurs 7 / 4 / 2 face à 6 / 6 / 0 équipements réels ; la définition (objets, kits ?) n'est pas stable. | M | Décider la définition et calculer par requête. |
| D-46 | TEAM-04 | `members = 2` pour un seul membre rattaché (MBR-008). | B | Corriger le compteur ou rattacher le second membre. |

---

## 11. Indicateurs affichés vs données réelles

| Indicateur | Affiché | Réel | Verdict |
|---|---|---|---|
| Équipements | 16 | 16 | ✔ |
| Disponibles | 6 | 6 | ✔ (mais inclut EQP-0012 perdu — cf. D-01) |
| Affectés | 1 | 1 | ✔ |
| Dans un kit | 5 | 5 | ✔ |
| En transit | 1 | 1 | ✔ |
| En maintenance | 2 | 2 | ✔ |
| **Kits incomplets** | **1** | **2** (KIT-0002 3/4, KIT-0004 1/4) | ✘ **D-47** : le calcul ne compare pas au modèle ; KIT-0004 est compté complet avec 1 composant sur 4. |
| Litiges ouverts | 2 | 2 | ✔ |
| Alertes stock | 2 | 2 | ✔ |
| Badges nav. (1 exclusion, 1 départ, 2 litiges, 2 retours, 2 alertes) | 1/1/2/2/2 | identiques | ✔ |
| Barre de complétude KIT-0004 | `1/1` 100 % | `1/4` du modèle | ✘ même défaut que D-47 |

---

## 12. Zoom sur la chaîne illustrative demandée

**EQP-0009 → RET-0044 → RES-0011 → LIT-0042**

| Étape | Donnée | Verdict |
|---|---|---|
| Équipement | Caméra Nikon D3500, `presence = PRESENT`, `statut = DANS_KIT`, kit KIT-0001 | Devrait être `NON_LOCALISE` (D-03) |
| Réception | RCP-0003 (MAN-2026-013) : `EQP-0009 = ABSENT` | Cohérent avec l'absence |
| Retour | RET-0044, affectation AFF-0002, composant `ABSENT`, `resolution = RES-0011`, retour `CLOTURE` | Cohérent en interne |
| Résolution | RES-0011, `RETOUR_PHYSIQUE`, pièce `RCP-0003`, statut `RESOLU` | Cohérent, mais la réception citée ne contient pas de restitution physique de l'objet |
| Litige | LIT-0042 `ABSENT`, `EN_COURS`, priorité haute, ouvert le 2026-11-16 | **Incohérent** : le composant est résolu et le retour clos, le litige devrait être clos (D-28) |
| Manifeste | MAN-2026-013 `RECEPTIONNE` | Cohérent |

**Conclusion** : la chaîne est *presque* crédible, mais elle s'arrête à mi-chemin — l'objet reste « présent dans un kit » et le litige reste ouvert alors que tout le reste indique une résolution terminée. C'est exactement le type d'incohérence qu'un trigger d'intégrité et des vues calculées empêcheront en phase cible.

---

## 13. Corrections proposées (non appliquées)

**Principe** : reconstruire le jeu fictif de façon **dérivée** — chaque fiche équipement devient la conséquence de ses affectations, kits, retours et résolutions, au lieu d'être saisie indépendamment.

1. **Source unique de vérité par objet** : pour chaque `EQP-xxxx`, calculer `kit`, `affectation`, `statut` depuis les collections, puis réécrire `DATA.equipments`.
2. **Composition des kits depuis les équipements** (`equipment.kit`), jamais l'inverse, et vérification du type attendu par le modèle.
3. **Compteurs de référentiels supprimés** (catégories, emplacements, équipes) au profit d'un calcul à l'affichage.
4. **Inventaires** : générer `attendu/trouvés/écarts` depuis les lignes ; n'inventer aucune ligne manquante sans la décrire.
5. **Chaînes closes** : un retour clos ⇒ affectation close ⇒ litige clos ⇒ résolution terminale. Une seule chaîne par composant.
6. **Manifestes** : un seul état à la fois (brouillon sans départ ni réception ; scellé sans exclusion en attente ; réceptionné avec départ).
7. **Ajouter un script de vérification** (hors runtime) qui rejoue les 32 contrôles et échoue si une incohérence apparaît — préfiguration des tests d'intégrité serveur.

**Décision demandée** : autoriser la réécriture du jeu fictif selon ces règles. Tant qu'elle n'est pas donnée, le prototype reste en l'état, avec les anomalies ci-dessus.
