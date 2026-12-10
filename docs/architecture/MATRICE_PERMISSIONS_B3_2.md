# Matrice des permissions B3.2

Modules concernés : `categories`, `locations`, `equipments`, `audit`, `users`.

| Module | ADMIN | GEST | MAG | TECH | LECT |
|---|---|---|---|---|---|
| categories | W | W | R | R | R |
| locations | W | W | R | R | R |
| equipments | W | W | R | R | R |
| audit | R | R | — | — | R |
| users | W | — | — | — | — |

R = lecture, W = lecture + écriture, — = aucun accès.

Règles :
- Le rôle vient de la session serveur.
- `PATCH /equipments/:id` ne permet pas de modifier `statut_gestion`.
- Le retrait d'un équipement passe par `POST /equipments/:id/retire`.
- Toute mutation écrit dans `audit_log` dans la même transaction.