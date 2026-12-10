# Risques et limitations B3.3

## Risques résiduels

- Clôture d'affectation non implémentée (bloquée par arbitrage).
- Workflows de retour/résolution/réforme non implémentés (phases suivantes).
- Concurrence testée logiquement via transactions et contraintes uniques ; pas de test multi-process.
- Affectation d'un kit ne met pas à jour le statut de ses composants (ils restent `DANS_KIT`), ce qui est cohérent avec le modèle actuel.

## Limitations

- Pas d'intégration frontend.
- Pas de migration de la base réelle.
- Pas de soft-delete global.
- Historique enrichi des workflows non disponible.
- Pas de rate-limit sur `/auth/login` (serveur B3.2/B3.3).

## Décisions métier encore en attente

- Clôture d'affectation sans retour physique.
- Seuil/validateur pour régularisations/réformes.
- Rôles autorisés pour maintenance/réformes.
- Mappage final des rôles.
- Option T-21/T-02.