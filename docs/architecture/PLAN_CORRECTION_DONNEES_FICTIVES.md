# Plan de correction des données fictives

**Objet :** planifier la correction des anomalies de `prototype/atos-inventory-prototype.html`.
**Statut :** planification. **Aucune donnée du prototype n'a été modifiée.** La correction effective interviendra après validation de ce plan.

**Source des anomalies :** `DATA_FIXTURE_AUDIT.md`, contrôle automatisé (32 constats) + revue manuelle.
**Décompte consolidé :** 41 anomalies distinctes (D-01 à D-46, hors 5 constats positifs) + 1 défaut d'indicateur (D-47) = **42 corrections**, dont **5 constats positifs à préserver** (D-17, D-22, D-23, D-33, D-36).

> Le rapport initial annonçait « 40 anomalies ». Le recomptage donne **41** identifiants d'anomalie (D-35, couverture manquante des mouvements de consommables, n'avait pas été intégré au décompte de synthèse). L'écart est signalé, pas masqué.

---

## 1. Principe directeur : inverser la source de vérité

Aujourd'hui chaque fiche est saisie indépendamment, d'où les contradictions. La correction doit **dériver** les champs :

| Champ | Source de vérité proposée |
|---|---|
| `equipments.kit` | `kit_equipments` (composition réelle) |
| `equipments.aff` | `assignments` non close |
| `equipments.statut` | dérivé : affecté > dans kit > en transit > en maintenance > disponible/retiré |
| `equipments.presence` | dérivé des constats (dernier constat `ABSENT`/`REFUSE` ⇒ `NON_LOCALISE`) |
| `kits.components` | `equipments.kit` |
| `kits.present/manquants` | calculés depuis les composants et le modèle |
| `assignments.mouvement` | `movements` du même objet, même période |
| `manifests.lignes/exclusions` | `manifestLines` + `exclusions` |
| `receptions.*` | `receptionLines` + manifeste |
| `inventories.trouves/ecarts` | `inventoryLines` |
| `categories.count`, `locations.items`, `teams.members` | calculés, jamais stockés |

**Gain** : les 42 corrections deviennent pour la plupart des conséquences automatiques, et le contrôle de cohérence peut être rejoué à volonté.

---

## 2. Lots de correction

### Lot P0 — incohérences métier majeures (19)

