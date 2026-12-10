# Plan des corrections restantes — ATOS INVENTORY

**Priorités :** B = bloquant pour l'intégration, M = majeur, m = mineur.
**Statut :** propositions ; aucune intégration backend n'est démarrée.

## A. Prototype (UI) — corrections restantes

| # | Priorité | Sujet | Détail |
|---|---|---|---|
| P-01 | m | Accessibilité des tableaux | Rendre les lignes focusables (`tabindex`, `role="button"`, activation clavier) |
| P-02 | m | Piège de focus dans les modales/drawers | Focus initial + restauration à la fermeture |
| P-03 | m | `aria-expanded` sur les groupes de navigation | Amélioration de l'annonce |
| P-04 | m | Acteur d'audit figé | Lier à l'utilisateur simulé |
| P-05 | m | Raccourci de clôture d'affectation sans retour | À arbitrer avec le métier |
| P-06 | m | Mouvement de type MAINTENANCE sans ordre de maintenance | À arbitrer |
| P-07 | m | Clôture de litige sans modification de l'équipement | Comportement à confirmer |
| P-08 | m | Références générées par longueur de tableau | Remplacer par compteur transactionnel (backend) |

## B. Backend (sécurité) — corrections à appliquer après autorisation

| # | Priorité | Sujet | Correction |
|---|---|---|---|
| B-01 | B | `POST /api/reset` sans contrôle de rôle | Désactivation hors démo + rôle `admin` + audit |
| B-02 | B | `PUT /api/modules/:name` réécriture arbitraire | Supprimer l'endpoint générique ; routes dédiées transactionnelles |
| B-03 | B | Aucun contrôle de rôle sur les écritures | Middleware de permission par route |
| B-04 | M | `GET /api/users` exposé à tous | Réserver à `admin` |
| B-05 | M | `DELETE /api/items/:id` par tout utilisateur | Désactiver ou réserver à `admin` ; préférer la mise hors service |
| B-06 | M | CSRF : `Origin` absent accepté | Exiger `Origin`/`Referer` sur les mutations |
| B-07 | M | Cookie sans `Secure` | Ajouter `Secure` hors localhost |
| B-08 | M | Fuite de détails SQLite en 500 | Message générique |
| B-09 | M | Traversée de chemin partielle | Vérification via `path.relative` |
| B-10 | m | Rate-limit non borné | Borne LRU + TTL |
| B-11 | m | Sessions expirées non purgées | Purge périodique |
| B-12 | m | En-têtes HTTP de sécurité | CSP, X-Frame-Options, etc. |
| B-13 | m | Pas de changement de mot de passe | Endpoint `/api/auth/password` |

## C. Architecture cible — points à valider

| # | Sujet | Document | Statut |
|---|---|---|---|
| C-01 | Matrice des 5 rôles | `MATRICE_ROLES_CIBLE.md` | À valider par le métier |
| C-02 | Trois axes équipement | `SCHEMA_CIBLE_PROPOSITION.md` §1 | Confirmé dans le schéma cible |
| C-03 | Événements immuables (réceptions, départs, retours, résolutions, litiges, audit) | `SCHEMA_CIBLE_PROPOSITION.md` | Confirmé |
| C-04 | Références via compteur transactionnel | `SCHEMA_CIBLE_PROPOSITION.md` §1.5 | À valider |
| C-05 | Séparation affectation / mouvement | `SCHEMA_CIBLE_PROPOSITION.md` §1.3 | Confirmé |
| C-06 | Migration additive depuis le schéma existant | `MATRICE_MIGRATION.md` | À valider |
| C-07 | API cible `/api/v1` avec permissions côté serveur | `API_CIBLE_PROPOSITION.md` | À valider |
| C-08 | Triggers et vues | `CATALOGUE_TRIGGERS_VUES_PROPOSE.md` | À valider |

## D. Décisions humaines en attente

1. Validation de la matrice des rôles (5 rôles, permissions par module et actions sensibles).
2. Validation du schéma cible (30 domaines, tables, triggers).
3. Validation de la migration additive (aucune donnée détruite).
4. Confirmation du comportement de clôture de litige sur l'équipement.
5. Confirmation du comportement du mouvement de type MAINTENANCE.
6. Autorisation distincte pour l'application des correctifs backend (B-01 à B-13).
7. Choix de la stratégie de déploiement (SQLite local conservé, pas de PostgreSQL/Supabase/D1).

## E. Ordre recommandé d'exécution (après autorisation)

1. Appliquer les correctifs de sécurité backend (B-01, B-02, B-03) — bloquants.
2. Mettre en place la matrice de rôles et les permissions (B-04, B-05).
3. Appliquer les correctifs CSRF/sessions/erreurs (B-06 à B-09).
4. Migrer le schéma (additif) selon `MATRICE_MIGRATION.md`.
5. Implémenter les routes cibles `/api/v1` selon `API_CIBLE_PROPOSITION.md`.
6. Connecter le prototype au backend (remplacer l'état en mémoire).
7. Recette technique selon `PLAN_VALIDATION_TECHNIQUE.md`.
