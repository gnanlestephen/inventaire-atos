# Matrice des permissions B3.6

Date : 2026-12-09
Source de vérité : `src/backend/roles.mjs` (`ROLE_MATRIX`, `SENSITIVE`).

## Modules B3.6

| Module | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| consumables (lecture) | oui | oui | oui | oui | oui |
| consumables (écriture) | oui | oui | oui | non | non |
| reports (lecture) | oui | oui | oui | oui | oui |

## Actions sensibles B3.6

| Action | Rôles autorisés |
|---|---|
| `consumables:adjust` | ADMINISTRATEUR, GESTIONNAIRE |
| `reports:export` | ADMINISTRATEUR, GESTIONNAIRE |

`reports:export` existait déjà dans la matrice B3.1 ; B3.6 l'applique pour la
première fois. `consumables:adjust` est ajoutée en B3.6.

## Règles

- Le rôle vient de la session serveur, jamais du corps de la requête.
- `requirePerm` est appelé avant toute lecture ou écriture.
- Un export exige `reports:export` **et** la lecture du module du rapport.
- Un rapport spécifique est refusé si le rôle n'a pas la lecture de son module,
  même si `reports:read` est accordé.
- Un ajustement de stock est refusé au MAGASINIER même s'il peut faire des
  entrées et sorties.
- Toute écriture est auditée dans la même transaction.

## Vérifications

Le test B3.6 couvre :

- LECTEUR : lecture consommables et rapports, écriture refusée (403) ;
- TECHNICIEN : lecture, mouvement et export refusés (403) ;
- MAGASINIER : entrée/sortie autorisées, ajustement et export refusés (403) ;
- GESTIONNAIRE : ajustement et export autorisés ;
- ADMINISTRATEUR : accès complet ;
- non authentifié : 401 ;
- origine absente sur écriture : 403.
