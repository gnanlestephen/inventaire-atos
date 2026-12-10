# Matrice des permissions B3.4

| Module | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| manifests (lecture) | R | R | R | R | R |
| manifests (écriture) | W | W | W | — | — |
| manifests (scellement) | W | W | — | — | — |
| departures (lecture) | R | R | R | R | R |
| departures (écriture) | W | W | W | — | — |
| receptions (lecture) | R | R | R | R | R |
| receptions (écriture) | W | W | W | — | — |

R = lecture, W = lecture + écriture, — = aucun accès.

Règles :
- Scellement sensible : ADMIN/GESTIONNAIRE uniquement.
- Immutabilité après scellement appliquée par service et triggers.
- Aucune modification directe de `statut_gestion`.