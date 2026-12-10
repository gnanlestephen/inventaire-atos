# Catalogue proposé — triggers, vues et contraintes SQL

**Statut : spécification, non exécutée.** Aucun de ces objets n'existe dans une base. Aucun n'a été compilé ni testé par SQLite : **rien ici n'est certifié**. La validation exige une base de recette jetable, créée depuis `schema.cible.proposition.sql`, puis l'exécution des scénarios de test listés.

**Rappel SQLite**
- Les triggers ne peuvent pas modifier `NEW` ; toute valeur dérivée s'écrit en `AFTER` par `UPDATE`.
- `BEFORE UPDATE OF <colonne>` est supporté : utile pour ne déclencher que sur les colonnes concernées.
- `RAISE(ABORT, …)` annule l'instruction et, dans une transaction, la transaction entière.
- Pas de RLS, pas de rôles SQL : la sécurité des accès est **hors base** (voir `API_CIBLE_PROPOSITION.md`).
- Les index partiels (`WHERE …`) sont supportés et sont ici le mécanisme privilégié pour les invariants « un seul actif ».

**Répartition des responsabilités**

| Mécanisme | Emploi |
|---|---|
| `CHECK` / `UNIQUE` / FK | Invariants structurels, toujours actifs, coût nul |
| Index partiels uniques | Unicité conditionnelle (un actif, un ouvert, un terminal) |
| Triggers | Invariants inter-tables et immutabilité |
| Services Node (transactions) | Workflows, numérotation, concurrence, décisions métier |

---

## 1. Triggers proposés

### T-01 — `trg_equipments_axes_coherence`
| Champ | Valeur |
|---|---|
| **Table** | `equipments` |
| **Événement** | `BEFORE UPDATE OF presence, statut_gestion` |
| **Condition** | `NEW.presence IN ('PERDU','VOLE')` **et** `NEW.statut_gestion IN ('DISPONIBLE','AFFECTE','DANS_KIT')` |
| **Action** | `RAISE(ABORT, 'présence incompatible avec le statut de gestion')` ; si `PERDU/VOLE`, exiger aussi `current_kit_id IS NULL` |
| **Règle protégée** | Les trois axes sont indépendants, mais pas arbitrairement combinables : un objet perdu ou volé ne peut pas être disponible, affecté ou dans un kit. |
| **Risque si absent** | Anomalie D-01 du prototype reproduite en production : un objet perdu proposé à l'affectation. |
| **Test** | `UPDATE equipments SET statut_gestion='DISPONIBLE' WHERE presence='PERDU'` → doit échouer ; `SET statut_gestion='RETIRE'` → doit réussir. |

### T-02 — `trg_equipments_kit_consistency`
| Champ | Valeur |
|---|---|
| **Table** | `equipments` |
| **Événement** | `BEFORE UPDATE OF current_kit_id, statut_gestion` |
| **Condition** | `NEW.current_kit_id IS NOT NULL AND NEW.statut_gestion <> 'DANS_KIT'`, ou l'inverse (statut `DANS_KIT` sans kit) |
| **Action** | `RAISE(ABORT, 'kit et statut de gestion incohérents')` |
| **Règle protégée** | Un objet dans un kit est `DANS_KIT` ; un objet `DANS_KIT` appartient à un kit. |
| **Risque si absent** | Composition fantôme (anomalies D-06, D-11). |
| **Test** | Affecter `current_kit_id` sans changer le statut → échec attendu. |

### T-03 — `trg_kit_equipments_sync`
| Champ | Valeur |
|---|---|
| **Table** | `kit_equipments` |
| **Événement** | `AFTER INSERT` ; `AFTER UPDATE OF detached_at` |
| **Condition** | Toujours, sur insertion active et sur détachement |
| **Action** | Insertion : `UPDATE equipments SET current_kit_id=NEW.kit_id, statut_gestion='DANS_KIT'`. Détachement : `current_kit_id=NULL` et `statut_gestion='DISPONIBLE'` si l'objet n'est ni affecté ni en maintenance. |
| **Règle protégée** | La composition réelle et le champ dénormalisé restent synchrones. |
| **Risque si absent** | Divergence entre `kit_equipments` et `equipments.current_kit_id`, donc entre la fiche kit et la fiche équipement. |
| **Test** | Insérer un composant → `current_kit_id` renseigné ; détacher → `NULL`. |

