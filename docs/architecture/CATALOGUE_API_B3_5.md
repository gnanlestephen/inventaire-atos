# Catalogue API B3.5

Date : 2026-12-08

## Retours

- `GET /api/v1/returns`
- `GET /api/v1/returns/:id`
- `GET /api/v1/returns/:id/progress`
- `POST /api/v1/returns`
- `POST /api/v1/returns/:id/lines`
- `POST /api/v1/returns/:id/close`

## Résolutions

- `GET /api/v1/resolutions`
- `GET /api/v1/resolutions/:id`
- `POST /api/v1/resolutions`
- `POST /api/v1/resolutions/:id/resolve`

## Litiges

- `GET /api/v1/disputes`
- `GET /api/v1/disputes/:id`
- `POST /api/v1/disputes`
- `POST /api/v1/disputes/:id/events`
- `POST /api/v1/disputes/:id/close`

## Maintenance

- `GET /api/v1/maintenance`
- `GET /api/v1/maintenance/:id`
- `POST /api/v1/maintenance`
- `POST /api/v1/maintenance/:id/start`
- `POST /api/v1/maintenance/:id/return`
- `POST /api/v1/maintenance/:id/verify` (état physique + note ; vérification serveur)
- `POST /api/v1/maintenance/:id/close` (exige une vérification serveur préalable)
- `POST /api/v1/maintenance/:id/cancel`

## Inventaires

- `GET /api/v1/inventories`
- `GET /api/v1/inventories/:id`
- `POST /api/v1/inventories`
- `POST /api/v1/inventories/:id/lines`
- `PATCH /api/v1/inventories/:id/lines/:lineId`
- `POST /api/v1/inventories/:id/close`
- `GET /api/v1/inventories/:id/anomalies`

## Affectations (extension)

- `POST /api/v1/assignments/:id/close` (clôture normale uniquement).