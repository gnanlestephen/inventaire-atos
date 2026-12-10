# Matrice des permissions B3.3

| Module | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| kit_models | W | W | R | R | R |
| kits | W | W | R | R | R |
| teams | W | W | W | — | — |
| members | W | W | W | — | — |
| assignments | W | W | R | R | R |

R = lecture, W = lecture + écriture, — = aucun accès.

Règles :
- `statut_gestion` d'un kit n'est pas modifiable directement.
- La composition d'un kit n'est modifiable que si le kit est `DISPONIBLE`.
- Les affectations exigent un objet disponible et un bénéficiaire existant.
- L'unicité des affectations actives est protégée par index unique + transaction.