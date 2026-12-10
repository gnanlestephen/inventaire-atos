# Rapport B3.5 — Litiges et maintenance

Date : 2026-12-08

## Fonctionnalités opérationnelles

- Litiges : ouverture manuelle explicite (`/api/v1/disputes`), suivi d'événements, clôture documentée avec décision/auteur/date.
- Un seul litige ouvert par équipement (contrainte DB).
- Clôture sans modification automatique de présence/statut de gestion.
- Maintenance : création d'ordres, démarrage, retour, clôture avec vérification (`verified`), annulation.
- Mouvements `TRANSFERT_MAINTENANCE` et `RETOUR_MAINTENANCE` liés à l'ordre.
- Équipement placé en `EN_MAINTENANCE` pendant l'intervention et remis `DISPONIBLE` uniquement après vérification serveur et clôture.
- B3.5.1 : vérification enregistrée avec auteur, date, état physique et note ; un booléen client ne suffit plus.

## Fonctionnalités bloquées

- Ouverture automatique de litiges (hors périmètre initial).
- Conversion automatique `NON_LOCALISE` en litige (interdit).

## Limites connues

- Création réservée à `maintenance:open` (GESTIONNAIRE / ADMINISTRATEUR).
- Vérification et clôture réservées à `maintenance:verify` et `maintenance:close` (GESTIONNAIRE / ADMINISTRATEUR).
- Exécution (démarrage, retour) par TECHNICIEN via `maintenance:write`.
- Un seul ordre ouvert ou en cours par équipement.