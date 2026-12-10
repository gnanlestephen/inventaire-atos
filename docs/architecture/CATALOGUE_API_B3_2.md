# Catalogue des API B3.2

Base : `/api/v1`. Format JSON UTF-8. Auth par cookie de session. CSRF par contrôle d'origine sur les mutations.

## Authentification et comptes

| Méthode | Route | Permission | Réponse |
|---|---|---|---|
| POST | `/auth/setup` | publique (si aucun compte) | 201 `{user}` |
| POST | `/auth/login` | publique | 200 `{user}` + cookie |
| POST | `/auth/logout` | authentifié | 200 `{ok}` |
| GET | `/auth/me` | authentifié | 200 `{user, role, permissions}` |
| GET | `/users` | `users:read` | liste |
| POST | `/users` | `users:write` | 201 `{user}` |
| PATCH | `/users/:id` | `users:write` | 200 `{user}` |
| GET | `/roles` | `users:read` | liste + permissions |

## Catégories

| Méthode | Route | Permission |
|---|---|---|
| GET | `/categories` | `categories:read` |
| GET | `/categories/:id` | `categories:read` |
| GET | `/categories/:id/usage` | `categories:read` |
| POST | `/categories` | `categories:write` |
| PATCH | `/categories/:id` | `categories:write` |
| DELETE | `/categories/:id` | `categories:write` |

## Emplacements

| Méthode | Route | Permission |
|---|---|---|
| GET | `/locations` | `locations:read` |
| GET | `/locations/:id` | `locations:read` |
| GET | `/locations/:id/usage` | `locations:read` |
| POST | `/locations` | `locations:write` |
| PATCH | `/locations/:id` | `locations:write` |
| DELETE | `/locations/:id` | `locations:write` |

## Équipements

| Méthode | Route | Permission |
|---|---|---|
| GET | `/equipments` | `equipments:read` (filtres q, statut_gestion, presence, etat_physique, category_id, location_id, kit_id, pagination) |
| GET | `/equipments/:id` | `equipments:read` |
| GET | `/equipments/:id/history` | `equipments:read` |
| POST | `/equipments` | `equipments:write` |
| PATCH | `/equipments/:id` | `equipments:write` (statut_gestion refusé) |
| POST | `/equipments/:id/retire` | `equipments:write` |
| DELETE | `/equipments/:id` | `equipments:write` |

## Audit

| Méthode | Route | Permission |
|---|---|---|
| GET | `/audit` | `audit:read` (limit, offset) |

## Santé

| Méthode | Route | Permission |
|---|---|---|
| GET | `/health` | publique |