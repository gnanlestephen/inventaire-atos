# Risques et limitations B3.2

## Risques résiduels

- **Scellement/idempotence workflows** : non encore implémenté (B3.3+).
- **Jeton de version anti last-write-wins** : non implémenté sur équipements/catégories/emplacements.
- **Détachement avant réforme** : à appliquer dans les services futurs (kits/retours).
- **Concurrence** : `BEGIN IMMEDIATE` + `busy_timeout` en place ; tests de concurrence multi-process non rejoués en B3.2.
- **Références** : incrément atomique en base de recette ; collision possible si génération hors transaction service (déjà géré en générant avant transaction d'écriture).
- **Auth** : pas de rate-limit implémenté sur `/auth/login` dans le serveur B3.2 (à ajouter avant exposition).

## Limitations

- Pas d'intégration frontend.
- Pas de migration de la base réelle.
- Pas de routes manifestes/départs/réceptions/retours/maintenance (phases suivantes).
- La suppression d'équipement est refusée si référencé (assignations/kit) ; pas de soft-delete métier global.
- Historique équipement = mouvements physiques + audit ; pas encore d'historique enrichi des workflows.

## Décisions métier encore en attente

- Procédure exceptionnelle de clôture d'affectation sans retour physique.
- Seuil/validateur pour régularisations/réformes.
- Rôles autorisés à créer des ordres de maintenance et à décider des réformes.
- Mappage final des rôles (§7.2 matrice cible).
- Option T-21/T-02.