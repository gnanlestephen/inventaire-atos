# Corrections de sécurité du backend — ATOS INVENTORY

## 1. Fichiers modifiés

- `src/server.mjs` — autorisation, CSRF, chemins, en-têtes, rate-limit, reset, modules, erreurs.
- `src/auth.mjs` — attribut `Secure` conditionnel sur le cookie de session.
- `scripts/test-api.mjs` — envoi de l'en-tête `Origin` (compatibilité avec le durcissement CSRF).
- `scripts/test-security.mjs` — nouveau (tests de sécurité isolés).
- `package.json` — script `test:security`.

Aucune modification de `db/schema.sql`, `.data/inventaire.db*`, `src/db.mjs`, du prototype UI ni de `public/`.

## 2. Corrections appliquées

### P0 — `/api/reset`

- Route désactivée par défaut (`process.env.ALLOW_RESET !== "1"` → 403).
- `requireAuth` + `requireAdmin` côté serveur avant toute lecture du corps.
- Aucune donnée modifiée si refusé (vérifié par test).

### P0 — `PUT /api/modules/:name`

- `requireAdmin`.
- Validation : `body.rows` doit être un tableau (sinon 400).
- Liste blanche des noms de modules conservée (`MODULE_NAMES`).
- Taille bornée à 2 000 lignes (existant).

### P0 — Autorisations

Politique provisoire appliquée : `admin` = écriture, `operateur` = lecture seule.

Routes d'écriture protégées par `requireAdmin` :
- `POST /api/categories`, `/api/locations`, `/api/operators`
- `GET /api/users` et `POST /api/users` (admin uniquement)
- `POST/PATCH/DELETE /api/items`, `POST /api/items/:id/components`, `DELETE .../components/:id`
- `POST /api/items/:id/movements`, `POST .../recap`
- `POST /api/bot`, `POST /api/bot/actions`
- `PUT /api/modules/:name`

### Routes sensibles

- `GET /api/users` : admin uniquement.
- `DELETE /api/items/:id` : admin + refus si l'objet est référencé dans une composition de kit (409).
- `POST /api/bot/actions` : admin uniquement ; les actions sont toujours exécutées via les services métier (`createItem`, `addMovement`, `updateItem`), jamais par écriture directe.

### Sécurité complémentaire

- CSRF : `assertSameOrigin` exige désormais `Origin` ou `Referer` correspondant à l'hôte ; absence → 403.
- Cookie : attribut `Secure` ajouté conditionnellement (HTTPS/production), `HttpOnly` et `SameSite=Strict` conservés.
- Rate-limit : `loginFailures` borné à 1 000 clés avec éviction du plus ancien ; entrées expirées purgées.
- Traversée de chemin : `serveStatic` vérifie `path.relative(publicDir, filePath)` (refus si `..` ou absolu).
- Erreurs : réponse 500 générique (« Erreur serveur. »), détails journalisés côté serveur uniquement.
- En-têtes HTTP : `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.

## 3. Vulnérabilités corrigées

| Vulnérabilité | Statut |
|---|---|
| Reset accessible à tout utilisateur authentifié | Corrigé (désactivé par défaut + admin) |
| Réécriture arbitraire de modules JSON | Corrigé (admin + validation tableau) |
| Absence de contrôle de rôle sur les écritures | Corrigé (politique provisoire restrictive) |
| `/api/users` exposé à tous | Corrigé (admin uniquement) |
| Suppression arbitraire d'équipement | Encadrée (admin + référence kit) |
| CSRF sans Origin accepté | Corrigé |
| Cookie sans Secure | Corrigé (conditionnel) |
| Rate-limit non borné | Corrigé |
| Traversée de chemin partielle | Corrigé |
| Fuite de détails SQLite en 500 | Corrigé |
| Absence d'en-têtes de sécurité | Corrigé |

## 4. Risques encore ouverts

- Politique de rôles provisoire (admin/operateur) ; la matrice des 5 rôles n'est pas encore implémentée.
- Pas de renouvellement glissant ni de révocation globale de session.
- Pas de changement de mot de passe (`/api/auth/password` non implémenté).
- Purge des sessions expirées uniquement au démarrage.
- `ALLOW_RESET=1` doit rester réservé à un environnement de démonstration isolé.
- Migration du schéma et des routes cibles (`/api/v1`) non démarrées.

## 5. Incompatibilités avec les futures API

- Les routes existantes restent sous `/api` ; la future API cible (`/api/v1`) sera ajoutée sans casser les routes actuelles.
- La politique provisoire (operateur = lecture seule) sera remplacée par la matrice des 5 rôles validée.
- `PUT /api/modules/:name` pourra être supprimé au profit de services dédiés.
- `/api/reset` pourra être retiré une fois les outils d'administration cible en place.
