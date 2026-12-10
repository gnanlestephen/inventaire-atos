# Risques et limitations B3.4

## Risques résiduels

- Confirmation des `A_CONFIRMER` : le manifeste reste en transit tant qu'une réception non `A_CONFIRMER` n'est pas enregistrée ; le schéma interdit la réception sur un manifeste déjà `RECEPTIONNE`.
- Les workflows de retour, résolution, réforme et litige ne sont pas implémentés.
- La séparation de responsabilité scellement/départ/réception n'est pas imposée (non validée).
- Concurrence testée au niveau requêtes, pas multi-processus.

## Limitations

- Pas d'intégration frontend.
- Pas de migration de la base réelle.
- Pas de rate-limit sur `/auth/login`.
- Les réceptions multiples sont possibles pour confirmation, mais le manifeste doit rester en transit.