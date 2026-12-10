# Bilan final B3.5 / B3.5.1

Date : 2026-12-08

## Statut

B3.5 et B3.5.1 sont terminés sur base de recette isolée. Aucun passage à B3.6 n'a été démarré.

## Fonctionnalités opérationnelles

### Retours et clôture d'affectation
- Retours successifs.
- Un composant dans un seul retour ouvert (T-14).
- `RETOUR_PARTIEL` calculé, jamais saisi.
- Progression exposée par API.
- Mouvement `RETOUR_AFFECTATION`.
- Clôture normale conditionnée par retour physique ou résolution terminale du constat exact.
- Clôture exceptionnelle toujours refusée.

### Résolutions et réformes
- Résolution terminale unique par constat.
- Preuve physique obligatoire pour `RETOUR_PHYSIQUE`.
- Justification obligatoire pour `REGULARISATION` et `REFORME`.
- Réforme réservée à GESTIONNAIRE / ADMINISTRATEUR.
- Blocage T-02 si le composant est encore dans un kit.
- Détachement tracé puis réforme autorisée.
- T-21 applique `HORS_SERVICE` + `RETIRE`.

### Litiges
- Ouverture manuelle.
- Un seul litige ouvert par équipement.
- Événements conservés.
- Clôture avec décision, auteur et date (T-16).
- Aucun effet automatique sur présence ou statut de gestion.

### Maintenance
- Création par GESTIONNAIRE / ADMINISTRATEUR.
- Exécution par TECHNICIEN.
- Mouvements `TRANSFERT_MAINTENANCE` et `RETOUR_MAINTENANCE`.
- Passage en `EN_MAINTENANCE`.
- Vérification serveur avec auteur, date, état physique et note.
- Refus si état non conforme.
- Clôture seulement après vérification serveur.
- Remise en disponibilité avec l'état physique vérifié.

### Inventaires
- Sessions et comptages.
- `TROUVE`, `NON_TROUVE`, `ECART_LOCALISATION`.
- `NON_TROUVE` => `NON_LOCALISE`, jamais `PERDU` automatique.
- `ECART_LOCALISATION` sans déplacement automatique.
- Clôture avec anomalies.
- Lignes figées après clôture (T-19).
- Consultation des anomalies.

## Fonctionnalités bloquées

- Clôture exceptionnelle d'affectation : rôles, circuit et justificatifs non définis.
- Workflow multi-étapes de régularisation/réforme : non inventé faute d'arbitrage.
- Ouverture automatique de litige : hors périmètre.

## Tests

| Suite | Résultat |
|---|---|
| `scripts/test-b3-5-1.mjs` | 23/23 |
| `scripts/test-b3-5.mjs` | 12/12 |
| `scripts/test-b3-5-multiprocess.mjs` | 40/40 exécutions, 8 scénarios |
| `npm run test:b3-4` | 27/27 |
| `npm run test:b3-3` | 35/35 |
| `npm run test:b3-2` | 37/37 |
| `npm run test:b3` | 16/16 |
| `npm test` | 18 + 30 |

## Limites restantes

- Le contrôle de corrélation utilise le dernier constat non `PRESENT`. Une règle multi-constats explicite reste à valider.
- La vérification d'état physique est une saisie contrôlée par le serveur, pas une preuve matérielle externe.
- La campagne de concurrence est locale (SQLite WAL), pas un test de charge HTTP multi-instances.
- Les triggers sont couverts par des scénarios applicatifs, pas par une injection SQL exhaustive.
- Aucun frontend B3.5 n'est inclus.

## Protection des données

- `.data/inventaire.db` n'a pas été modifié.
- Aucun reset réel n'a été exécuté.
- Aucune migration réelle n'a été appliquée.
- Toutes les données de test sont fictives et temporaires.

## Condition de clôture

Validation humaine requise avant B3.6.
