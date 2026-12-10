# Validation de la phase B1 — sécurisation du backend

## 1. Vérification des modifications

### Fichiers modifiés
- `src/server.mjs` (autorisation, CSRF, chemins, en-têtes, rate-limit, reset, modules, erreurs).
- `src/auth.mjs` (cookie `Secure` conditionnel).
- `scripts/test-api.mjs` (en-tête `Origin`).
- `scripts/test-security.mjs` (nouveau).
- `package.json` (script `test:security`).

### Vérifications effectuées
- `node --check src/server.mjs` → OK.
- `node --check src/auth.mjs` → OK.
- `npm run test:api` → **30 vérifications réussies**.
- `npm run test:security` → **21 vérifications réussies**.
- Reset désactivé par défaut : `ALLOW_RESET` non défini → `POST /api/reset` renvoie 403 pour tout utilisateur (admin inclus), aucune donnée modifiée (test « reset désactivé → 403 »).
- Aucune route d'écriture ne contourne les contrôles serveur : toutes les écritures passent par `requireAdmin` (politique provisoire) ; les mutations du bot passent par les services métier (`createItem`, `addMovement`, `updateItem`).
- Aucun appel à `/api/reset` sur la base réelle pendant B1/B2.
- Base `.data/inventaire.db*` non modifiée (aucune migration, aucun DDL).

## 2. Défauts constatés

Aucun défaut bloquant. Un point mineur : le contrôle de traversée de chemin dans `serveStatic` utilise `path.relative` (corrigé). Le rate-limit est borné à 1 000 clés (éviction LRU).

## 3. Résultats

| Suite | Résultat |
|---|---|
| API (`test:api`) | 30/30 réussis |
| Sécurité (`test:security`) | 21/21 réussis |

## 4. Conclusion

La phase B1 est validée. Le backend applique une politique provisoire restrictive (admin = écriture, operateur = lecture) avec CSRF durci, cookie sécurisé, chemins vérifiés, erreurs génériques et reset désactivé par défaut.
