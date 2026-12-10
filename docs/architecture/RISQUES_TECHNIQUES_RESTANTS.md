# Risques techniques restants — après B3.1

## 1. Concurrence

- **Scellement idempotent** : le trigger T-05 ne bloque pas la ré-exécution. Protection requise côté service (`WHERE status='BROUILLON'` + vérification `changes`). Non implémenté (services B3.2).
- **Last-write-wins** sur `equipments.location_id`, `users.display_name` et autres entités modifiables : pas de colonne de version. Recommandation : conditionner par `updated_at` / ajouter `row_version`. À appliquer lors de l'implémentation.
- **T-21 / T-02** : la réforme d'un équipement dans un kit échoue tant que le détachement n'est pas fait. Option à arbitrer (détachement automatique tracé vs erreur explicite).
- **Transactions différées** : la protection du dernier admin suppose `BEGIN IMMEDIATE`. À imposer dans tous les services (fait dans `tx.mjs`).
- **Sémantique ABORT** : `RAISE(ABORT)` n'annule pas la transaction ; `ROLLBACK` explicite requis (fait dans `tx.mjs`).
- **Limites non testées** : > 2 connexions simultanées, charge soutenue, `SQLITE_BUSY`/`SQLITE_LOCKED` sous haute contention, mode WAL/checkpoints, concurrence sur `reference_counters`.

## 2. Sécurité

- Aucune route HTTP B3 exposée dans cette phase : les risques liés à l'API actuelle (`/api/reset`, etc.) restent ceux documentés dans `AUDIT_SECURITE_BACKEND.md`.
- SQLite n'offre ni rôles SQL ni RLS : la sécurité repose sur le serveur Node, le système de fichiers et HTTPS.
- Les secrets (mots de passe) ne sont jamais journalisés ; les erreurs 500 doivent renvoyer un message générique (à appliquer lors de l'exposition HTTP).
- Pas de rotation de session ni de changement de mot de passe dans les fondations (à implémenter en B3.2).
- Rate-limiting existant (8 échecs / 5 min / IP) à conserver et borner (LRU).

## 3. Données et migration

- Aucune migration de la base réelle vers le schéma cible n'a été effectuée.
- Les tables existantes (`items`, `movements`, etc.) restent en place ; la coexistence avec le schéma cible n'a pas été testée en intégration (G7).
- Les scripts `seed-recette.sql` et de triggers ne sont pas encore produits (le schéma cible les contient déjà).

## 4. Points métier en attente d'arbitrage

- Procédure exceptionnelle de clôture d'affectation sans retour physique (motif, justificatif, audit, rôles).
- Seuil/validateur hiérarchique pour régularisations et réformes.
- Rôles autorisés à créer des ordres de maintenance et à décider des réformes.
- Mappage final des rôles (`MATRICE_ROLES_CIBLE.md` §7.2).
- Choix MAGASINIER pour préparation des manifestes ; accès LECTEUR aux exports ; règles de séparation des tâches.

## 5. Limitations des fondations

- Pas de services métier transactionnels (S-1 à S-8) : B3.2.
- Pas d'endpoints HTTP : B3.2.
- Pas d'intégration frontend.
- Pas de tests de charge.
- Pas de gestion de fichiers/documents (upload) au-delà du schéma.

## 6. Recommandations pour B3.2

1. Implémenter les services S-1 à S-8 en utilisant `transaction()` et `writeAudit()` dans la même transaction.
2. Ajouter `row_version`/`updated_at` conditionnel sur les entités modifiables (anti last-write-wins).
3. Scellement conditionnel (`WHERE status='BROUILLON'`, vérifier `changes`).
4. Détachement avant réforme (option à arbitrer) ou erreur explicite.
5. Exposer des routes `/api/v1/*` avec middleware `requirePermission` et validation centralisée.
6. Tests HTTP sur base de recette, puis tests de concurrence multi-connexions sur les services critiques.
