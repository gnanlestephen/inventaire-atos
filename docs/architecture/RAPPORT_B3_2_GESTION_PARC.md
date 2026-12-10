# Rapport B3.2 — Gestion du parc informatique (backend)

**Phase :** B3.2. **Statut :** terminée (modules développés et testés).
**Base réelle :** `.data/inventaire.db` **non touchée** (aucune écriture, aucune migration, aucun `/api/reset`).
**Base de travail :** fichier de recette temporaire `%TEMP%/inventaire-b3-2-*.db`, schéma cible appliqué à la volée.

## 1. Fichiers créés / modifiés

| Fichier | Rôle |
|---|---|
| `src/backend/parc.mjs` | Services métier du parc : catégories, emplacements, équipements (CRUD, filtres, recherche, historique, retrait). |
| `src/backend/server.mjs` | Serveur HTTP v1 (`/api/v1/*`) avec auth, permissions, CSRF, audit. |
| `scripts/test-b3-2.mjs` | Tests automatisés B3.2 (37 contrôles). |
| `package.json` | Ajout du script `test:b3-2`. |
| `docs/architecture/RAPPORT_B3_2_GESTION_PARC.md` | Ce rapport. |
| `docs/architecture/RAPPORT_TESTS_B3_2.md` | Rapport de tests. |
| `docs/architecture/CATALOGUE_API_B3_2.md` | Catalogue des API B3.2. |
| `docs/architecture/MATRICE_PERMISSIONS_B3_2.md` | Matrice des permissions appliquée. |
| `docs/architecture/RISQUES_ET_LIMITATIONS_B3_2.md` | Risques et limitations. |

Le frontend existant (`public/`) et le serveur historique (`src/server.mjs`) n'ont pas été modifiés.

## 2. Modules développés

- **Catégories** : création (code auto-dérivé si absent), liste, consultation, modification, suppression (refusée si référencée), désactivation, usage.
- **Emplacements** : création, liste, consultation, modification, suppression (refusée si référencée), usage, types `STOCK/SITE/ATELIER/PRESTATAIRE`.
- **Équipements** : enregistrement avec champs essentiels, liste/recherche/filtres (catégorie, emplacement, état physique, présence, statut de gestion, kit), consultation de fiche, modification des champs autorisés, retrait dédié, suppression (si non référencé), historique (mouvements physiques + audit).

## 3. Trois dimensions indépendantes

Les axes `etat_physique` (`NEUF/BON/USAGE/A_REPARER/HORS_SERVICE`), `presence` (`PRESENT/NON_LOCALISE/PERDU/VOLE`) et `statut_gestion` (`DISPONIBLE/AFFECTE/DANS_KIT/EN_TRANSIT/EN_MAINTENANCE/RETIRE`) sont stockés et validés séparément. La cohérence présence/statut est protégée par le trigger `trg_equipments_axes_coherence` et par les services. `PATCH` ne permet jamais de modifier `statut_gestion` directement ; les transitions sont réservées aux services dédiés (retrait via `POST .../retire`).

## 4. Historique et audit

- Chaque mutation écrit dans `audit_log` (append-only, protégé par T-18) dans la même transaction.
- Les mouvements physiques sont enregistrés dans `asset_movements` (création, transfert d'emplacement).
- `GET /api/v1/equipments/:id/history` renvoie mouvements physiques et entrées d'audit.

## 5. API et permissions

Routes sous `/api/v1` (voir `CATALOGUE_API_B3_2.md`). Permissions serveur des 5 rôles via `role_permissions` et `hasPermission`. Écritures protégées par authentification, permission et contrôle CSRF d'origine.

## 6. Tests

- `npm run test:b3-2` → 37/37 contrôles réussis.
- `npm run test:b3` → 16/16.
- `npm test` → 18 + 30.
- Base réelle non touchée.

## 7. Limitations

Voir `RISQUES_ET_LIMITATIONS_B3_2.md`. Points métier encore en attente d'arbitrage humain (procédure exceptionnelle de clôture d'affectation, seuil/validateur pour régularisations, rôles autorisés) non tranchés. Phase B3.3 non démarrée.