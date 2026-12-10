# Arbitrages métier B3.3

## 1. Points en attente d'arbitrage concernant B3.3

### A. Clôture d'affectation sans retour physique (Décision G)
- **Fonctionnalités bloquées** : `POST /assignments/:id/close` et toute transition vers `CLOTUREE` sans retour physique.
- **Décision attendue** : procédure exceptionnelle officielle (motif, justificatif, rôles autorisés) ou interdiction stricte.
- **Options** : (1) interdire toute clôture sans retour ; (2) autoriser une procédure exceptionnelle tracée avec motif et validation hiérarchique.
- **Implémentation actuelle** : aucune route de clôture exposée ; les affectations restent `ACTIVE`.

### B. Régularisations / réformes — seuil et validateur (Décision D)
- **Fonctionnalités bloquées** : résolutions `REGULARISATION`/`REFORME`, déclenchement de la réforme automatique (trigger T-21).
- **Décision attendue** : seuil exact de justification, validateur hiérarchique éventuel.
- **Implémentation actuelle** : non implémenté (phase suivante).

### C. Rôles autorisés à créer des ordres de maintenance et à décider des réformes
- **Fonctionnalités bloquées** : création/clôture d'ordres de maintenance, décision de réforme.
- **Implémentation actuelle** : non implémenté.

### D. Mappage final des rôles (MATRICE_ROLES_CIBLE §7.2)
- **Fonctionnalités bloquées** : migration des anciens comptes `operateur`.
- **Implémentation actuelle** : aucun compte converti automatiquement ; LECTEUR par défaut.

### E. Option T-21/T-02 (détachement avant réforme)
- **Fonctionnalités bloquées** : réforme d'un équipement composant d'un kit.
- **Implémentation actuelle** : non implémenté.

## 2. Développements indépendants réalisés

- Modèles de kits, lignes, versions.
- Kits réels, composition, comparaison attendu/réel.
- Équipes, membres, responsables.
- Affectations (création, consultation, contrôles d'unicité et de disponibilité).
- Permissions et audit.