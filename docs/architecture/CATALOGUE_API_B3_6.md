# Catalogue API B3.6 — consommables, rapports, exports

Date : 2026-12-09
Préfixe : `/api/v1`
Toutes les routes exigent une session valide. Les écritures exigent l'origine
(protection CSRF) et écrivent dans `audit_log` dans la même transaction.

## 1. Consommables

| Méthode | Route | Permission | Description |
|---|---|---|---|
| GET | `/consumables` | `consumables:read` | Liste paginée. Filtres : `q`, `category`, `location_id`, `low_stock=1`, `page`, `limit`. |
| GET | `/consumables/categories` | `consumables:read` | Catégories réellement présentes, avec nombre de références et quantité totale. |
| GET | `/consumables/summary` | `consumables:read` | Indicateurs : références, quantité totale, ruptures, alertes, répartition par catégorie. |
| GET | `/consumables/:id` | `consumables:read` | Fiche avec `stock_status` (`OK`, `ALERTE`, `RUPTURE`). |
| POST | `/consumables` | `consumables:write` | Création. Le stock démarre à 0 ; il ne change que par mouvement. |
| PATCH | `/consumables/:id` | `consumables:write` | Met à jour nom, catégorie, unité, seuil, emplacement. Jamais la quantité. |
| GET | `/consumables/movements` | `consumables:read` | Historique global. Filtres : `consumable_id`, `type`, `location_id`, `from`, `to`, `page`, `limit`. |
| GET | `/consumables/:id/movements` | `consumables:read` | Historique d'un consommable. |
| POST | `/consumables/:id/movements` | `consumables:write` (ENTREE/SORTIE), `consumables:adjust` (AJUSTEMENT) | Mouvement de stock tracé. |

### Corps d'un mouvement

```json
{ "type": "ENTREE", "quantity": 10, "reason": "Livraison" }
{ "type": "SORTIE", "quantity": 4, "reason": "Service courrier" }
{ "type": "AJUSTEMENT", "quantity_delta": -1, "reason": "Casse constatée" }
```

- `ENTREE` / `SORTIE` : `quantity` entier > 0.
- `AJUSTEMENT` : `quantity_delta` entier non nul, signé, motif obligatoire.
- Stock insuffisant : `422 RULE_VIOLATION`, `details.rule = STOCK_INSUFFISANT`.
- La quantité est recalculée en transaction et vérifiée par le trigger T-17.
- Aucune sortie négative n'est possible.

## 2. Rapports

| Méthode | Route | Permission | Description |
|---|---|---|---|
| GET | `/reports` | `reports:read` | Liste des rapports et de leurs filtres. `readable` indique l'accès du rôle connecté. |
| GET | `/reports/:key` | `reports:read` + lecture du module du rapport | Données + indicateurs synthétiques + colonnes. |
| GET | `/reports/:key/export` | `reports:export` (ADMIN/GEST) + lecture du module | Export CSV. |

### Clés de rapports

`parc`, `equipements-categorie`, `equipements-etat`, `equipements-presence`,
`equipements-statut`, `emplacements`, `kits`, `equipes`, `affectations`,
`mouvements`, `retours`, `resolutions`, `litiges`, `maintenances`,
`inventaires`, `consommables`, `consommables-mouvements`.

Filtres communs : `page`, `limit` (max 500 côté JSON), `from`, `to` (AAAA-MM-JJ)
selon le rapport. Les filtres non applicables sont ignorés.

### Réponse d'un rapport

```json
{
  "report": "consommables",
  "title": "Consommables et stocks",
  "generated_at": "2026-12-09T10:00:00.000Z",
  "filters": { "low_stock": 1 },
  "columns": [{ "key": "reference", "label": "Référence" }],
  "items": [],
  "total": 0,
  "page": 1,
  "limit": 100,
  "summary": { "references": 0, "quantite_totale": 0, "ruptures": 0, "alertes": 0 }
}
```

Les rapports agrégés (`equipements-*`) renvoient une ligne par groupe, sans
pagination, plafonnés à 500 groupes.

## 3. Export CSV

`GET /api/v1/reports/:key/export?...filtres`

- `Content-Type: text/csv; charset=utf-8`
- BOM UTF-8 en tête
- fin de ligne CRLF
- en-têtes = libellés des colonnes
- `Content-Disposition: attachment; filename="atos-<clé>-<horodatage>.csv"`
- plafond : 5000 lignes ; `total` et `truncated` sont tracés dans l'audit
- neutralisation des formules : toute cellule texte commençant par `= + - @`,
  tabulation ou retour chariot est préfixée par `'`
- guillemets doublés, champs contenant `,`, `"` ou un saut de ligne encadrés
- chaque export écrit une entrée `audit_log` : module `reports`, action `export`,
  filtres, nombre de lignes, total, nom de fichier

## 4. Erreurs standardisées

Format inchangé :

```json
{ "error": { "code": "RULE_VIOLATION", "message": "...", "details": { "rule": "STOCK_INSUFFISANT" } } }
```

Codes : `VALIDATION_FAILED` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403,
`NOT_FOUND` 404, `CONFLICT` 409, `RULE_VIOLATION` 422, `INTERNAL` 500.
