# Rapport — Tests complémentaires B3.5.1

Date : 2026-12-08

## Corrections réellement apportées

### Retours (`src/backend/returns.mjs`)
- `RETOUR_PARTIEL` est recalculé après chaque ligne, à partir des constats.
- Un client ne peut pas fournir `status` à la création d'un retour.
- Ajout de `GET /api/v1/returns/:id/progress` pour exposer présent / non présent / résolu.
- Les erreurs T-13 et T-14 sont converties en erreurs métier `422`.
- Le mouvement `RETOUR_AFFECTATION` reste créé avec le retour.

### Résolutions (`src/backend/resolutions.mjs`)
- Le constat d'origine doit appartenir au même équipement.
- Une création demandée directement `RESOLU` passe d'abord par `EN_COURS`, puis par `RESOLU`. Cela déclenche T-21 pour `REFORME`.
- `REFORME` exige la permission sensible `resolutions:reform_decision` (GESTIONNAIRE ou ADMINISTRATEUR).
- Les erreurs de trigger sont converties en `422`.

### Litiges (`src/backend/disputes.mjs`)
- Le constat d'origine doit appartenir au même équipement.
- Un événement ne peut plus être ajouté à un litige clôturé.
- Auteur obligatoire pour ouverture, événement et clôture.
- Les erreurs T-16 sont converties en `422`.

### Maintenance (`src/backend/maintenance.mjs`)
- Un ordre ne peut pas être créé pour un équipement retiré, perdu ou volé.
- Un seul ordre ouvert ou en cours par équipement.
- Les transitions utilisent des mises à jour conditionnelles.
- `returned_at` bloque un second retour concurrent.
- Nouvelle action serveur `verifyMaintenance` :
  - exige un retour déjà enregistré ;
  - exige un état physique `NEUF`, `BON` ou `USAGE` ;
  - enregistre `verified_at`, `verified_by`, `verified_etat_physique` et une note ;
  - refuse un état `A_REPARER` ou `HORS_SERVICE`.
- `closeMaintenance` ne lit plus un booléen `verified` du client. Il exige la vérification serveur déjà enregistrée.
- La remise en disponibilité utilise l'état physique vérifié.

### Inventaires (`src/backend/inventories.mjs`)
- Les erreurs T-19 sont converties en `422`.
- Ajout de `PATCH /api/v1/inventories/:id/lines/:lineId` pour modifier un comptage avant clôture.
- Une modification concurrente avec la clôture est bloquée par T-19.

### Schéma cible
Colonnes ajoutées à `maintenance_orders` dans `docs/architecture/schema.cible.proposition.sql` :
`returned_at`, `verified_at`, `verified_by`, `verified_etat_physique`, `verification_note`.

Aucune migration n'a été appliquée à `.data/inventaire.db`.

## Tests exécutés

| Commande | Résultat |
|---|---|
| `npm run test:b3-5-1` | 23/23 |
| `npm run test:b3-5` | 12/12 |
| `npm run test:b3-5-mp` | 40/40 exécutions (8 scénarios) |
| `npm run test:b3-4` | 27/27 |
| `npm run test:b3-3` | 35/35 |
| `npm run test:b3-2` | 37/37 |
| `npm run test:b3` | 16/16 |
| `npm test` | 18 + 30 |

## Couverture B3.5.1

- Corrélation exacte résolution / constat / affectation : 6 cas.
- Retours successifs, T-14, `RETOUR_PARTIEL`, mouvement, clôture partielle : 4 cas.
- Résolutions, preuve physique, justification, réforme, T-21, T-02 : 7 cas.
- Litiges, doublon, clôture documentée, absence d'effet automatique : 2 cas.
- Maintenance complète, vérification serveur, refus sans vérification : 1 scénario complet.
- Inventaires, `TROUVE`, `NON_TROUVE`, `ECART_LOCALISATION`, T-19, anomalies : 1 scénario complet.
- Permissions cinq rôles, authentification, CSRF, erreurs standardisées : 2 cas.

## Limites

- Les tests HTTP utilisent une base temporaire, pas la base réelle.
- Les triggers T-13, T-14, T-15, T-16, T-19 et T-21 sont couverts par des scénarios applicatifs, pas par une injection SQL directe exhaustive.
- La vérification d'état physique reste une saisie contrôlée par le serveur. Elle n'est pas une preuve matérielle externe.
