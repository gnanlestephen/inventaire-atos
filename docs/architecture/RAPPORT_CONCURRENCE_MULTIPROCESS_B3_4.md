# Rapport — Vérification concurrence multi-processus B3.4.1

## 1. Objet

Vérifier le comportement réel des opérations B3.4 (manifestes, départs, réceptions, exclusions) lorsque plusieurs processus Node.js indépendants accèdent simultanément au même fichier SQLite de recette.

## 2. Méthode

- **Processus** : 2 processus Node.js indépendants par scénario (`scripts/mp-child.mjs`).
- **Connexions SQLite** : une connexion distincte par processus (`initDb` dans chaque processus), `PRAGMA busy_timeout = 5000`, `journal_mode = WAL`, `foreign_keys = ON`.
- **Base** : fichier SQLite temporaire dans le répertoire temporaire OS (`inventaire-b3-4-mp-*.db`), jamais `.data/inventaire.db`.
- **Synchronisation** : fichiers de barrière (`ready-A`, `ready-B`, puis `go`) pour rapprocher les instants de déclenchement.
- **Répétitions** : 5 exécutions par scénario.
- **Vérification finale** : `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, comptages métier, statuts, audit.
- **Couche testée** : appels directs aux fonctions backend `src/backend/manifests.mjs` (même logique métier et mêmes transactions que les routes HTTP).

## 3. Scénarios et résultats attendus

| Scénario | Résultat attendu |
|---|---|
| Scellement simultané du même manifeste / même numéro | Un seul processus réussit ; l'autre échoue avec conflit (`Manifeste déjà traité.`) ; un seul manifeste `SCELLE` avec ce numéro ; pas de doublon. |
| Départ physique simultané du même manifeste | Un seul départ créé ; l'autre échoue (`Départ déjà déclaré.` ou incompatibilité) ; manifeste `EN_TRANSIT` ; un seul mouvement `TRANSFERT`. |
| Réception concurrente du même manifeste | Une seule réception créée ; l'autre échoue (`réception sans départ valide` ou conflit) ; manifeste `RECEPTIONNE` ; une seule ligne de réception. |
| Confirmation concurrente d'un même constat `A_CONFIRMER` | Une seule confirmation `RECU` acceptée ; l'autre échoue car le manifeste n'est plus en transit ; pas de réception supplémentaire incohérente. |
| Exclusion concurrente avec scellement | Soit l'exclusion est créée et le scellement échoue (`scellement impossible` / `Exclusion en attente.`), soit le scellement réussit et l'exclusion échoue (`manifeste scellé : exclusions figées`) ; jamais les deux réussites avec exclusion en attente. |

## 4. Résultats observés

| Scénario | Exécutions | Succès A | Succès B | Doubles succès | Aucun succès | Intégrité finale |
|---|---:|---:|---:|---:|---:|---|
| Scellement simultané | 5 | 2 | 3 | 0 | 0 | OK |
| Départ simultané | 5 | 1 | 4 | 0 | 0 | OK |
| Réception simultanée | 5 | 2 | 3 | 0 | 0 | OK |
| Confirmation `A_CONFIRMER` | 5 | 3 | 2 | 0 | 0 | OK |
| Exclusion vs scellement | 5 | 2 | 3 | 0 | 0 | OK |

Observations :
- Aucun double succès observé.
- Aucune base corrompue (`PRAGMA integrity_check = ok`, `foreign_key_check` vide).
- Aucun `SQLITE_BUSY` observé dans les 25 exécutions.
- Les conflits sont normalisés en erreurs métier (`CONFLICT`, `RULE_VIOLATION`, `ERR_SQLITE_ERROR`) sans modification partielle.
- Pour `exclusion vs scellement`, les deux ordres possibles ont été observés : exclusion gagnante (3 cas) puis scellement gagnant (2 cas). Dans tous les cas, l'état final est cohérent.

## 5. Vérification d'intégrité complémentaire

Exécution dédiée (`scripts/mp-integrity-check.mjs`) :
- `PRAGMA integrity_check` : `ok`
- `PRAGMA foreign_key_check` : aucune ligne
- manifeste final : `SCELLE`
- nombre de manifestes scellés avec le même numéro : 1
- nombre d'entrées d'audit de scellement : 1

## 6. Limites

- Test direct au niveau service, pas via les routes HTTP (même logique, mais pas de couche réseau).
- Seulement 2 processus et 5 répétitions par scénario.
- Charge légère ; pas de test de contention prolongée ni de volume.
- Le scénario de confirmation `A_CONFIRMER` utilise un enregistrement initial inséré directement pour préparer le constat ; la règle métier de confirmation n'est pas entièrement exercée par la route HTTP.
- L'absence de `SQLITE_BUSY` sur cet échantillon ne prouve pas l'absence sous charge plus élevée.

## 7. Conclusion

Les opérations critiques B3.4 résistent à la concurrence multi-processus sur la base de recette isolée : sérialisation effective via `BEGIN IMMEDIATE`, unicité des départs et réceptions, idempotence du scellement, cohérence des exclusions et intégrité SQLite préservée. Aucun défaut bloquant n'a été observé. Les limites ci-dessus restent documentées.