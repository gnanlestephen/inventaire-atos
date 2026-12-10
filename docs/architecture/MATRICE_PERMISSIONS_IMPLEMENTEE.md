# Matrice des permissions implémentée — B3.1

Source de vérité code : `src/backend/roles.mjs` (`ROLE_MATRIX`, `SENSITIVE`).
Tables : `roles`, `role_permissions`.

## Rôles

ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER, TECHNICIEN, LECTEUR.

## Permissions par module (lecture `R` / écriture `W`)

| Module | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| equipments | W | W | R | R | R |
| kits | W | W | R | R | R |
| kit_models | W | W | R | R | R |
| categories | W | W | R | R | R |
| locations | W | W | R | R | R |
| assignments | W | W | R | R | R |
| movements | W | W | W | R | R |
| manifests | W | W | W | R | R |
| departures | W | W | W | — | R |
| receptions | W | W | W | W | R |
| returns | W | W | W | R | R |
| resolutions | W | W | — | W | R |
| disputes | W | W | — | R | R |
| maintenance | W | W | — | W | R |
| consumables | W | W | W | R | R |
| inventories | W | W | W | R | R |
| reports | W | W | R | R | R |
| audit | R | R | — | — | R |
| users | W | — | — | — | — |
| roles | W | — | — | — | — |
| settings | W | — | — | — | — |
| teams | W | W | W | — | R |
| members | W | W | W | — | R |

## Actions sensibles

| Action | Rôles autorisés |
|---|---|
| manifests:seal | ADMINISTRATEUR, GESTIONNAIRE |
| manifests:validate_exclusion | ADMINISTRATEUR, GESTIONNAIRE |
| departures:declare | ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER |
| receptions:record | ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER, TECHNICIEN |
| returns:open | ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER |
| returns:close | ADMINISTRATEUR, GESTIONNAIRE |
| resolutions:resolve | ADMINISTRATEUR, GESTIONNAIRE, TECHNICIEN |
| resolutions:reform_decision | ADMINISTRATEUR, GESTIONNAIRE |
| disputes:open | ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER, TECHNICIEN |
| disputes:close | ADMINISTRATEUR, GESTIONNAIRE |
| maintenance:open | ADMINISTRATEUR, GESTIONNAIRE |
| maintenance:verify | ADMINISTRATEUR, GESTIONNAIRE |
| maintenance:close | ADMINISTRATEUR, GESTIONNAIRE |
| inventories:close | ADMINISTRATEUR, GESTIONNAIRE |
| consumables:adjust | ADMINISTRATEUR, GESTIONNAIRE |
| reports:export | ADMINISTRATEUR, GESTIONNAIRE |
| settings:reset | ADMINISTRATEUR |
| users:write | ADMINISTRATEUR |

## Règles d'application

- Le rôle vient de la session serveur, jamais du client.
- `hasPermission(userId, module, action)` lit `role_permissions` (ou `SENSITIVE` pour les actions sensibles).
- Le dernier administrateur actif est protégé côté service (`updateUserRoleStatus`) **et** par le trigger T-11.
- Aucun auto-changement de rôle (à vérifier dans les services B3.2).
- Toute mutation écrit dans `audit_log` dans la même transaction.

## Points en attente d'arbitrage

- Choix du MAGASINIER pour la préparation des manifestes (écriture) — actuellement W.
- Accès du LECTEUR aux exports de masse — actuellement réservé ADMIN/GESTIONNAIRE.
- Validation des 4 règles de séparation des tâches (scellement/départ, réception/déclarant, clôture litige/ouvreur, auto-changement).
- Rôles autorisés à créer des ordres de maintenance et à décider des réformes : arbitrés en B3.5 (création/validation GESTIONNAIRE/ADMINISTRATEUR, exécution TECHNICIEN).
