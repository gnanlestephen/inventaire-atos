# Audit de sécurité du backend existant — ATOS INVENTORY

**Périmètre :** `src/server.mjs`, `src/auth.mjs`, `src/db.mjs`, `public/app.js`, `db/schema.sql`.
**Base SQLite :** non modifiée, non migrée, non connectée à la Preview.
**Endpoint `/api/reset` :** **jamais appelé** pendant cet audit.

## 1. Synthèse

| Niveau | Constat |
|---|---|
| Critique | `POST /api/reset` accessible à tout utilisateur authentifié (effacement / ré amorçage de la base) |
| Critique | `PUT /api/modules/:name` permet à tout utilisateur authentifié de réécrire l'intégralité d'un module (contournement de toutes les règles métier) |
| Majeur | Aucun contrôle de rôle sur les écritures : `admin` et `operateur` ont les mêmes droits d'écriture |
| Majeur | `GET /api/users` expose la liste des comptes à tout utilisateur authentifié |
| Majeur | Suppression physique d'un équipement (`DELETE /api/items/:id`) par tout utilisateur, sans audit |
| Moyen | `assertSameOrigin` laisse passer les requêtes sans en-tête `Origin` |
| Moyen | Cookie de session sans attribut `Secure` |
| Moyen | Fuite potentielle de détails SQLite dans les erreurs 500 |
| Moyen | Traversée de chemin partielle dans `serveStatic` (répertoires frères préfixés par `public`) |
| Moyen | `loginFailures` est une `Map` sans éviction → croissance mémoire non bornée |
| Mineur | Absence d'en-têtes de sécurité HTTP (CSP, X-Frame-Options, X-Content-Type-Options) |
| Mineur | Pas de rotation/renouvellement de session, pas de changement de mot de passe |
| Mineur | `pruneSessions()` uniquement au démarrage |

## 2. Tableau des routes modifiant les données

| Route | Méthode | Authentification | Autorisation | Risque | Correction proposée |
|---|---|---|---|---|---|
| `/api/auth/setup` | POST | aucune (si 0 utilisateur) | aucune | Faible (course possible) | Conserver ; ajouter un verrou transactionnel |
| `/api/auth/login` | POST | aucune | aucune (rate-limit IP) | Faible | Conserver ; rate-limit déjà présent |
| `/api/auth/logout` | POST | cookie | session | Faible | Conserver |
| `/api/categories` | POST | session | **aucune** | Moyen | Rôle `admin` (référentiels) |
| `/api/locations` | POST | session | **aucune** | Moyen | Rôle `admin` |
| `/api/operators` | POST | session | **aucune** | Moyen | Rôle `admin` |
| `/api/users` | GET | session | **aucune** (tout utilisateur) | Majeur (fuite) | `admin` uniquement |
| `/api/users` | POST | session | `admin` | Moyen | Conserver ; valider le rôle contre une liste |
| `/api/modules/:name` | GET | session | aucune | Faible | Lecture OK, mais filtrer par permission |
| `/api/modules/:name` | PUT | session | **aucune** | **Critique** (réécriture arbitraire) | Supprimer l'endpoint générique ; routes dédiées transactionnelles |
| `/api/items` | POST | session | **aucune** | Majeur | Permission `equipments:write` |
| `/api/items/:id` | PATCH | session | **aucune** | Majeur | Permission + `If-Match` |
| `/api/items/:id` | DELETE | session | **aucune** | Majeur (destruction) | Désactiver ou réserver à `admin` ; préférer la mise hors service |
| `/api/items/:id/components` | POST/DELETE | session | **aucune** | Moyen | Permission `kits:write` |
| `/api/items/:id/movements` | POST | session | **aucune** | Majeur | Permission par type de mouvement |
| `/api/items/:id/recap` | POST | session | **aucune** | Faible | Permission de lecture suffisante |
| `/api/movements` | GET | session | aucune | Faible | Filtrer par permission de lecture |
| `/api/bot` | POST | session | **aucune** | Moyen (écriture indirecte) | Permission par action |
| `/api/bot/actions` | POST | session | **aucune** | Majeur (exécute CREATE/MOVEMENT/UPDATE) | Permission + confirmation |
| `/api/reset` | POST | session | **aucune** | **Critique** | Voir §3 |
| `/api/export.csv` | GET | session | aucune | Moyen (diffusion) | Permission `reports:export` |

## 3. `/api/reset` — point critique

