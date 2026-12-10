# Catalogue des API B3.3

Base : `/api/v1`. Authentification cookie, CSRF sur mutations, permissions serveur.

## Modèles de kits

| Méthode | Route | Permission |
|---|---|---|
| GET | `/kit-models` | `kit_models:read` |
| GET | `/kit-models/:id` | `kit_models:read` |
| POST | `/kit-models` | `kit_models:write` |
| PATCH | `/kit-models/:id` | `kit_models:write` |
| POST | `/kit-models/:id/versions` | `kit_models:write` |
| POST | `/kit-models/:id/lines` | `kit_models:write` |
| PATCH | `/kit-models/:id/lines/:lineId` | `kit_models:write` |
| DELETE | `/kit-models/:id/lines/:lineId` | `kit_models:write` |

## Kits réels

| Méthode | Route | Permission |
|---|---|---|
| GET | `/kits` | `kits:read` |
| GET | `/kits/:id` | `kits:read` |
| GET | `/kits/:id/composition` | `kits:read` |
| GET | `/kits/:id/completeness` | `kits:read` |
| POST | `/kits` | `kits:write` |
| PATCH | `/kits/:id` | `kits:write` |
| POST | `/kits/:id/components` | `kits:write` |
| DELETE | `/kits/:id/components/:equipmentId` | `kits:write` |
| DELETE | `/kits/:id` | `kits:write` |

## Équipes

| Méthode | Route | Permission |
|---|---|---|
| GET | `/teams` | `teams:read` |
| GET | `/teams/:id` | `teams:read` |
| GET | `/teams/:id/members` | `teams:read` |
| POST | `/teams` | `teams:write` |
| PATCH | `/teams/:id` | `teams:write` |
| DELETE | `/teams/:id` | `teams:write` |

## Membres

| Méthode | Route | Permission |
|---|---|---|
| GET | `/members` | `teams:read` |
| GET | `/members/:id` | `teams:read` |
| POST | `/members` | `teams:write` |
| PATCH | `/members/:id` | `teams:write` |
| DELETE | `/members/:id` | `teams:write` |

## Affectations

| Méthode | Route | Permission |
|---|---|---|
| GET | `/assignments` | `assignments:read` |
| GET | `/assignments/:id` | `assignments:read` |
| POST | `/assignments` | `assignments:write` |