### T-04 — `trg_manifest_lines_immutable`
| Champ | Valeur |
|---|---|
| **Table** | `manifest_lines` |
| **Événement** | `BEFORE INSERT`, `BEFORE UPDATE`, `BEFORE DELETE` |
| **Condition** | Manifeste parent `status <> 'BROUILLON'` |
| **Action** | `RAISE(ABORT, 'manifeste scellé : contenu figé')` |
| **Règle protégée** | Le scellement fige le contenu. |
| **Risque si absent** | On peut ajouter une ligne après scellement et falsifier un départ. |
| **Test** | Sceller, puis `INSERT INTO manifest_lines` → échec. |

### T-05 — `trg_manifest_seal_guard`
| Champ | Valeur |
|---|---|
| **Table** | `manifests` |
| **Événement** | `BEFORE UPDATE OF status` |
| **Condition** | `NEW.status='SCELLE'` et (`seal_number IS NULL` ou aucune ligne incluse ou exclusion `EN_ATTENTE` existante) |
| **Action** | `RAISE(ABORT, 'scellement impossible : …')` |
| **Règle protégée** | On ne scelle pas un manifeste vide ni avec une exclusion non tranchée. |
| **Risque si absent** | Manifeste scellé contenant un objet à la fois expédié et exclu (anomalie D-18/D-19). |
| **Test** | Créer une exclusion `EN_ATTENTE`, tenter le scellement → échec ; valider l'exclusion, resceller → succès. |

### T-06 — `trg_manifest_exclusion_rules`
| Champ | Valeur |
|---|---|
| **Table** | `manifest_exclusions` |
| **Événement** | `BEFORE INSERT` ; `BEFORE UPDATE OF status` ; `AFTER UPDATE OF status` |
| **Condition** | Insertion : manifeste non `BROUILLON` ou objet absent des lignes. Mise à jour : sortie de `EN_ATTENTE` sans `validated_by`/`validated_at`, ou retour vers `EN_ATTENTE`. |
| **Action** | `RAISE(ABORT, …)` ; si `VALIDEE`, `UPDATE manifest_lines SET included=0 WHERE manifest_id=… AND equipment_id=…` |
| **Règle protégée** | Une exclusion est motivée, décidée, validée, et **retire** la ligne ; elle ne coexiste pas avec une expédition. |
| **Risque si absent** | Objet expédié **et** exclu dans le même manifeste. |
| **Test** | Valider EXC sur un manifeste brouillon → la ligne passe `included=0` ; tenter une exclusion sur manifeste scellé → échec. |

### T-07 — `trg_departure_guard`
| Champ | Valeur |
|---|---|
| **Table** | `departures` |
| **Événement** | `BEFORE INSERT` ; `AFTER INSERT` ; `BEFORE UPDATE OF status` |
| **Condition** | Manifeste non scellé, scellé n° différent de `manifests.seal_number`, ou `departed_at < manifests.sealed_at` |
| **Action** | `RAISE(ABORT, 'départ incompatible avec le scellement')` ; après insertion en `A_DEPART` : `UPDATE manifests SET status='EN_TRANSIT'` |
| **Règle protégée** | Pas de départ sans scellement, et le numéro de scellé est unique et concordant. |
| **Risque si absent** | Départ sur brouillon (anomalie D-20), scellés divergents. |
| **Test** | Départ sur `BROUILLON` → échec ; sur `SCELLE` avec bon scellé → succès et manifeste `EN_TRANSIT`. |

### T-08 — `trg_receptions_immutable`
| Champ | Valeur |
|---|---|
| **Table** | `receptions`, `reception_lines` |
| **Événement** | `BEFORE UPDATE`, `BEFORE DELETE` |
| **Condition** | Toujours |
| **Action** | `RAISE(ABORT, 'événement de réception immuable : créez un nouvel événement')` |
| **Règle protégée** | Immutabilité des événements historiques. |
| **Risque si absent** | Correction silencieuse d'un constat, perte de preuve. |
| **Test** | `UPDATE reception_lines SET constat='RECU'` → échec. |

