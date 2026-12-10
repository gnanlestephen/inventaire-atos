# Rapport de concurrence B3.4

## Opération critique testée

- Scellement concurrent du même manifeste via `Promise.all` (deux appels simultanés).
- Résultat : un seul scellement effectif ; le second retourne succès idempotent (même numéro) ou conflit selon le timing.
- Aucune double opération incohérente.

## Mécanisme

- Transaction `BEGIN IMMEDIATE` (sérialisation SQLite).
- Mise à jour conditionnelle `WHERE status = 'BROUILLON'` + vérification `changes`.
- Vérification préalable du numéro de scellé.

## Limites

- Test réalisé sur un même processus/serveur, requêtes concurrentes.
- Pas de test multi-processus distinct sur la même base ; la sérialisation SQLite et `busy_timeout` couvrent ce cas au niveau moteur.
- Les autres opérations critiques (départ, réception) sont protégées par transactions et contraintes uniques.