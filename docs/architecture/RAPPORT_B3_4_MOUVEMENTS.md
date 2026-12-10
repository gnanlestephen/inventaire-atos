# Rapport B3.4 — Mouvements, manifestes, départs physiques et réceptions

**Phase :** B3.4. **Statut :** terminée (modules développés et testés).
**Base réelle :** `.data/inventaire.db` **non touchée**.

## 1. Fichiers créés / modifiés

| Fichier | Rôle |
|---|---|
| `src/backend/manifests.mjs` | Manifestes, lignes, exclusions, scellement, départs, réceptions. |
| `src/backend/server.mjs` | Routes `/api/v1` B3.4. |
| `scripts/test-b3-4.mjs` | Tests automatisés B3.4 (27 contrôles). |
| `package.json` | Script `test:b3-4`. |
| `docs/architecture/*B3_4*.md` | Livrables B3.4. |

## 2. Fonctionnalités développées

- Manifestes : création (équipement XOR kit), consultation, liste, lignes, exclusions, scellement, départ, réception.
- Exclusions avant scellement avec validation/rejet.
- Scellement idempotent et atomique.
- Immutabilité après scellement (triggers + service).
- Départ physique explicite : objet passe en `EN_TRANSIT`, asset_movements TRANSFERT.
- Réception événementielle : complète, partielle, constats `RECU/ABSENT/REFUSE/A_CONFIRMER`, observations.
- `A_CONFIRMER` : constat conservé, équipement non converti automatiquement en perdu ; confirmation en nouvel événement.
- Historique des réceptions conservé.

## 3. Statuts et intégrité

Aucune modification directe de `statut_gestion` par PATCH. Transitions via services dédiés, transactions, audit append-only, triggers SQLite.

## 4. Tests

`npm run test:b3-4` → 27/27. Non-régression B3.1/B3.2/B3.3 OK.

## 5. Fonctionnalités non développées (bloquées ou hors périmètre)

- Clôture d'affectation, retours, résolutions, réformes, litiges (phases suivantes).
- Séparation de responsabilité scellement/départ/réception : proposée mais non imposée (non validée).
- Confirmation des `A_CONFIRMER` limitée par le schéma (manifeste reste en transit tant que non résolu).