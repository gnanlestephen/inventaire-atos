# Bilan final B3.6 — consommables, rapports, exports

Date : 2026-12-09
Statut : implémenté et testé sur base de recette isolée. En attente de
validation humaine.

## Livré

### Consommables

- `src/backend/consumables.mjs`
- routes `/api/v1/consumables*`
- création, consultation, catégories utilisées, seuil, emplacement
- entrées, sorties, ajustements avec contrôle de stock
- historique filtrable par type, emplacement et période
- audit et transactions atomiques
- trigger T-17 réutilisé, aucune modification de schéma

### Rapports

- `src/backend/reports.mjs`
- 17 rapports sur le parc, les kits, les équipes, les affectations, les
  mouvements, les retours, les résolutions, les litiges, les maintenances, les
  inventaires et les consommables
- indicateurs synthétiques séparés des détails paginés

### Exports

- CSV UTF-8 avec BOM, CRLF, échappement et neutralisation des formules
- permission `reports:export` (ADMINISTRATEUR, GESTIONNAIRE)
- permission de lecture du module vérifiée
- nom de fichier explicite
- export tracé dans `audit_log`

### Permissions

- `consumables:adjust` ajoutée (ADMINISTRATEUR, GESTIONNAIRE)
- `reports:export` appliquée
- cinq rôles vérifiés côté serveur

## Tests

| Suite | Résultat |
|---|---|
| `npm run test:b3-6` | 41/41 |
| `npm run test:b3-5` | 12/12 |
| `npm run test:b3-5-1` | 23/23 |
| `npm run test:b3-5-mp` | 40/40 |
| `npm run test:b3-4` | 27/27 |
| `npm run test:b3-3` | 35/35 |
| `npm run test:b3-2` | 37/37 |
| `npm run test:b3` | 16/16 |
| `npm test` | 18 + 30 |

Toutes les suites se terminent avec le code 0.

## Fichiers

- `src/backend/consumables.mjs` (nouveau)
- `src/backend/reports.mjs` (nouveau)
- `src/backend/server.mjs` (routes)
- `src/backend/roles.mjs` (`consumables:adjust`)
- `scripts/test-b3-6.mjs` (nouveau)
- `package.json` (`test:b3-6`)
- `docs/architecture/CATALOGUE_API_B3_6.md`
- `docs/architecture/RAPPORT_B3_6_CONSOMMABLES.md`
- `docs/architecture/RAPPORT_B3_6_RAPPORTS_EXPORTS.md`
- `docs/architecture/MATRICE_PERMISSIONS_B3_6.md`
- `docs/architecture/RISQUES_ET_LIMITATIONS_B3_6.md`
- ce bilan

## Non fait volontairement

- aucune modification du schéma cible ;
- aucune migration ;
- aucun frontend ;
- aucun export PDF/XLSX ;
- aucune règle de réservation ou de réapprovisionnement inventée ;
- aucun traitement des points ouverts B3.5 (multi-constat, clôture
  exceptionnelle, workflow de réforme, litiges automatiques).

## Prochaine étape proposée

Validation humaine de B3.6, puis arbitrage des paramètres métier signalés
(catégories de consommables, politique de réapprovisionnement, plafond et
format des exports) avant B3.7.