### T-09 — `trg_reception_guard`
| Champ | Valeur |
|---|---|
| **Table** | `receptions` |
| **Événement** | `BEFORE INSERT` |
| **Condition** | Départ inexistant, ou manifeste non scellé, ou `received_at < departures.departed_at` |
| **Action** | `RAISE(ABORT, 'réception sans départ valide')` |
| **Règle protégée** | On ne réceptionne que ce qui est physiquement parti. |
| **Risque si absent** | Réception antérieure au scellement (anomalie D-20). |
| **Test** | Insertion sur manifeste `BROUILLON` → échec. |

### T-10 — `trg_reception_lines_guard`
| Champ | Valeur |
|---|---|
| **Table** | `reception_lines` |
| **Événement** | `BEFORE INSERT` |
| **Condition** | Objet absent de `manifest_lines` pour ce manifeste, ou ligne `included=0` (exclue), ou objet déjà constaté dans cette réception |
| **Action** | `RAISE(ABORT, 'constat sur objet non expédié ou exclu')` |
| **Règle protégée** | On ne constate que des objets réellement embarqués. |
| **Risque si absent** | Anomalie D-24 : refus d'un objet jamais expédié. |
| **Test** | Constater un objet exclu → échec. |

### T-11 — `trg_last_admin_guard`
| Champ | Valeur |
|---|---|
| **Table** | `users` |
| **Événement** | `BEFORE UPDATE OF status, role_id` ; `BEFORE DELETE` |
| **Condition** | L'utilisateur est administrateur actif et c'est le **dernier** administrateur actif, et l'opération le désactive, le rétrograde ou le supprime |
| **Action** | `RAISE(ABORT, 'dernier administrateur actif : opération interdite')` |
| **Règle protégée** | Protection du dernier administrateur. |
| **Risque si absent** | Application sans administrateur, impossible à récupérer depuis l'UI. |
| **Test** | Avec un seul admin actif : `UPDATE users SET status='INACTIF'` → échec ; créer un second admin → succès. |
| **Réserve** | Le comptage dans un trigger n'est pas atomique face à deux écritures concurrentes. SQLite sérialise les écritures (`BEGIN IMMEDIATE`), ce qui limite le risque, mais **le service doit aussi vérifier** avant d'écrire. |

### T-12 — `trg_team_lead_membership`
| Champ | Valeur |
|---|---|
| **Table** | `teams` |
| **Événement** | `BEFORE INSERT`, `BEFORE UPDATE OF lead_member_id` |
| **Condition** | `NEW.lead_member_id IS NOT NULL` et le membre n'appartient pas à cette équipe |
| **Action** | `RAISE(ABORT, 'le responsable doit être membre de l''équipe')` |
| **Règle protégée** | Cohérence équipe / responsable. |
| **Risque si absent** | Responsable fantôme (le prototype affiche déjà un responsable non rattaché dans un cas). |
| **Test** | Nommer un membre d'une autre équipe → échec. |

### T-13 — `trg_return_close_requires_resolutions`
| Champ | Valeur |
|---|---|
| **Table** | `returns` |
| **Événement** | `BEFORE UPDATE OF status` |
| **Condition** | `NEW.status='CLOTURE'` et au moins une `return_lines` avec `constat <> 'PRESENT'` sans résolution `RESOLU` |
| **Action** | `RAISE(ABORT, 'composant non résolu : clôture impossible')` |
| **Règle protégée** | Aucun retour clos avec un composant non traité. |
| **Risque si absent** | Composant absent « oublié », écart de stock définitif. |
| **Test** | Clore RET avec un `ABSENT` non résolu → échec ; après résolution → succès. |

### T-14 — `trg_return_line_guard`
| Champ | Valeur |
|---|---|
| **Table** | `return_lines` |
| **Événement** | `BEFORE INSERT` |
| **Condition** | Objet déjà engagé dans un retour non clos, ou objet non rattaché à l'affectation retournée |
| **Action** | `RAISE(ABORT, 'composant déjà en retour ou hors affectation')` |
| **Règle protégée** | Un composant dans **un seul** retour ouvert. |
| **Risque si absent** | Anomalie D-27 : composant dans deux retours. |
| **Test** | Insérer EQP-0007 dans un second retour ouvert → échec. |

