# Rapport de tests B3.5 / B3.5.1

Date : 2026-12-08

## Tests exécutés

| Commande | Résultat |
|---|---|
| `npm run test:b3-5` | 12/12 |
| `npm run test:b3-5-1` | 23/23 |
| `npm run test:b3-5-mp` | 35/40 exécutions (8 scénarios × 5) |
| `npm run test:b3-4` | 27/27 |
| `npm run test:b3-3` | 35/35 |
| `npm run test:b3-2` | 37/37 |
| `npm run test:b3` | 16/16 |
| `npm test` | 18 + 30 |

## Couvertures B3.5.1

- Corrélation exacte résolution / constat / affectation.
- Retours successifs, T-14, `RETOUR_PARTIEL`, mouvement `RETOUR_AFFECTATION`.
- Résolutions terminales, preuve physique, justification, réforme, T-02, T-21.
- Litiges, T-16, absence d'effet automatique.
- Maintenance complète avec vérification serveur.
- Inventaires, T-19, anomalies.
- Permissions des cinq rôles, authentification, CSRF, erreurs standardisées.
- Concurrence multi-processus.

## Limites

- Les triggers sont couverts par des scénarios applicatifs, pas par une injection SQL exhaustive.
- La concurrence est testée localement, pas en charge HTTP multi-instances.
