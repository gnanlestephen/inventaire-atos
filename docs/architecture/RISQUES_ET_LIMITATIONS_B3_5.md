# Risques et limitations B3.5.1

Date : 2026-12-08

## Risques résolus

- Corrélation résolution / constat / affectation renforcée : le constat exact est exigé.
- `RETOUR_PARTIEL` calculé côté serveur.
- Réforme limitée à GESTIONNAIRE / ADMINISTRATEUR.
- Vérification de maintenance enregistrée côté serveur avec auteur et date.
- Transitions de maintenance concurrentes sérialisées par mise à jour conditionnelle.

## Risques restants

- Règle multi-constats non explicitement validée : seule la dernière ligne non `PRESENT` est exigée.
- Vérification d'état physique = saisie contrôlée, pas preuve matérielle externe.
- Clôture exceptionnelle d'affectation toujours bloquée.
- Workflow multi-étapes de régularisation/réforme non défini.
- Concurrence testée localement (SQLite WAL), pas en charge HTTP multi-instances.
- Pas de tests d'injection SQL exhaustive sur chaque trigger.

## Limitations

- Les tests B3.5.1 sont fonctionnels (23 checks) plus 40 exécutions concurrentes.
- Aucun frontend B3.5.
- Aucun déploiement ni migration réelle.