| ID | Description | Écrans | Règle | Correction | Impact | Test de non-régression |
|---|---|---|---|---|---|---|
| D-01 | EQP-0012 `PERDU` + `DISPONIBLE` | Équipements, Dashboard | `PERDU/VOLE ⇒ statut ∉ {DISPONIBLE,AFFECTE,DANS_KIT}` | `statut = RETIRE`, présence inchangée | Disponibles 6 → 5 ; KPI recalculé | Aucun équipement `PERDU` en `DISPONIBLE` |
| D-03 | EQP-0009 `PRESENT` alors qu'absent en réception et au retour | Équipements, Réceptions, Retours, Litiges | la présence suit les constats | `presence = NON_LOCALISE`, hors kit | Dashboard « présents » −1 | Aucun `PRESENT` sur un objet constaté absent |
| D-04 | EQP-0006 `DANS_KIT` après `REFUSE` + régularisation | Équipements, Kits, Retours | un objet régularisé ne reste pas dans un kit | sortir du kit, `statut = DISPONIBLE` | KIT-0001 composition 4 → 3 | EQP-0006 sans kit |
| D-05 | EQP-0007 dans un kit **et** en retour **et** en maintenance | Équipements, Kits, Retours, Maintenance | un seul état de gestion | retirer de KIT-0003 ; garder `EN_MAINTENANCE` + retour clos ou supprimé | KIT-0003 incomplet ; MNT-0030 cohérent | Un objet ne figure que dans un flux |
| D-06 | KIT-0002 : composants non rattachés (`kit=""`, `DISPONIBLE`) | Kits, Équipements | la composition réelle lie les objets | rattacher les 4 (sauf D-04) ou réduire la composition | KIT-0002 redevient 3/4 ou 4/4 selon choix | Chaque composant d'un kit a `kit = ce kit` |
| D-07 | KIT-0003 : libellés faux (switch dit « portable », portable dit « scanner ») | Kits, Équipements | le libellé décrit l'objet réel | corriger les libellés **et** la composition | Composition de KIT-0003 modifiée | Libellé = nom de l'équipement |
| D-08 | KIT-0003 affiché complet sans scanner | Kits, Dashboard | complétude par **type attendu** | reconstituer portable + scanner + routeur | KIT-0003 incomplet | `present/attendu` par catégorie |
| D-09 | KIT-0004 : 1 composant sur 4, affiché 100 % | Kits, Dashboard | idem | afficher `1/4`, compter incomplet | Kits incomplets 1 → 2 | Barre = présents / attendus du modèle |
| D-13 | AFF-0005 `ACTIVE` avec retour ouvert | Affectations, Retours | retour ouvert ⇒ `RETOUR_EN_COURS` | passer AFF-0005 en `RETOUR_EN_COURS` | Statut d'affectation modifié | Aucune affectation `ACTIVE` avec retour non clos |
| D-18 | EQP-0007 expédié **et** exclu (MAN-2026-014 / EXC-0008) | Manifestes, Exclusions | expédié XOR exclu | supprimer l'un des deux | Lignes/exclusions du manifeste | Aucun objet dans les deux |
| D-19 | Exclusion `EN_ATTENTE` sur manifeste `SCELLE` | Manifestes, Exclusions | exclusion validée avant scellement | valider ou rejeter EXC-0008 avant le scellement | Date de scellement / statut d'exclusion | Aucune exclusion en attente sur manifeste scellé |
| D-20 | MAN-2026-012 `BROUILLON` mais réceptionné (RCP-0004) et départ planifié | Manifestes, Réceptions, Départs | réception ⇒ manifeste scellé + départ | sceller au 2026-11-30, réception au 2026-12-03 | Statuts du manifeste et du départ | Aucune réception sur manifeste non scellé |
| D-24 | RCP-0003 : constat `REFUSE` sur EQP-0006 **exclu** | Réceptions, Manifestes | on ne constate que l'embarqué | retirer la ligne de constat | RCP-0003 → 3 lignes | Chaque ligne de constat ∈ lignes incluses |
| D-27 | EQP-0007 dans deux retours ouverts (RET-0045, RET-0046) | Retours, Litiges | un composant = un retour ouvert | retirer EQP-0007 de RET-0046 | Composition de RET-0046 | Un objet dans un seul retour ouvert |
| D-28 | RET-0044 clos + RES-0011 résolu + LIT-0042 `EN_COURS` | Litiges, Retours, Résolutions | résolution terminale ⇒ litige clôturable | clôturer LIT-0042 avec décision et date | Litiges ouverts 2 → 1 | Aucun litige ouvert sur constat résolu |
| D-34 | MNT-0030 ouvert sur EQP-0007 déjà en retour | Maintenance, Retours | un état à la fois | fermer MNT-0030 ou retirer du retour | Statut maintenance | Pas de maintenance ouverte sur objet en retour |
| D-37 | INV-2026-11 : 9 trouvés / 3 écarts annoncés pour 8 / 4 | Inventaires, Dashboard | agrégats calculés | recalculer depuis les lignes | Compteurs de campagne | `trouves == count(TROUVE)` |
| D-39 | INV-2026-10 : 6/6/0 pour 1 seule ligne | Inventaires | idem | générer les 5 lignes manquantes **ou** corriger les totaux | Campagne clôturée cohérente | idem |
| D-40 | INV-2026-09 : 4/3/1 pour 1 seule ligne | Inventaires | idem | idem | idem | idem |
| D-47 | Dashboard : « Kits incomplets = 1 » au lieu de 2 | Dashboard, Kits | complétude vs modèle | recalculer via `present/attendu` | KPI 2 | KPI == calcul |

### Lot P1 — références, liens et agrégats (18)

| ID | Description | Écrans | Règle | Correction | Impact | Test |
|---|---|---|---|---|---|---|
| D-02 | EQP-0010 localisé à Kara alors qu'« en transit » | Équipements, Mouvements | transit ⇒ pas encore à destination | localiser à l'entrepôt tant que non réceptionné | Emplacements/transit | Objet en transit hors destination |
| D-10 | KIT-0004 composant libellé « portable » = trépied | Kits | libellé = objet | corriger le libellé | Composition | Libellé exact |
| D-11 | KIT-0001 `aff=AFF-0002` (clôturée) + `DANS_KIT` après retour clos | Kits, Affectations | pas d'affectation close référencée | vider `aff`, statut `DISPONIBLE` | Fiche kit | Aucune réf. à une affectation close |
| D-12 | Modèle MOD-ENR-01 : écart modèle/kit non signalé | Modèles, Kits | afficher l'écart | ajouter « 2 kits dont 1 incomplet » | Fiche modèle | Compteur par modèle |
| D-14 | AFF-0001 → `MOV-2026-0041` inexistant | Affectations | FK valide | créer le mouvement ou `—` | Liste affectations | Toute réf. existe |
| D-15 | AFF-0005 → `MOV-2026-0061` (maintenance EQP-0005) | Affectations | lien correct | pointer `MOV-2026-0062` | Fiche affectation | Mouvement = même objet |
| D-16 | AFF-0003 → `MOV-2026-0062` (kit) au lieu du retour EQP-0007 | Affectations | lien correct | pointer `MOV-2026-0063` | Fiche affectation | idem |
| D-21 | MAN-2026-013 `lignes=4` dont 1 exclue | Manifestes | sémantique du compteur | compter les lignes incluses | Colonne Lignes | `lignes == included` |
| D-25 | RCP-0001 → `MAN-2026-010` inexistant | Réceptions | FK valide | rattacher à un manifeste réel ou retirer | Liste réceptions | Toute réf. existe |
| D-26 | RCP-0001 `A_CONFIRMER` sans mécanisme | Réceptions | constat explicite | documenter la confirmation attendue | Fiche réception | Constat affiché comme non résolu |
| D-29 | RES-0013 et RES-0014 sur EQP-0007 | Résolutions | une résolution terminale | supprimer l'une, garder l'autre en `EN_COURS` | Liste résolutions | Une seule terminale par constat |
| D-30 | RES-0013 rattachée au mauvais constat | Résolutions | lien au constat d'origine | rattacher à RET-0045 | Détail résolution | Constat cohérent |
| D-31 | RET-0044 clos, AFF-0002 close, KIT-0001 encore affecté | Retours, Kits | chaîne refermée | même correctif que D-11 | Kit | Chaîne close |
| D-32 | LIT-0043 sur EQP-0007 avec deux résolutions | Litiges | un litige par constat | rattacher à un constat unique | Litiges | Rattachement unique |
| D-35 | Aucun mouvement de consommable alors que `last` est affiché | Consommables | un mouvement justifie le stock | ajouter 3 mouvements d'exemple | Colonne « dernier mouvement » | `last` = dernier mouvement |
| D-38 | INV-2026-11 : objets « trouvés » hors périmètre | Inventaires | périmètre respecté | marquer `ECART_LOCALISATION` | Relevés | Objet trouvé dans son périmètre |
| D-41 | INV-2026-09 : EQP-0005 trouvé à l'atelier alors qu'il est chez le prestataire | Inventaires | cohérence de localisation | marquer l'écart | Relevés | idem |
| D-44 | CAT-07 « Kits biométriques » compte 4 kits en colonne « Équipements » | Catégories | séparer équipements et kits | deux colonnes | Écran catégories | Compteurs distincts |
| D-45 | LOC-01/02/03 : compteurs 7/4/2 vs 6/6/0 | Emplacements | compteur calculé | recalculer (et définir « objets ») | Écran emplacements | Compteur = objets localisés |

