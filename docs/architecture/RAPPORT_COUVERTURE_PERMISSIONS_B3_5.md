# Rapport — Couverture permissions B3.5.1

Date : 2026-12-08

## Matrice appliquée

| Action sensible | ADMIN | GEST | MAG | TECH | LECT |
|---|---:|---:|---:|---:|---:|
| `returns:open` | oui | oui | oui | non | non |
| `returns:close` | oui | oui | non | non | non |
| `resolutions:resolve` | oui | oui | non | oui | non |
| `resolutions:reform_decision` | oui | oui | non | non | non |
| `disputes:open` | oui | oui | oui | oui | non |
| `disputes:close` | oui | oui | non | non | non |
| `maintenance:open` | oui | oui | non | non | non |
| `maintenance:verify` | oui | oui | non | non | non |
| `maintenance:close` | oui | oui | non | non | non |
| `inventories:close` | oui | oui | non | non | non |

## Contrôles serveur

- Le rôle vient de la session, jamais du corps HTTP.
- Les routes B3.5 utilisent `requirePerm` avec le module et l'action.
- Les actions sensibles utilisent la table `SENSITIVE` de `src/backend/roles.mjs`.
- `maintenance:close` ne dépend plus d'un booléen client. Il exige une vérification serveur déjà enregistrée.
- `resolutions:reform_decision` bloque la réforme par un TECHNICIEN même s'il possède `resolutions:resolve`.

## Tests HTTP

Fichier : `scripts/test-b3-5-1.mjs`

Vérifications exécutées avec les cinq rôles :

- Retour : ouverture par MAG autorisée, par TECH refusée.
- Retour : clôture par MAG et LECTEUR refusée.
- Litige : ouverture par LECTEUR refusée.
- Maintenance : création par TECH et MAG refusée, par GEST autorisée.
- Maintenance : démarrage et retour par TECH autorisés.
- Maintenance : vérification par TECH et MAG refusée.
- Maintenance : clôture par TECH refusée.
- Clôture sans vérification serveur : refusée même pour ADMIN.

## Authentification et erreurs

- Sans session : `401`.
- Sans origine autorisée : `403`.
- JSON invalide : `400`.
- Ressource absente : `404`.
- Permission refusée : `403`, code `FORBIDDEN`.
- Aucune trace de pile dans les réponses HTTP.
