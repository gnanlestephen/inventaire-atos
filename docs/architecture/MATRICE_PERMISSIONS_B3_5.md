# Matrice de permissions B3.5.1

Date : 2026-12-08

## Actions sensibles

- `returns:open` : ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER
- `returns:close` : ADMINISTRATEUR, GESTIONNAIRE
- `resolutions:resolve` : ADMINISTRATEUR, GESTIONNAIRE, TECHNICIEN
- `resolutions:reform_decision` : ADMINISTRATEUR, GESTIONNAIRE
- `disputes:open` : ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER, TECHNICIEN
- `disputes:close` : ADMINISTRATEUR, GESTIONNAIRE
- `maintenance:open` : ADMINISTRATEUR, GESTIONNAIRE
- `maintenance:verify` : ADMINISTRATEUR, GESTIONNAIRE
- `maintenance:close` : ADMINISTRATEUR, GESTIONNAIRE
- `inventories:close` : ADMINISTRATEUR, GESTIONNAIRE

## Modules standards

- `returns`, `resolutions`, `disputes`, `maintenance`, `inventories`, `assignments` : lecture selon rôle ; écriture selon la matrice B3.1-B3.4.

## Principes

- Vérification côté serveur pour chaque action.
- Le rôle vient de la session, jamais du corps HTTP.
- La réforme exige `resolutions:reform_decision`, en plus de `resolutions:resolve`.
- La clôture de maintenance exige une vérification serveur déjà enregistrée.
- Un booléen `verified` envoyé par le client ne suffit pas.
- Séparation demande / validation lorsque possible.
