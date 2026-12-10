# Revue finale du prototype — ATOS INVENTORY

**Fichier examiné :** `prototype/atos-inventory-prototype.html` (1 979 lignes, version post-refonte légère).
**Date :** 08/12/2026.
**Portée :** revue complète du HTML, du CSS, du JavaScript, des 25 écrans et de leurs sous-vues, des parcours métier, du menu mobile, de la gestion des rôles simulés, de l'accessibilité et de la cohérence des données.
**Contrainte respectée :** aucune modification du schéma SQLite, du backend, de la base `.data/inventaire.db*`. Seules des corrections UI ont été appliquées au prototype.

## 1. Méthode

- Lecture intégrale du fichier (HTML + CSS + script).
- Extraction du script et contrôle syntaxique : `node --check` → **SYNTAX OK**.
- Vérification dans la Preview (`http://127.0.0.1:51638/atos-inventory-prototype.html`) :
  - parcours automatisé de toutes les 18 entrées de navigation et de leurs onglets ;
  - capture des erreurs console : **0 erreur** ;
  - test du menu mobile à 420 px et 900 px (ouverture, fermeture, navigation, débordement) ;
  - vérification des états vides, des compteurs dérivés, des workflows critiques.
- Contrôle des valeurs des trois axes par rapport à `docs/architecture/schema.cible.proposition.sql` (CHECK attendus).

## 2. Synthèse

