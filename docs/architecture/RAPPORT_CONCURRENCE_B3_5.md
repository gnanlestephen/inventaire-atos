# Rapport de concurrence B3.5.1

Date : 2026-12-08

## Dispositif

- 2 processus Node.js indépendants.
- Chaque processus ouvre sa propre connexion au même fichier SQLite de recette.
- Barrière de synchronisation avant chaque opération.
- 8 scénarios, répétés 5 fois : 40 exécutions.
- Vérification des invariants métier, des contraintes, des triggers, de l'audit et de `PRAGMA integrity_check` / `foreign_key_check`.

Commandes :

```
node --disable-warning=ExperimentalWarning scripts/test-b3-5-multiprocess.mjs
```

Le rapport brut est écrit dans `%TEMP%/b3-5-mp-report.json`.

## Résultats

| Scénario | Exécutions | Réussites |
|---|---:|---:|
| Deux retours ouverts concurrents sur le même composant | 5 | 5 |
| Deux résolutions terminales concurrentes sur le même constat | 5 | 5 |
| Deux ouvertures de litige concurrentes sur le même équipement | 5 | 5 |
| Démarrage concurrent d'une maintenance | 5 | 5 |
| Retour de maintenance concurrent | 5 | 5 |
| Clôture de maintenance concurrente | 5 | 5 |
| Ligne d'inventaire concurrente avec clôture | 5 | 5 |
| Modification de ligne d'inventaire concurrente avec clôture | 5 | 5 |

## Invariants vérifiés

- Un seul `return_lines` pour le composant concurrent. T-14 bloque le second.
- Une seule résolution `RESOLU` par constat.
- Un seul litige ouvert par équipement.
- Un seul mouvement `TRANSFERT_MAINTENANCE`.
- Un seul `returned_at` et un seul mouvement `RETOUR_MAINTENANCE`.
- Une seule clôture de maintenance.
- Une ligne d'inventaire ne peut pas être ajoutée après clôture (T-19).
- `PRAGMA integrity_check = ok`.
- `PRAGMA foreign_key_check` vide.
- Audit présent pour les opérations réussies.

## Corrections rendues nécessaires par la concurrence

- Ouverture SQLite : le processus enfant réessaie brièvement `PRAGMA journal_mode=WAL` si la base est verrouillée pendant l'ouverture simultanée. Ce n'est pas un retry métier.
- `startMaintenance`, `returnMaintenance`, `verifyMaintenance`, `closeMaintenance` et `cancelMaintenance` utilisent des mises à jour conditionnelles et vérifient `changes === 1`.
- `returned_at` rend le retour de maintenance unique.
- La clôture de maintenance exige une vérification serveur déjà enregistrée.
- Les clôtures de retour, litige, inventaire et affectation utilisent aussi des mises à jour conditionnelles.
- L'ajout de ligne de retour et l'ajout d'événement de litige revérifient l'état dans la transaction.

## Limite

La campagne teste SQLite en WAL sur un fichier local. Elle ne remplace pas un test de charge HTTP multi-instances.
