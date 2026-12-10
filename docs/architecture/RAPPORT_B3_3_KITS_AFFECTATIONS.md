# Rapport B3.3 — Kits, compositions, équipes et affectations

**Phase :** B3.3. **Statut :** terminée (modules développés et testés).
**Base réelle :** `.data/inventaire.db` **non touchée**.

## 1. Fichiers créés / modifiés

| Fichier | Rôle |
|---|---|
| `src/backend/kits.mjs` | Modèles de kits, kits réels, compositions, comparaison attendu/réel. |
| `src/backend/teams.mjs` | Équipes et membres. |
| `src/backend/assignments.mjs` | Affectations d'équipements et de kits. |
| `src/backend/server.mjs` | Routes `/api/v1` ajoutées (kit-models, kits, teams, members, assignments). |
| `scripts/test-b3-3.mjs` | Tests automatisés B3.3 (35 contrôles). |
| `package.json` | Script `test:b3-3`. |
| `docs/architecture/RAPPORT_B3_3_KITS_AFFECTATIONS.md` | Ce rapport. |
| `docs/architecture/RAPPORT_TESTS_B3_3.md` | Rapport de tests. |
| `docs/architecture/CATALOGUE_API_B3_3.md` | Catalogue API. |
| `docs/architecture/MATRICE_PERMISSIONS_B3_3.md` | Matrice permissions. |
| `docs/architecture/ARBITRAGES_METIER_B3_3.md` | Arbitrages. |
| `docs/architecture/RISQUES_ET_LIMITATIONS_B3_3.md` | Risques et limitations. |

## 2. Fonctionnalités

- **Modèles de kits** : création, consultation, modification, activation/archivage, lignes théoriques (catégorie, libellé, quantité), versioning, suppression de lignes protégée si modèle utilisé.
- **Kits réels** : création liée à un modèle ACTIF, identification unique, composition réelle, ajout/retrait d'équipements, consultation, comparaison attendu/réel.
- **Équipes** : création, consultation, modification, désactivation/suppression, responsable membre, composition.
- **Membres** : création, modification, suppression, rattachement à une équipe.
- **Affectations** : équipement XOR kit, bénéficiaire membre XOR équipe, contrôles de disponibilité, unicité, traçabilité. Statut de l'objet passe à `AFFECTE`.

## 3. Statuts

Aucune modification directe de `statut_gestion` via PATCH. Les transitions passent par les services dédiés (attach/detach, affectation, retrait). Transactions + audit + rollback.

## 4. Tests

`npm run test:b3-3` → 35/35. Non-régression B3.1/B3.2 OK.

## 5. Arbitrages non tranchés

Voir `ARBITRAGES_METIER_B3_3.md` (clôture d'affectation, régularisations/réformes, rôles maintenance, mappage des rôles, T-21/T-02). B3.4 non démarré.