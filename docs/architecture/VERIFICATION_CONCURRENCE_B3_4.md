# Vérification concurrence B3.4

## Objet

Confirmer si les tests de concurrence B3.4 ont réellement été exécutés en multi-connexions / multi-processus pour les opérations critiques.

## Réponse courte

**Non, pas en multi-processus séparés.** Les tests de concurrence exécutés en B3.4 sont des appels HTTP concurrents dans le même processus de test (`Promise.all`) vers le même serveur Node, sur une base de recette isolée.

## Preuve examinée

- `scripts/test-b3-4.mjs` : le cas "scellement concurrent: pas de double" lance deux requêtes simultanées avec `Promise.all([call(.../seal...), call(.../seal...)])` dans le même script.
- `docs/architecture/RAPPORT_CONCURRENCE_B3_4.md` : indique "Scellement concurrent du même manifeste via `Promise.all`..." et mentionne la limite "Test réalisé sur un même processus/serveur... Pas de test multi-processus distinct sur la même base".
- `docs/architecture/RISQUES_ET_LIMITATIONS_B3_4.md` : "Concurrence testée au niveau requêtes, pas multi-processus."

## Ce qui est réellement couvert

| Opération | Test exécuté | Nature |
|---|---|---|
| Scellement manifeste | Oui | 2 requêtes concurrentes, même process (`Promise.all`) |
| Départ physique | Non spécifique concurrence | Protection par contrainte unique/transaction |
| Réception | Non spécifique concurrence | Protection par transaction/contraintes |
| Affectation | Non en B3.4 (B3.3) | Non |

## Ce qui n'a pas été exécuté

- Deux processus Node distincts ouvrant deux connexions SQLite séparées sur le même fichier de recette.
- Deux serveurs/processus concurrents sur le même DB file.
- Test de contention `SQLITE_BUSY` / `busy_timeout` sous charge.
- Concurrence multi-processus sur départ ou réception.

## Évaluation

- Le test exécuté est **réel** (requêtes concurrentes), mais **pas multi-processus**.
- La protection repose sur des mécanismes solides côté moteur/service : `BEGIN IMMEDIATE` (transactions), contrainte unique `seal_number`, mise à jour conditionnelle `WHERE status='BROUILLON'`, triggers SQLite.
- Le risque résiduel est faible pour le scellement, mais la preuve multi-processus demandée par la consigne B3.4 n'a pas été apportée.

## Complément B3.4.1

Une vérification multi-processus indépendante a ensuite été réalisée (voir `RAPPORT_CONCURRENCE_MULTIPROCESS_B3_4.md` et `RAPPORT_CLOTURE_B3_4_1.md`) : 5 scénarios, 5 exécutions chacun, 2 processus Node, intégrité SQLite OK, aucun double succès.

## Recommandation avant B3.5

Exécuter un script de recette dédié (sans toucher la base réelle) qui :
1. crée une base temporaire ;
2. lance deux processus Node distincts qui tentent le même scellement/départ/réception ;
3. vérifie qu'une seule opération métier est commise et que l'autre échoue proprement (conflit/erreur attendue) ;
4. vérifie l'absence de double mouvement, double départ ou double réception.