### Lot P2 — compteurs et libellés (4)

| ID | Description | Écrans | Correction | Test |
|---|---|---|---|---|
| D-42 | CAT-05 : 2 au lieu de 3 | Catégories | recalculer | compteur exact |
| D-43 | CAT-06 : 2 au lieu de 1 | Catégories | recalculer | compteur exact |
| D-46 | TEAM-04 : 2 membres pour 1 | Équipes | recalculer ou rattacher un membre | compteur exact |
| — | `nextRef` produit des formats incohérents (`MOD-ENR-0004`) | Modèles, Consommables | aligner le format sur les données existantes | référence conforme au motif |

### Constats positifs à préserver (aucune correction)
D-17 (AFF-0004 cohérente), D-22 (EXC-0006 rejetée ↔ ligne incluse), D-23 (MAN-2026-011 chaîne complète), D-33 (LIT-0041 clôturé avec résolution), D-36 (statuts de stock conformes aux seuils). **Ces cinq cas servent de témoins** : si une correction les casse, la correction est fautive.

---

## 3. Ordre d'application (dépendances)

```
1. Référentiels (catégories, emplacements, équipes, membres)   → compteurs calculés
2. Équipements (axes, kit, affectation, présence)
3. Kits + composition réelle (depuis equipments.kit)
4. Affectations (statuts) → mouvements liés
5. Manifestes (lignes, exclusions) → départs
6. Réceptions (constats cohérents avec les manifestes)
7. Retours → résolutions → litiges
8. Maintenances
9. Consommables + mouvements
10. Inventaires (relevés puis agrégats)
11. Journal d'audit (recaler les références)
12. Vérification finale
```

Ne pas corriger les litiges avant les retours : un litige dépend d'un constat.

---

## 4. Contrôle de non-régression

Le script de contrôle exécuté dans la page lors de l'audit (32 vérifications) devient un **test de recette** à conserver, avec 4 contrôles supplémentaires :

| # | Contrôle | Attendu |
|---|---|---|
| 1-32 | Contrôles existants (axes, kits, affectations, manifestes, réceptions, retours, litiges, maintenance, consommables, inventaires, équipes, référentiels, audit) | **0 anomalie** |
| 33 | `kits.present / attendu` calculé par catégorie, pas par nombre de lignes | conforme au modèle |
| 34 | Aucun objet dans deux flux (kit / retour / affectation / maintenance) | 0 |
| 35 | Chaînes closes : retour clos ⇒ affectation close ⇒ litige clos | 0 écart |
| 36 | Chaque compteur affiché == compteur calculé | 0 écart |

**Exécution prévue** : dans le navigateur, sur la page du prototype, sans écriture en base. Aucun de ces contrôles n'a été rejoué depuis la proposition de correction (puisque rien n'a été corrigé).

---

## 5. Définition de « terminé »

- 41 anomalies + D-47 corrigées, 5 témoins intacts.
- Les 36 contrôles renvoient 0 anomalie.
- Aucun écran ne présente une valeur contredite par un autre écran.
- Le prototype n'a **pas** changé de fonctionnalités (aucun écran ajouté ou supprimé).
- `node --check` reste OK, console vide, navigation 25/25.

**Aucune de ces corrections n'est appliquée à ce jour.** Elles attendent une autorisation explicite, conformément à la consigne.
