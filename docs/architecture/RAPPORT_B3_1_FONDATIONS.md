# Rapport B3.1 — Fondations techniques et métier du backend

**Phase :** B3.1 (fondations). **Statut :** terminée (composants développés et testés).
**Base réelle :** `.data/inventaire.db` **non touchée** (aucune écriture, aucune migration, aucun `/api/reset`).
**Base de travail :** fichier de recette temporaire dans `%TEMP%` (`inventaire-b3-*.db`), schéma cible `docs/architecture/schema.cible.proposition.sql` appliqué à la volée.

## 1. Fichiers créés

| Fichier | Rôle |
|---|---|
| `src/backend/db.mjs` | Adaptateur SQLite isolé (PRAGMA `foreign_keys=ON`, `busy_timeout=5000`, `journal_mode=WAL`) ; `initDb`, `getDb`, `applyTargetSchema`, `closeDb`. |
| `src/backend/tx.mjs` | Helpers transactionnels : `txBegin/Commit/Rollback`, `transaction(fn)` avec `BEGIN IMMEDIATE` et rollback automatique (sync + async). |
| `src/backend/errors.mjs` | Erreurs standardisées (`AppError`) et fabrique `Errors` (codes `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RULE_VIOLATION`, `INTERNAL`). |
| `src/backend/validate.mjs` | Validation centralisée (`V.required/string/int/enum/email/optional`, `validateObject`). |
| `src/backend/refs.mjs` | Système de références métier via `reference_counters` (incrément atomique transactionnel). |
| `src/backend/roles.mjs` | Application serveur de la matrice des 5 rôles + permissions (`role_permissions`), actions sensibles, `hasPermission`, `requirePermission`, `seedRolesAndPermissions`. |
| `src/backend/sessions.mjs` | Sessions (`createSession`, `sessionUser`, `deleteSession`, `pruneSessions`), comptes (`createUser`, `updateUserRoleStatus` avec protection du dernier admin), hash scrypt. |
| `src/backend/audit.mjs` | Journalisation d'audit append-only (`writeAudit`, `listAudit`), protégée par triggers T-18. |
| `scripts/test-b3-1.mjs` | Tests automatisés B3.1 (16 contrôles). |
| `docs/architecture/RAPPORT_B3_1_FONDATIONS.md` | Ce rapport. |
| `docs/architecture/MATRICE_PERMISSIONS_IMPLEMENTEE.md` | Matrice implémentée. |
| `docs/architecture/RAPPORT_TESTS_B3_1.md` | Rapport de tests. |
| `docs/architecture/RISQUES_TECHNIQUES_RESTANTS.md` | Risques résiduels. |

Fichier modifié : `package.json` (ajout du script `test:b3`).

## 2. Composants réellement développés

- **Adaptateur SQLite** : ouverture isolée, PRAGMA obligatoires, application du schéma cible sur base de recette.
- **Transactions** : `BEGIN IMMEDIATE` imposé pour sérialiser les écritures ; rollback automatique sur exception ; support sync/async.
- **Erreurs** : codes alignés sur l'API cible, sérialisation JSON `{ code, message, details }`.
- **Validation** : règles déclaratives réutilisables, erreurs centralisées.
- **Références** : compteurs par scope/année, incrément atomique.
- **Rôles/permissions** : 5 rôles, 23 modules, matrice lue depuis `role_permissions`, actions sensibles distinctes (scellement, etc.), protection du dernier administrateur (service + trigger T-11).
- **Sessions** : cookie-ready (token opaque), expiration 7 j, révocation, purge, comptes.
- **Audit** : écriture append-only, protégée par triggers T-18 (UPDATE/DELETE interdits).

## 3. Endpoints concernés

Aucun endpoint HTTP n'a été ajouté dans cette phase : B3.1 livre les **fondations** (modules réutilisables). Les routes `/api/v1/*` seront construites en B3.2 en s'appuyant sur ces modules. L'API actuelle (`src/server.mjs`) n'a pas été modifiée.

## 4. Tests exécutés

- `npm run test:b3` → **16/16 contrôles réussis** (voir `RAPPORT_TESTS_B3_1.md`).
- Base réelle non touchée (chemin temporaire `%TEMP%/inventaire-b3-*.db`).

## 5. Limitations

- Pas d'intégration HTTP dans cette phase (pas de routes exposées).
- Pas de migration de la base réelle vers le schéma cible.
- Pas de connexion frontend/backend.
- Le frontend existant (`public/`) n'est pas modifié.
- Les points métier en attente d'arbitrage (procédure exceptionnelle de clôture d'affectation, seuil de justification, rôles autorisés pour maintenance/réforme, mappage des rôles) restent documentés et non tranchés.

## 6. Décisions métier encore nécessaires

- Voir `docs/architecture/DECISIONS_METIER_FIGEES.md` (points marqués [À VALIDER]).
- Mappage final des rôles (`MATRICE_ROLES_CIBLE.md` §7.2).
- Option de correction T-21/T-02 (détachement avant réforme).

## 7. Concurrence et intégrité (stratégie)

- `BEGIN IMMEDIATE` imposé pour toute écriture (sérialisation).
- `busy_timeout = 5000` sur chaque connexion.
- Scellement idempotent : protection requise côté service (`WHERE status='BROUILLON'` + vérification `changes`) — à implémenter dans les services B3.2.
- Last-write-wins : recommandation d'un jeton de version (`updated_at` / `row_version`) — à appliquer lors de l'implémentation des entités modifiables.
- Rollback explicite (`ROLLBACK`) sur toute erreur ; `RAISE(ABORT)` n'annule pas la transaction.

## 8. Confirmation

La base réelle `.data/inventaire.db` (et ses fichiers WAL/SHM) n'a pas été lue en écriture ni modifiée. Aucune migration, aucun `/api/reset`. Les tests utilisent exclusivement des bases de recette temporaires et des données fictives.

**Phase B3.1 terminée. En attente de validation avant B3.2.**