| Catégorie | Résultat |
|---|---|
| Syntaxe HTML/CSS/JS | OK |
| 25 écrans fonctionnels + sous-onglets | 25/25 présents, sans erreur console |
| État vide par défaut | Conforme (0 équipement, message d'invitation, CTA) |
| Mode démonstration isolé | Conforme (bascule, confirmation avant perte de données) |
| Tableau de bord 4 indicateurs | Conforme, KPI masqués si parc vide |
| Graphiques | Uniquement dans Rapports (barres CSS) |
| Trois axes équipement | **Corrigé** pour respecter strictement les valeurs cibles |
| Menu mobile 420 px | **Corrigé** (débordement horizontal supprimé) |
| Rôles simulés | **Corrigé** (permission `exclusions` manquante pour MAGASINIER) |
| Cohérence des données | **Corrigé** (détails qui lisaient des champs calculés absents de la source) |

## 3. Les trois axes d'un équipement (point critique)

### 3.1. Valeurs attendues (cible)

| Axe | Valeurs |
|---|---|
| `etat_physique` | `NEUF`, `BON`, `USAGE`, `A_REPARER`, `HORS_SERVICE` |
| `presence` | `PRESENT`, `NON_LOCALISE`, `PERDU`, `VOLE` |
| `statut_gestion` | `DISPONIBLE`, `AFFECTE`, `DANS_KIT`, `EN_TRANSIT`, `EN_MAINTENANCE`, `RETIRE` |

### 3.2. État avant correction

- L'interface stockait l'état physique sous forme de libellés français (`"Bon"`, `"À réparer"`, `"Hors service"`, `"Usé"`, `"Neuf"`), incompatibles avec le CHECK cible.
- La présence n'offrait que `PRESENT` / `NON_LOCALISE` (manquait `PERDU` et `VOLE`).
- La fiche équipement présentait un axe « Rattachement » (kit ou équipe) **à la place** de l'axe « État physique », qui n'apparaissait qu'en fait secondaire. Cela confondait l'état physique avec le rattachement relationnel, ce que la mission interdit.

### 3.3. Corrections appliquées

- `eqCondition` est désormais une liste `{ v, l }` aux codes canoniques ; la valeur par défaut du formulaire est `"BON"`.
- `presenceChoices` propose les 4 valeurs canoniques avec libellés français.
- La fiche équipement affiche désormais **trois axes distincts** : État physique, Présence, Statut de gestion. Le rattachement (kit ou bénéficiaire d'affectation) est présenté comme un **fait relationnel complémentaire** dans la grille de faits, jamais comme un axe.
- Les données de démonstration utilisent les codes canoniques (`BON`, `A_REPARER`, `HORS_SERVICE`).
- Les transitions métier forcent désormais les codes canoniques : réforme → `HORS_SERVICE`, maintenance clôturée ne réécrase plus l'état physique (correction d'une perte de données).

## 4. Parcours métier revus

| Parcours | Vérification |
|---|---|
| Création d'un équipement | OK — code unique, champs essentiels obligatoires, complémentaires dans un panneau repliable |
| Création d'un kit / composition | OK — ajout et retrait de composants ; le retrait libère l'équipement |
| Affectation | OK — unicité de l'affectation active vérifiée (`assigneeOf`) |
| Transfert | OK (via mouvements) |
| Manifeste : création → scellement → départ → réception | OK — scellement fige le contenu, départ obligatoire avant réception |
| Départ physique | **Corrigé** — les composants passent en `EN_TRANSIT` |
| Réception complète / partielle / avec réserve | OK — constat par composant, ouverture d'un litige sur `ABSENT`/`REFUSÉ`, statuts mis à jour (`DANS_KIT` si reçu) |
| Retour d'affectation | OK |
| Résolution d'un composant | OK — résolution terminale unique par composant ; `RÉFORME` justifiée obligatoire |
| Clôture d'un litige | OK — décision obligatoire |
| Réforme | OK — `RETIRE` + `HORS_SERVICE` |
| Maintenance | OK — ouverture et clôture ; l'état physique n'est plus écrasé à la clôture |
| Entrée / sortie de consommables | OK — refus si stock insuffisant |
| Inventaire physique | **Corrigé** — possibilité de relever un constat (`TROUVÉ` / `ÉCART` / `NON TROUVÉ`) par ligne |
| Gestion des utilisateurs | OK — protection du dernier administrateur actif |
| Menu mobile | **Corrigé** — voir §5 |

### 4.1. Cohérence des compteurs

- Le tableau de bord dérive ses 4 KPI de `S.equipments` (`total`, `DISPONIBLE`, `AFFECTE`, `pendingOps()`).
- Les listes filtrent sur les mêmes données ; `__src` pointe vers l'objet source pour que les actions de fiche mutent la bonne instance (correction antérieure conservée).
- Aucune valeur préprogrammée n'est affichée lorsque les données sont vides : l'état vide affiche `Aucun équipement enregistré pour le moment.` et un CTA.

## 5. Menu mobile

- **Défaut constaté :** débordement horizontal de 29 px à 420 px (tableau des équipements trop large).
- **Correction :** ajout de `.panel { overflow-x: auto; }` dans la media query `max-width: 900px`. Le débordement document est désormais de 0 px.
- Ouverture / fermeture / navigation : le clic sur un élément de navigation ferme le menu (`go()` retire `.on`) ; ajout d'une fermeture au clic hors menu et à la touche `Échap`.
- Les groupes repliables fonctionnent au clavier (boutons natifs) ; `aria-expanded` reste un point d'amélioration mineur (voir §7).

## 6. Anomalies corrigées pendant la revue

| # | Gravité | Description | Correction |
|---|---|---|---|
| 1 | Majeure | État physique stocké en libellés français, incompatible avec le schéma cible | Codes canoniques `NEUF/BON/USAGE/A_REPARER/HORS_SERVICE` |
| 2 | Majeure | Présence incomplète (`PERDU`, `VOLE` absents) | 4 valeurs canoniques |
| 3 | Majeure | Axe « Rattachement » substitué à l'axe « État physique » | 3 axes stricts + rattachement en fait relationnel |
| 4 | Majeure | Débordement horizontal à 420 px | `overflow-x: auto` sur `.panel` en mobile |
| 5 | Moyenne | Détails de liste lisant des champs calculés (`__src` absent) → `undefined` | Recalcul dans le détail (catégorie, emplacement, affectation, mouvement, réception, maintenance, litige, équipe, personne) |
| 6 | Moyenne | Permission `exclusions` absente de `MAGASINIER` (incohérence avec la matrice cible) | Ajout dans `PERMS` |
| 7 | Moyenne | Composants ne passaient pas en `EN_TRANSIT` au départ physique | Mise à jour dans `declareDeparture` |
| 8 | Moyenne | Réception ne remettait pas les composants en `DANS_KIT` | Mise à jour dans `receiveManifest` |
| 9 | Moyenne | Retrait d'un composant de kit impossible | Action « Retirer un composant » ajoutée |
| 10 | Moyenne | Aucun relevé d'écart possible dans un inventaire | Action « Relever un constat » ajoutée |
| 11 | Moyenne | Résolution de retour ne proposait qu'un composant à la fois | Un bouton par composant non résolu |
| 12 | Moyenne | Clôture d'un retour ne libérait pas le kit affecté | Libération du kit dans `closeReturn` |
| 13 | Moyenne | Maintenance clôturée écrasait l'état physique à « Bon » | Conservation de l'état physique |
| 14 | Mineure | `facts()` injectait le HTML sans échappement (risque XSS sur données saisies) | Échappement par défaut + helper `raw()` pour le HTML volontaire |
| 15 | Mineure | Bascule démonstration pouvait effacer des données sans confirmation | Confirmation si des données existent |
| 16 | Mineure | Exclusion de composant ne permettait pas de choisir le composant | Formulaire de sélection ajouté |

## 7. Points restants (non bloquants)

- **Accessibilité :** les lignes de tableau ne sont pas focusables au clavier (`tr` sans `tabindex`/`role="button"`), pas de piège de focus dans les modales, pas d'`aria-expanded` sur les groupes de navigation. À traiter lors de l'intégration réelle avec un composant accessible.
- **Audit trail :** l'acteur est figé à « Ama Kossi » même en rôle simulé ; acceptable pour le prototype mono-utilisateur.
- **Raccourcis de workflow :** la clôture directe d'une affectation (sans retour) reste possible ; à arbitrer avec le métier (voir `POINTS_METIER_A_ARBITRER.md`).
- **Mouvement de type MAINTENANCE** ne crée pas d'ordre de maintenance : incohérence documentée, à trancher.
- **Clôture d'un litige** ne modifie pas la présence/statut de l'équipement : comportement volontaire à confirmer.
- **Références générées** par longueur de tableau (`length + 1`) : acceptable en prototype, à remplacer par un compteur transactionnel côté backend.
- **Sécurité du prototype :** aucune (données en mémoire, rôle simulé côté client) ; le prototype n'est pas destiné à la production.

## 8. Preuves vérifiables

- `node --check` sur le script extrait : **SYNTAX OK**.
- Parcours automatisé des 18 vues + onglets : **0 erreur console**.
- État vide : 0 KPI affichés, message d'invitation et CTA présents.
- Mode démonstration : KPI 8 / 3 / 1 / 2, alertes (litiges, maintenances, stocks, kits), 2 panneaux.
- Menu mobile 420 px : débordement horizontal = 0 px après correction.
- Workflow manifeste complet (création → scellement → départ → réception avec réserve → litige) : vérifié sans erreur.
- Workflow retour (clôture refusée sans résolution, réforme sans justification refusée puis acceptée, équipement → `RETIRE`) : vérifié.

## 9. Fichiers touchés

- `prototype/atos-inventory-prototype.html` : seul fichier modifié (corrections UI listées au §6).
- Aucune modification de `.data/inventaire.db`, `.db-wal`, `.db-shm`, `db/schema.sql`, `src/`, `public/`.
