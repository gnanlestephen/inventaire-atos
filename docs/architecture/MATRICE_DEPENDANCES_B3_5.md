# Matrice de dépendances — Phase B3.5 (mise à jour après validation 2026-12-08)

## 1. Décisions validées

Les décisions A à G du dossier B3.5 sont validées. Les dépendances ci-dessous distinguent ce qui est implémentable maintenant de ce qui reste bloqué par des points secondaires.

## 2. Dépendances entre sujets

| Sujet | Dépend de | Implémentable maintenant | Bloqué / conditionné |
|---|---|---|---|
| Clôture affectation normale | Retours, résolutions | Oui (si retours/résolutions opérationnels) | Procédure exceptionnelle bloquée |
| Retours | Affectations, mouvements | Oui | Aucun blocage majeur |
| Résolutions | Retours/réceptions (constat d'origine) | Oui pour structure et contrôles de base | Régularisations sensibles selon rôles/justificatifs précis |
| Réformes | Résolutions, T-21/T-02, rôles | Oui avec garde-fous | Détachement composant kit doit être explicite/trace ; si non autorisé => blocage |
| Litiges | Équipements, constats | Oui (ouverture manuelle/suivi/clôture) | Ouverture automatique hors périmètre |
| Maintenance | Équipements, mouvements, rôles | Oui | Aucun blocage majeur |
| Inventaires | Emplacements, équipements | Oui (sessions, lignes, clôture, anomalies) | Régularisation post-écart conditionnée |

## 3. Dépendances techniques

- `returns` -> `assignments` (+ mouvement `RETOUR_AFFECTATION`).
- `return_lines` -> composants attendus de l'affectation.
- `component_resolutions` -> constat d'origine (`return_lines` ou `reception_lines`) et preuve de réception pour `RETOUR_PHYSIQUE`.
- `disputes` -> équipement + constat d'origine optionnel mais au moins une origine selon schéma.
- `maintenance_orders` -> équipement ; mouvements maintenance liés à ordre valide.
- `inventories` -> emplacement + responsable ; lignes figées après clôture (T-19).

## 4. Points secondaires bloquants (actions spécifiques)

- Clôture exceptionnelle d'affectation : rôles/circuit/justificatifs non définis => endpoint/action refusée.
- Régularisation/réforme : justification obligatoire ; rôles de décision limités (GESTIONNAIRE/ADMINISTRATEUR). Seuils/validateurs additionnels non définis => pas de workflow multi-étapes inventé.
- Détachement de composant kit avant réforme : doit être explicite et tracé ; si le kit/cycle ne permet pas, la réforme est bloquée.
- Correspondance legacy rôle `operateur` => `LECTEUR` (règle validée, à appliquer quand rencontré).