# Catalogue des API B3.4

Base : `/api/v1`. Authentification cookie, CSRF sur mutations, permissions serveur.

## Manifestes

| Méthode | Route | Permission |
|---|---|---|
| GET | `/manifests` | `manifests:read` |
| GET | `/manifests/:id` | `manifests:read` |
| POST | `/manifests` | `manifests:write` |
| POST | `/manifests/:id/lines` | `manifests:write` |
| DELETE | `/manifests/:id/lines/:lineId` | `manifests:write` |
| POST | `/manifests/:id/exclusions` | `manifests:write` |
| POST | `/manifests/:id/exclusions/:excId/validate` | `manifests:write` |
| POST | `/manifests/:id/seal` | `manifests:seal` |
| POST | `/manifests/:id/departure` | `departures:write` |
| POST | `/manifests/:id/reception` | `receptions:write` |

## Départs

| Méthode | Route | Permission |
|---|---|---|
| GET | `/departures` | `departures:read` |

## Réceptions

| Méthode | Route | Permission |
|---|---|---|
| GET | `/receptions` | `receptions:read` |