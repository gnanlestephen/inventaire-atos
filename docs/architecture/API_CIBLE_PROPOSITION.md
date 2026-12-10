# Architecture API cible — proposition

**Statut : conception.** Aucune route n'est implémentée. `src/server.mjs` n'a pas été modifié.

**Principes**
1. **Le frontend ne décide de rien.** Il propose une intention ; le serveur valide l'état, applique la règle et écrit dans une transaction.
2. **Consultation ≠ validation.** Les `GET` sont libres (sous réserve de permission) ; les transitions de workflow sont des `POST` dédiés et idempotents.
3. **Une écriture = un événement d'audit**, dans la même transaction que l'écriture métier.
4. **Les permissions sont vérifiées côté serveur** avant chaque écriture. SQLite n'a pas de RLS : la matrice `role_permissions` est lue, la décision est appliquée en Node.
5. **Aucune référence générée par le client.** Elle vient de `reference_counters`.

---

## 1. Conventions

| Sujet | Règle |
|---|---|
| Base | `/api/v1` |
| Format | JSON UTF-8 ; dates ISO 8601 UTC |
| Auth | cookie de session `HttpOnly`, `SameSite=Strict`, `Secure` hors localhost |
| CSRF | vérification d'origine (`Origin`/`Referer` = origine de l'application) sur toute mutation, **en plus** du cookie |
| Pagination | `?page=1&limit=50` (max 200), réponse `{ items, page, limit, total }` |
| Tri | `?sort=reference&dir=asc` sur une liste blanche de colonnes |
| Filtres | paramètres explicites, jamais de SQL concaténé |
| Erreurs | `{ error: { code, message, details? } }` |
| Codes | `VALIDATION_FAILED` 400 · `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 · `RULE_VIOLATION` 422 · `INTERNAL` 500 |
| Idempotence | header `Idempotency-Key` sur toutes les transitions de workflow |
| Concurrence | `If-Match: <version>` ou `expected_updated_at` sur les entités modifiables |
| Corps d'erreur métier | `RULE_VIOLATION` + `details.rule` (ex. `MANIFEST_SEALED`) |

---

## 2. Ressources et routes

### 2.1. Authentification et comptes

| Méthode | Route | Paramètres | Validation | Permission | Réponse |
|---|---|---|---|---|---|
| POST | `/auth/login` | `username`, `password` | non vides, longueur ≤ 120 | publique (rate-limit 8 / 5 min / IP) | 200 `{user}` + cookie · 401 |
| POST | `/auth/logout` | — | session existante | authentifié | 204 |
| GET | `/auth/me` | — | — | authentifié | 200 `{user, permissions}` |
| POST | `/auth/password` | `current`, `next` | politique de mot de passe | authentifié | 204 |
| GET | `/users` | `q`, `role`, `status`, pagination | — | `users:read` | liste |
| POST | `/users` | `username`, `display_name`, `role_code`, `member_id?`, `password` | username unique, rôle existant | `users:write` | 201 |
| PATCH | `/users/:id` | `display_name?`, `role_code?`, `status?` | **dernier admin protégé** | `users:write` | 200 · 422 `LAST_ADMIN` |
| POST | `/users/:id/reset-password` | — | cible existante | `users:write` | 200 `{token}` (usage unique) |
| GET | `/roles` | — | — | `users:read` | liste + permissions |
| PUT | `/roles/:code/permissions` | `permissions[]` | modules connus, `write⇒read` | `users:write` | 200 |
| GET | `/teams` `/members` | filtres | — | `teams:read` | liste |
| POST/PATCH | `/teams`, `/members` | champs | responsable ∈ équipe | `teams:write` | 200/201 |

### 2.2. Référentiels

| Méthode | Route | Remarques |
|---|---|---|
| GET/POST/PATCH | `/categories`, `/locations` | lecture large ; écriture `settings:write` (référentiel) |
| GET | `/categories/:id/usage` | nombre d'équipements et de lignes de modèle |

Contrainte : suppression **refusée** si la catégorie est référencée (`RESTRICT`) → `CONFLICT`.

### 2.3. Équipements

| Méthode | Route | Paramètres | Validation | Permission |
|---|---|---|---|---|
| GET | `/equipments` | `q`, `statut_gestion`, `presence`, `etat_physique`, `category_id`, `location_id`, `kit_id`, pagination | valeurs d'énumération | `equipments:read` |
| GET | `/equipments/:id` | — | — | `equipments:read` |
| POST | `/equipments` | `name`, `category_id`, `brand`, `model`, `serial?`, `location_id?`, axes | catégorie existante ; `serial` unique si fourni | `equipments:write` |
| PATCH | `/equipments/:id` | champs modifiables | **trois axes validés séparément** ; `presence ∈ PERDU/VOLE ⇒ statut ∉ DISPONIBLE/AFFECTE/DANS_KIT` | `equipments:write` |
| GET | `/equipments/:id/history` | — | — | `equipments:read` |
| POST | `/equipments/:id/retire` | `reason`, `etat_physique` | aucune affectation ouverte, aucun kit actif | `equipments:write` |

`PATCH` ne permet **jamais** de changer `statut_gestion` librement : les transitions `AFFECTE`, `DANS_KIT`, `EN_TRANSIT`, `EN_MAINTENANCE` sont produites par les services correspondants. Seules `DISPONIBLE` et `RETIRE` sont pilotables directement (et `RETIRE` via la route dédiée).

### 2.4. Modèles et kits

| Méthode | Route | Validation | Permission |
|---|---|---|---|
| GET/POST | `/kit-models` | code + version uniques | `kits:write` |
| GET | `/kit-models/:id` | inclut lignes et kits rattachés | `kits:read` |
| POST | `/kit-models/:id/lines` | catégorie existante, quantité > 0, unicité (modèle, catégorie) | `kits:write` |
| PATCH/DELETE | `/kit-models/:id/lines/:lineId` | **refusé si modèle `ACTIF` utilisé par un kit** → `RULE_VIOLATION` | `kits:write` |
| POST | `/kit-models/:id/versions` | duplique en version n+1 (`BROUILLON`) | `kits:write` |
| GET | `/kits` | filtres statut/modèle/emplacement | `kits:read` |
| POST | `/kits` | modèle `ACTIF` obligatoire | `kits:write` |
| GET | `/kits/:id` | composition + complétude calculée | `kits:read` |
| POST | `/kits/:id/components` | `equipment_id` ; refus si déjà dans un kit, si affecté, si en maintenance | `kits:write` |
| DELETE | `/kits/:id/components/:equipmentId` | date le détachement (`detached_at`) | `kits:write` |

**Transaction** `POST /kits/:id/components` : vérifier l'objet → insérer `kit_equipments` → trigger de synchronisation → audit. `BEGIN IMMEDIATE` pour éviter deux rattachements simultanés.

### 2.5. Affectations

| Méthode | Route | Validation | Permission |
|---|---|---|---|
| GET | `/assignments` | `status`, `beneficiary_type`, `object_type`, pagination | `assignments:read` |
| POST | `/assignments` | **XOR objet**, **XOR bénéficiaire**, aucun objet déjà affecté, objet ni en maintenance ni dans un kit | `assignments:write` |
| GET | `/assignments/:id` | — | `assignments:read` |
| POST | `/assignments/:id/close` | interdit si retour ouvert | `assignments:write` |

Erreurs : `CONFLICT` (`OBJECT_ALREADY_ASSIGNED`), `RULE_VIOLATION` (`OBJECT_IN_MAINTENANCE`, `BENEFICIARY_AMBIGUOUS`).

### 2.6. Mouvements

| Méthode | Route | Remarques |
|---|---|---|
| GET | `/movements` | filtre par objet, type, période |
| POST | `/movements` | **uniquement** `ENTREE`, `SORTIE`, `TRANSFERT` manuels ; les types `AFFECTATION`, `RETOUR_AFFECTATION`, `TRANSFERT_MAINTENANCE`, `RECEPTION` sont créés par les services |

Une tentative de `POST /movements` avec un type réservé renvoie `RULE_VIOLATION` (`RESERVED_MOVEMENT_TYPE`).

### 2.7. Manifestes, départs, réceptions

| Méthode | Route | Validation | Permission |
|---|---|---|---|
| GET | `/manifests` | filtres statut/destination | `manifests:read` |
| POST | `/manifests` | objet XOR, destination ≠ origine, statut forcé `BROUILLON` | `manifests:write` |
| GET | `/manifests/:id` | lignes, exclusions, départ, réception | `manifests:read` |
| POST | `/manifests/:id/lines` | manifeste `BROUILLON`, objet non exclu, non déjà présent | `manifests:write` |
| DELETE | `/manifests/:id/lines/:lineId` | manifeste `BROUILLON` uniquement | `manifests:write` |
| POST | `/manifests/:id/exclusions` | `reason` obligatoire ; `BROUILLON` | `manifests:write` |
| POST | `/manifests/:id/exclusions/:excId/validate` | transition `EN_ATTENTE → VALIDEE/REJETEE`, `validated_by` serveur | `manifests:write` |
| **POST** | **`/manifests/:id/seal`** | **voir service S-1** | `manifests:seal` |
| POST | `/manifests/:id/departures` | **voir service S-2** | `departures:write` |
| POST | `/manifests/:id/receptions` | **voir service S-3** | `receptions:write` |
| GET | `/receptions`, `/receptions/:id` | lecture | `receptions:read` |

### 2.8. Retours, résolutions, litiges

| Méthode | Route | Validation | Permission |
|---|---|---|---|
| GET | `/returns` | filtres | `returns:read` |
| POST | `/assignments/:id/returns` | affectation non close ; une seule ligne par composant ; **un composant, un retour ouvert** | `returns:write` |
| GET | `/returns/:id` | lignes + résolutions | `returns:read` |
| POST | `/returns/:id/close` | **voir service S-5** | `returns:write` |
| POST | `/returns/:id/lines/:lineId/resolution` | **voir service S-6** | `resolutions:write` |
| GET | `/disputes` | filtres statut/priorité | `disputes:read` |
| POST | `/disputes` | source de constat obligatoire, un seul litige ouvert par équipement | `disputes:write` |
| POST | `/disputes/:id/events` | commentaire ou pièce | `disputes:write` |
| POST | `/disputes/:id/close` | **voir service S-7** | `disputes:write` |

### 2.9. Maintenance, consommables, inventaires

| Méthode | Route | Remarques |
|---|---|---|
| GET/POST | `/maintenance-orders` | ouverture ⇒ objet `EN_MAINTENANCE` (service) |
| POST | `/maintenance-orders/:id/close` | objet reste `EN_MAINTENANCE` si un autre ordre est ouvert |
| GET/POST | `/consumables` | — |
| POST | `/consumables/:id/movements` | `type`, `quantity`, `reason` ; `quantity_after` **calculé serveur** |
| GET/POST | `/inventories` | périmètre obligatoire |
| POST | `/inventories/:id/lines` | campagne `EN_COURS` ; constat obligatoire |
| POST | `/inventories/:id/close` | refuse si lignes manquantes non justifiées **[À ARBITRER]** |

### 2.10. Gouvernance et rapports

| Méthode | Route | Remarques |
|---|---|---|
| GET | `/audit` | **lecture seule**, filtres module/acteur/période, pagination obligatoire |
| GET | `/reports/kpis` | `v_dashboard_kpis` |
| GET | `/reports/completeness` | `v_kit_completeness` |
| GET | `/reports/export?type=…&format=csv` | équipements, kits, mouvements, litiges, audit ; BOM UTF-8, séparateur `;`, neutralisation des formules |
| GET | `/health` | `{ ok, version, db: 'ok' }` |

---

## 3. Services métier transactionnels

Chacun : `BEGIN IMMEDIATE` → vérifications → écritures → audit → `COMMIT`. En cas d'échec : `ROLLBACK`, aucune écriture partielle.

### S-1 `sealManifest(manifestId, actor, sealNumber)`
- **Préconditions** : statut `BROUILLON` ; ≥ 1 ligne `included=1` ; aucune exclusion `EN_ATTENTE` ; `sealNumber` non utilisé.
- **Effets** : statut `SCELLE`, `sealed_at`, `sealed_by`, scellé ; audit.
- **Erreurs** : `RULE_VIOLATION` `MANIFEST_NOT_DRAFT`, `EMPTY_MANIFEST`, `PENDING_EXCLUSION`, `SEAL_ALREADY_USED`.
- **Permission** : `manifests:seal` (GESTIONNAIRE et ADMINISTRATEUR seulement).

### S-2 `declareDeparture(manifestId, actor, {departedAt, sealNumber})`
- **Préconditions** : manifeste `SCELLE` ; scellé identique ; `departedAt ≥ sealed_at` ; aucun départ existant.
- **Effets** : `departures` (`A_DEPART`), manifeste `EN_TRANSIT`, objets `EN_TRANSIT`, `asset_movements` `TRANSFERT`, audit.
- **Erreurs** : `MANIFEST_NOT_SEALED`, `SEAL_MISMATCH`, `DEPARTURE_ALREADY_DECLARED`.

### S-3 `recordReception(manifestId, actor, {lines[], type, receivedAt, locationId})`
- **Préconditions** : départ existant ; manifeste `EN_TRANSIT` ; chaque ligne ∈ manifeste et non exclue ; `receivedAt ≥ departed_at`.
- **Effets** : `receptions` + `reception_lines` (immuables), manifeste `RECEPTIONNE`, mise à jour des objets (`RECU` ⇒ `PRESENT`, `ABSENT/REFUSE` ⇒ litige à ouvrir), audit.
- **Erreurs** : `NO_DEPARTURE`, `LINE_NOT_IN_MANIFEST`, `LINE_EXCLUDED`, `DUPLICATE_CONSTAT`.
- **Note** : `A_CONFIRMER` **n'est pas** une présence ; il ne modifie pas `presence`.

### S-4 `openReturn(assignmentId, actor, {lines[], returnedAt})`
- **Préconditions** : affectation `ACTIVE` ; composants ∈ objet affecté ; aucun composant déjà en retour ouvert.
- **Effets** : `returns` (`RETOUR_EN_COURS`), `return_lines`, affectation `RETOUR_EN_COURS`, `asset_movements` `RETOUR_AFFECTATION` (unique), audit.

### S-5 `closeReturn(returnId, actor)`
- **Préconditions** : chaque ligne non `PRESENT` possède une résolution `RESOLU`.
- **Effets** : retour `CLOTURE`, affectation `CLOTUREE`, objets `DISPONIBLE`/`RETIRE` selon résolution, audit.
- **Erreur** : `UNRESOLVED_COMPONENTS` avec la liste des lignes bloquantes.

### S-6 `resolveComponent(lineId, actor, {type, justification, documentId?})`
- **Préconditions** : aucune résolution terminale existante sur ce constat ; `REGULARISATION` ⇒ justification ≥ 10 caractères.
- **Effets** : `component_resolutions` `RESOLU`, pièce éventuelle, audit.
- **Erreur** : `RESOLUTION_ALREADY_TERMINAL`.

### S-7 `closeDispute(disputeId, actor, {decision, closedAt})`
- **Préconditions** : litige non clos ; décision non vide.
- **Effets** : statut `CLOTURE`, `closed_by`, `closed_at`, `decision`, événement, audit.
- **Erreur** : `DECISION_REQUIRED`.

### S-8 `closeMaintenance(orderId, actor)`
- **Effets** : ordre `CLOTURE` ; objet `DISPONIBLE` **sauf** si un autre ordre est ouvert (reste `EN_MAINTENANCE`) ; audit.

---

## 4. Permissions (proposition initiale)

| Module | ADMIN | GESTIONNAIRE | MAGASINIER | TECHNICIEN | LECTEUR |
|---|---|---|---|---|---|
| equipments / kits | W | W | R | R | R |
| assignments | W | W | R | R | R |
| movements | W | W | W | R | R |
| manifests | W (+ seal) | W (+ seal) | W | R | R |
| departures | W | W | W | — | R |
| receptions | W | W | W | W | R |
| returns | W | W | W | R | R |
| resolutions | W | W | — | W | R |
| disputes | W | W | — | R | R |
| maintenance | W | W | — | W | R |
| consumables | W | W | W | R | R |
| inventories | W | W | W | R | R |
| users / roles / settings | W | — | — | — | — |
| audit | R | R | — | — | R |
| reports | R | R | R | R | R |

**Cette matrice est une proposition** issue du prototype ; elle n'est pas validée. Elle doit être confirmée avant implémentation (points métier §7).

---

## 5. Sécurité

| Sujet | Décision |
|---|---|
| Mots de passe | scrypt + sel, inchangé ; jamais renvoyés ni journalisés |
| Sessions | cookie `HttpOnly`, `SameSite=Strict`, expiration 7 j, `revoked_at` |
| CSRF | contrôle d'origine sur toute mutation (déjà présent côté serveur actuel — à conserver) |
| Rate limiting | connexion 8 échecs / 5 min / IP |
| Autorisation | middleware `requirePermission(module, 'write')` **avant** le handler |
| Objets | le serveur dérive toujours l'utilisateur de la session, jamais d'un `userId` fourni |
| Dernier admin | contrôle service + trigger T-11 |
| Journal | écriture système, aucune route d'écriture/modification/suppression |
| Données sensibles | pas de données personnelles dans les URL ; pagination obligatoire sur l'audit |
| Erreurs | message générique en production, détail en développement |

**Rappel explicite** : SQLite n'offre ni rôles SQL ni RLS. Si le fichier `.db` est lisible par un autre processus, les données sont accessibles. La sécurité repose sur le système de fichiers, le serveur Node et HTTPS — pas sur la base.

---

## 6. Écarts entre le prototype et cette API

| Écran du prototype | Ce que l'API impose en plus |
|---|---|
| Tous les « Nouveau » | validation serveur + permission + audit |
| Scellement, départ, réception, retour, résolution, clôture | routes dédiées idempotentes, pas un `PATCH` générique |
| Badges de navigation | compteurs calculés par les vues, pas par le client |
| Filtres | paramètres validés, pas de filtrage côté navigateur |
| Changement de rôle simulé | supprimé : le rôle vient de la session |
| Exports CSV | générés serveur, neutralisation des formules |
| Messages de refus | codes d'erreur exploitables par l'UI |

---

## 7. Ordre d'implémentation proposé

1. Référentiels + auth + permissions (socle).
2. Équipements, kits, modèles (lecture/écriture simple).
3. Affectations + mouvements manuels.
4. Manifestes + scellement + départ.
5. Réceptions + litiges.
6. Retours + résolutions.
7. Maintenance, consommables, inventaires.
8. Rapports, exports, audit.
9. Tests d'intégration et recette sur base isolée.

Aucune de ces étapes n'est engagée à ce jour.