### T-15 — `trg_resolution_guard`
| Champ | Valeur |
|---|---|
| **Table** | `component_resolutions` |
| **Événement** | `BEFORE INSERT`, `BEFORE UPDATE` |
| **Condition** | Type `REGULARISATION` avec justification < 10 caractères ; passage à `RESOLU` sans `closed_at` ; deuxième résolution terminale (doublon de l'index unique) |
| **Action** | `RAISE(ABORT, 'résolution non conforme')` |
| **Règle protégée** | Une résolution terminale unique, justifiée et tracée. |
| **Risque si absent** | Deux issues contradictoires pour un même composant (anomalies D-29). |
| **Test** | Deux `RESOLU` sur le même `retour_composant_origine_id` → le second échoue (index `ux_resolution_retour_terminal`). |

### T-16 — `trg_dispute_closure`
| Champ | Valeur |
|---|---|
| **Table** | `disputes` |
| **Événement** | `BEFORE UPDATE OF status` |
| **Condition** | `NEW.status='CLOTURE'` et (`decision` vide ou `closed_at`/`closed_by` NULL) ; ou réouverture d'un litige clos |
| **Action** | `RAISE(ABORT, 'clôture de litige incomplète')` |
| **Règle protégée** | Clôture explicite, datée, motivée ; pas de réouverture implicite. |
| **Risque si absent** | Litige qui disparaît sans décision (anomalie D-28). |
| **Test** | Clore sans décision → échec ; avec décision + date → succès. |

### T-17 — `trg_consumable_movement_consistency`
| Champ | Valeur |
|---|---|
| **Table** | `consumable_movements` |
| **Événement** | `AFTER INSERT` |
| **Condition** | `NEW.quantity_after <> (SELECT quantity FROM consumables WHERE id=NEW.consumable_id) + NEW.quantity_delta` |
| **Action** | `RAISE(ABORT, 'quantité après mouvement incohérente')`, sinon `UPDATE consumables SET quantity=NEW.quantity_after, updated_at=NEW.created_at` |
| **Règle protégée** | Le stock ne peut pas diverger de son journal. |
| **Risque si absent** | Stock faux, alertes de seuil erronées. |
| **Test** | Entrée de 5 avec `quantity_after` erroné → échec ; cohérent → stock mis à jour. |

### T-18 — `trg_audit_append_only`
| Champ | Valeur |
|---|---|
| **Table** | `audit_log` |
| **Événement** | `BEFORE UPDATE`, `BEFORE DELETE` |
| **Action** | `RAISE(ABORT, 'journal d''audit en ajout seul')` |
| **Règle protégée** | Traçabilité non falsifiable. |
| **Risque si absent** | Un opérateur peut effacer la trace de ses actions. |
| **Test** | `UPDATE audit_log SET actor_id=…` → échec. |

### T-19 — `trg_inventory_lines_frozen`
| Champ | Valeur |
|---|---|
| **Table** | `inventory_lines` |
| **Événement** | `BEFORE INSERT`, `BEFORE UPDATE`, `BEFORE DELETE` |
| **Condition** | Inventaire parent `status='CLOTURE'` |
| **Action** | `RAISE(ABORT, 'campagne clôturée : relevés figés')` |
| **Règle protégée** | Un inventaire clos ne se réécrit pas. |
| **Risque si absent** | Correction a posteriori d'un écart constaté. |
| **Test** | Ajouter un relevé sur campagne close → échec. |

### T-20 — `trg_kit_model_versioning`
| Champ | Valeur |
|---|---|
| **Table** | `kit_model_lines` |
| **Événement** | `BEFORE UPDATE`, `BEFORE DELETE` |
| **Condition** | Le modèle parent est `ACTIF` et au moins un kit réel l'utilise |
| **Action** | `RAISE(ABORT, 'modèle utilisé : créez une nouvelle version')` |
| **Règle protégée** | Un modèle utilisé ne se réécrit pas sous les pieds des kits. |
| **Risque si absent** | Un kit existant devient « incomplet » rétroactivement sans changement physique. |
| **Test** | Supprimer une ligne d'un modèle utilisé → échec. |

### T-21 — `trg_resolution_reforme_effect`
| Champ | Valeur |
|---|---|
| **Table** | `component_resolutions` |
| **Événement** | `AFTER UPDATE OF status` |
| **Condition** | `NEW.status='RESOLU' AND NEW.resolution_type='REFORME'` |
| **Action** | `UPDATE equipments SET etat_physique='HORS_SERVICE', statut_gestion='RETIRE', updated_at=NEW.closed_at WHERE id=NEW.equipment_id` |
| **Règle protégée** | Décision 1 : `REFORME` est une **régularisation**, `RETIRE` est le **statut de gestion** résultant. Les deux ne sont jamais confondus. |
| **Risque si absent** | Un équipement réformé resterait `DISPONIBLE`, donc affectable. |
| **Test** | Résoudre un constat en `REFORME` → l'équipement passe `HORS_SERVICE` + `RETIRE` ; aucune ligne ne contient `REFORME` en `statut_gestion`. |

### T-22 — `trg_manifest_exclusions_immutable`
| Champ | Valeur |
|---|---|
| **Table** | `manifest_exclusions` |
| **Événement** | `BEFORE INSERT`, `BEFORE UPDATE`, `BEFORE DELETE` |
| **Condition** | Manifeste parent `status <> 'BROUILLON'` |
| **Action** | `RAISE(ABORT, 'manifeste scellé : exclusions figées')` |
| **Règle protégée** | Décision 2 : aucune création, modification ni suppression d'exclusion après scellement. |
| **Risque si absent** | Ajout ou retrait d'une exclusion après coup pour justifier un écart de départ. |
| **Test** | Sceller, puis `INSERT`/`UPDATE`/`DELETE` sur `manifest_exclusions` → les trois échouent. |

### Ce qui n'est **pas** confié à un trigger

| Sujet | Raison | Où |
|---|---|---|
| Numérotation des références | Un trigger `BEFORE` ne peut pas écrire `NEW.reference` | service, transaction `BEGIN IMMEDIATE` sur `reference_counters` |
| Calcul des indicateurs (complétude, écarts) | Doit rester dérivable et testable | vues |
| Décisions de workflow (sceller, réceptionner, résoudre, clore) | Dépendent de droits, d'horodatage et d'effets multiples | services Node transactionnels |
| Autorisations | SQLite n'a pas de rôles | middleware serveur |
| Empreinte SHA-256 des pièces | La base ne relit pas le fichier | service de stockage |

---

## 2. Vues proposées

| # | Nom | Objectif | Tables sources | Colonnes exposées | Usage fonctionnel |
|---|---|---|---|---|---|
| V-01 | `v_equipment_overview` | Fiche équipement complète en une lecture | `equipments`, `categories`, `locations`, `kits`, `assignments`, `maintenance_orders`, `disputes` | référence, nom, catégorie, emplacement, 3 axes, kit, affectation, maintenance, litiges ouverts | Écran Équipements, fiche latérale, export |
| V-02 | `v_kit_composition` | Composition réelle d'un kit, historique compris | `kits`, `kit_equipments`, `equipments`, `categories` | kit, équipement, catégorie, dates d'attache/détachement | Fiche Kit, contrôle avant scellement |
| V-03 | `v_kit_completeness` | Écart modèle / réel | `kits`, `kit_models`, `kit_model_lines`, `kit_equipments` | attendu, présent, manquant | Tableau de bord (corrige D-47), écran Kits |
| V-04 | `v_active_assignments` | Affectations non closes avec bénéficiaire lisible | `assignments`, `equipments`, `kits`, `members`, `teams` | objet, type, bénéficiaire, type, statut, dates | Écran Affectations, rapport d'occupation |
| V-05 | `v_manifest_summary` | État complet d'un manifeste | `manifests`, `manifest_lines`, `manifest_exclusions`, `departures`, `receptions`, `equipments`, `kits`, `locations` | statut, scellé, lignes incluses, exclusions, départ, réception | Écrans Manifestes / Départs / Réceptions |
| V-06 | `v_reception_summary` | Agrégats par réception | `receptions`, `reception_lines`, `manifests` | total, reçus, absents, refusés, à confirmer | Écran Réceptions, rapport qualité |
| V-07 | `v_return_progress` | Avancement d'un retour | `returns`, `return_lines`, `component_resolutions`, `assignments` | total, présents, irréguliers, non résolus | Écran Retours, blocage de clôture |
| V-08 | `v_open_disputes` | Litiges ouverts | `disputes`, `equipments` | référence, objet, constat, priorité, ouverture | Écran Litiges, badge de navigation |
| V-09 | `v_stock_alerts` | Consommables sous seuil | `consumables`, `locations` | référence, nom, quantité, seuil, manque | Écran Consommables, KPI |
| V-10 | `v_inventory_summary` | Agrégats de campagne calculés | `inventories`, `inventory_lines`, `locations` | total, trouvés, écarts | Écran Inventaires (corrige D-37/D-39) |
| V-11 | `v_maintenance_open` | Ordres ouverts | `maintenance_orders`, `equipments` | référence, matériel, type, prestataire, statut | Écran Maintenances, KPI |
| V-12 | `v_dashboard_kpis` | Tous les indicateurs du tableau de bord | tables agrégées + `v_kit_completeness` | 10 compteurs | Tableau de bord, badge |
| V-13 | `v_audit_recent` | Derniers événements lisibles | `audit_log`, `users` | horodatage, acteur, module, action, objet, IP | Écran Journal d'audit, export |
| V-14 | `v_equipment_history` | Historique physique d'un équipement | `asset_movements`, `equipments`, `locations` | référence mouvement, type, date, origine, destination, statut | Fiche équipement, onglet historique |
| V-15 | `v_reception_line_detail` | Constat par ligne de réception, lisible | `reception_lines`, `receptions`, `manifests`, `equipments` | réception, manifeste, objet, constat, commentaire | Écran Réceptions, litiges |
| V-16 | `v_resolution_pending` | Constats sans résolution terminale | `return_lines`, `reception_lines`, `component_resolutions`, `equipments` | source, ligne, parent, objet, constat | Alerte de clôture, tableau de bord |

> **Alignement vérifié** : **16 vues** listées ici et **16** `CREATE VIEW` dans `schema.cible.proposition.sql` (`grep -c "^CREATE VIEW"`). La divergence 13 / 12 de la proposition initiale est résolue par l'ajout de `v_audit_recent`, `v_equipment_history`, `v_reception_line_detail` et `v_resolution_pending`.

**Précautions de performance** : toutes ces vues sont des `SELECT` avec sous-requêtes corrélées. Sur 16 lignes, c'est immédiat ; sur plusieurs milliers, il faudra matérialiser certains agrégats ou ajouter des index de couverture. Aucune mesure n'a été faite — **aucune affirmation de performance n'est avancée**.

---

## 3. Scénarios de test à exécuter avant toute validation

À jouer sur une base **de recette jetable**, jamais sur `.data/inventaire.db`.

| # | Scénario | Attendu |
|---|---|---|
| S-01 | Sceller un manifeste vide | refus T-05 |
| S-02 | Sceller avec exclusion en attente | refus T-05 |
| S-03 | Ajouter une ligne après scellement | refus T-04 |
| S-04 | Départ sur manifeste brouillon | refus T-07 |
| S-05 | Réception sans départ | refus T-09 |
| S-06 | Constat sur objet exclu | refus T-10 |
| S-07 | `UPDATE` d'une réception | refus T-08 |
| S-08 | Clore un retour avec composant non résolu | refus T-13 |
| S-09 | Deux résolutions terminales sur le même constat | refus index unique |
| S-10 | Deux litiges ouverts sur le même équipement | refus index unique |
| S-11 | Clore un litige sans décision | refus T-16 |
| S-12 | Désactiver le dernier administrateur | refus T-11 |
| S-13 | Affecter deux bénéficiaires (2 colonnes remplies) | refus CHECK |
| S-14 | Affecter un objet déjà affecté | refus index unique |
| S-15 | Mettre un équipement dans deux kits | refus index unique |
| S-16 | `presence='PERDU'` + `statut='DISPONIBLE'` | refus T-01 |
| S-17 | Mouvement de consommable incohérent | refus T-17 |
| S-18 | `UPDATE` du journal d'audit | refus T-18 |

**Aucun de ces tests n'a été exécuté.** Tant qu'ils ne le sont pas, ce catalogue est une intention, pas une garantie.