**Code actuel (`src/server.mjs:823`) :**

```js
if (segments[1] === "reset" && method === "POST") {
  const body = await readJson(req);
  if (body.mode === "empty") { emptyDatabase(); ... }
  if (body.mode === "demo") { seedDemo(); ... }
}
```

- Aucun test de `currentUser.role`.
- Tout utilisateur authentifié (y compris `operateur`) peut vider ou ré amorcer la base.
- Le frontend (`public/app.js`) expose deux boutons qui appellent cet endpoint (chargement démo et vidage).

**Propositions (à appliquer lors d'une autorisation distincte) :**

1. **Désactivation hors démonstration** : ne monter la route que si `process.env.ALLOW_RESET === "1"` (ou équivalent), et retourner `404` sinon.
2. **Protection stricte** : exiger `currentUser.role === "admin"` ET un jeton de confirmation à usage unique (`Idempotency-Key` / confirmation textuelle) ; journaliser l'action dans un audit persistant.
3. **Ne jamais considérer la dissimulation d'un bouton frontend comme une protection** : le contrôle doit être côté serveur, avant toute mutation.
4. **Alternative recommandée :** remplacer par deux routes distinctes et auditées `/api/admin/reset/empty` et `/api/admin/reset/demo`, protégées par permission `system:reset` (réservée à `ADMINISTRATEUR`).

## 4. Autres faiblesses

### 4.1. CSRF / origine

`assertSameOrigin` (`src/server.mjs:871`) ne vérifie l'origine que si l'en-tête `Origin` est présent. Une requête sans `Origin` (certains clients, anciens navigateurs) est acceptée. Combiné à `SameSite=Strict`, le risque est limité mais non nul. **Correction proposée :** exiger `Origin` ou `Referer` correspondant à l'hôte sur toute mutation, et rejeter (403) en son absence.

### 4.2. Sessions

- Cookie `HttpOnly; SameSite=Strict` mais **sans `Secure`**. En exposition via tunnel/HTTPS, le cookie peut transiter en clair. Ajouter `Secure` conditionnellement (`process.env.NODE_ENV !== "development"`).
- Durée fixe de 7 jours, pas de renouvellement glissant, pas de révocation globale.
- Pas de changement de mot de passe (`/api/auth/password` prévu dans l'API cible).
- `pruneSessions()` uniquement au démarrage : accumulation de sessions expirées.

### 4.3. Rate-limit

`loginFailures` est une `Map` par IP sans éviction ni borne. Une attaque distribuée (IPs variées) fait croître la mémoire sans limite. **Correction :** borne (LRU) et TTL global, ou déport vers un stockage avec expiration.

### 4.4. Traversée de chemin

`serveStatic` utilise `path.normalize` puis `filePath.startsWith(publicDir)`. Un chemin sibling commençant par `public` (ex. `public-secret`) peut être atteint. **Correction :** vérifier avec `path.relative(publicDir, filePath)` et refuser si le résultat commence par `..` ou est absolu.

### 4.5. Fuite d'erreurs

Le gestionnaire global renvoie `error.message` même pour les erreurs 500 (détails SQLite possibles). **Correction :** message générique pour 500, journalisation serveur uniquement.

### 4.6. En-têtes HTTP

Aucun en-tête de sécurité. **Correction proposée :** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, et CSP adaptée.

## 5. Modèle de rôles : écart existant / cible

L'existant ne connaît que `admin` / `operateur`, avec une seule vérification (`role !== 'admin'` pour la création d'utilisateur). Le prototype et l'architecture cible définissent 5 rôles avec une matrice fine. L'écart est documenté dans `MATRICE_ROLES_CIBLE.md` et doit être comblé lors de l'intégration.

## 6. Patch préparatoire (non appliqué)

Les modifications backend restent sous forme de proposition. Aucun code de `src/` n'a été modifié pendant cet audit. Les corrections seront appliquées lors d'une autorisation distincte, en suivant `API_CIBLE_PROPOSITION.md` (routes dédiées, permissions vérifiées côté serveur, événements d'audit transactionnels).

## 7. Vérifications effectuées

- Lecture complète de `src/server.mjs` (946 lignes) et `src/auth.mjs` (122 lignes).
- Recherche de tous les points d'entrée modifiant les données (tableau §2).
- Confirmation que `/api/reset` n'a **pas** été appelé.
- Aucune migration, aucun DDL, aucune modification de `.data/inventaire.db*`.
