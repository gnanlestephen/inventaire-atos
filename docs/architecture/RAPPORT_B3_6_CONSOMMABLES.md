# Rapport B3.6 — gestion des consommables

Date : 2026-12-09
Périmètre : B3.6 uniquement. Aucune migration réelle, aucune base de production
touchée. Les tests utilisent une base SQLite temporaire.

## Modèle utilisé

Tables existantes du schéma cible, sans modification :

- `consumables` (`reference`, `name`, `category`, `unit`, `quantity`,
  `min_quantity`, `location_id`, horodatages) ;
- `consumable_movements` (`type`, `quantity_delta`, `quantity_after`, `reason`,
  `operator_id`, `created_at`) ;
- trigger `T-17` : vérifie `quantity_after` puis met à jour `consumables`.

Un consommable n'est **pas** un équipement sérialisé : pas de numéro de série,
pas de fiche d'équipement, pas d'affectation individuelle.

## Fonctions livrées

- création et consultation des consommables ;
- consultation des catégories **réellement utilisées** (pas de table de
  catégories distincte dans le schéma cible) ;
- liste paginée avec recherche, filtre catégorie, emplacement et seuil ;
- fiche avec état de stock calculé : `RUPTURE`, `ALERTE`, `OK` ;
- entrée de stock, sortie de stock, ajustement ;
- historique des mouvements par consommable et global, filtrable par type,
  emplacement et période ;
- indicateurs de stock (`/consumables/summary`) ;
- audit de chaque création, modification et mouvement.

## Règles appliquées

- Le stock initial est toujours 0. Toute quantité vient d'un mouvement daté et
  attribué à un auteur. Aucune quantité n'est acceptée en création.
- `SORTIE` et ajustement négatif sont refusés si le stock deviendrait négatif
  (`422`, règle `STOCK_INSUFFISANT`).
- `AJUSTEMENT` est réservé à ADMINISTRATEUR / GESTIONNAIRE et exige un motif
  d'au moins 3 caractères.
- `ENTREE` / `SORTIE` sont ouvertes à ADMINISTRATEUR, GESTIONNAIRE,
  MAGASINIER. TECHNICIEN et LECTEUR sont en lecture seule.
- Chaque mouvement s'exécute en `BEGIN IMMEDIATE` : lecture du stock, calcul,
  insertion, audit. Un refus ne laisse ni mouvement ni quantité modifiée.
- La quantité n'est jamais recalculée à la lecture.

## Paramètres métier non définis (non inventés)

- aucune règle de réservation de stock ;
- aucun seuil d'alerte autre que `min_quantity`, colonne déjà présente ;
- aucune règle de réapprovisionnement automatique ;
- aucune règle de sortie liée à un kit ou à une affectation.

Ces points restent à arbitrer avant toute automatisation.

## Vérifications

`npm run test:b3-6` : 41 vérifications, dont entrées/sorties, refus de sortie
incohérente, atomicité, ajustement et permissions. Toutes réussissent.
