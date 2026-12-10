# Validation des arbitrages B3.5

- **Date de validation :** 2026-12-08
- **Statut :** décisions approuvées par le responsable du projet. Elles deviennent des règles de référence pour B3.5.
- **Périmètre :** retours, clôtures d'affectation, résolutions, réformes, litiges, maintenance, inventaires physiques.

## Décisions adoptées

### A. Clôture des affectations
1. Clôture normale uniquement si retour physique complet ou résolution terminale valide de chaque composant restant.
2. Une mission terminée ne suffit pas à clôturer.
3. Procédure exceptionnelle distincte possible (motif, justificatif, autorisation, audit).
4. Auteur de la demande et valideur distincts lorsque possible.
5. Dashboards : distinguer affectations actives et en cours de retour.

### B. Retours
1. Retours successifs autorisés pour une même affectation.
2. Un composant ne peut être que dans un seul retour ouvert à la fois.
3. Historique propre à chaque retour.
4. `RETOUR_PARTIEL` calculé depuis les lignes, jamais saisi manuellement.
5. Clôture d'affectation seulement si chaque composant est retourné physiquement ou a une résolution terminale valide.
6. Conserver réception, états constatés, écarts.
7. Lien métier avec le mouvement `RETOUR_AFFECTATION` respecté.

### C. Résolutions
1. Une seule résolution terminale par constat d'origine.
2. Étapes/tentatives non terminales historisées.
3. Aucune suppression/modification silencieuse de l'historique.
4. `RETOUR_PHYSIQUE` relié à une preuve de réception physique réelle.
5. `PRESENT` seul n'est pas une preuve suffisante de réception.
6. `REGULARISATION` et `REFORME` exigent une justification.

### D. Réformes
1. Décision finale : `GESTIONNAIRE` ou `ADMINISTRATEUR`.
2. Motif obligatoire, traçabilité historique/audit.
3. Justificatif documentaire associable selon exigences.
4. Composant de kit : détachement explicite et tracé avant réforme si autorisé par le cycle de vie du kit ; sinon blocage.
5. Ne jamais contourner T-02 pour satisfaire T-21.
6. T-21 : `HORS_SERVICE` + `RETIRE` uniquement après résolution de réforme valide.

### E. Litiges
1. Ouverture manuelle explicite (fonctionnement initial).
2. Un seul litige ouvert par équipement.
3. Clôture exige décision documentée, auteur, date.
4. Clôture sans modification automatique de présence/statut.
5. Ouverture automatique non implémentée en initial.

### F. Maintenance
1. Création/validation des ordres par `GESTIONNAIRE` ou `ADMINISTRATEUR`.
2. Exécution technique par `TECHNICIEN`.
3. `TRANSFERT_MAINTENANCE` lié à un ordre valide.
4. Équipement en `EN_MAINTENANCE` pendant l'intervention.
5. Retour via `RETOUR_MAINTENANCE`.
6. Vérification du retour avant remise en disponibilité.
7. Clôture respecte contrôle de retour et responsabilités.

### G. Inventaires physiques
1. Clôture de session possible avec écarts.
2. Anomalies visibles et suivies après clôture.
3. `NON_TROUVE` => `NON_LOCALISE`, jamais `PERDU` automatique.
4. `PERDU` = décision humaine explicite.
5. `ECART_LOCALISATION` => examen avant modification définitive.
6. Lignes figées après clôture (T-19).
7. `NON_TROUVE` crée une anomalie traçable, pas automatiquement un litige.
8. Régularisations ultérieures explicites et auditées.

## Règles communes validées
- Cinq rôles conservés : `ADMINISTRATEUR`, `GESTIONNAIRE`, `MAGASINIER`, `TECHNICIEN`, `LECTEUR`.
- Ancien rôle `operateur` => `LECTEUR` par défaut.
- Réutiliser exclusivement la matrice de permissions validée.
- Séparer demande/validation pour opérations sensibles lorsque possible.
- Audit append-only.
- Transactions pour atomicité.
- Aucune modification générique directe de `statut_gestion`.
- Trois dimensions indépendantes : état physique, présence, statut de gestion.

## Conséquences techniques
- Les services B3.5 doivent être transactionnels et audités.
- Les contrôles de rôle sont côté serveur.
- Les clôtures/retours/résolutions doivent valider la cohérence des lignes avant commit.
- La réforme doit vérifier l'appartenance à un kit et bloquer si détachement non autorisé.
- Les inventaires clôturés ne doivent plus accepter de modification de lignes.
- Les anomalies d'inventaire sont consultables mais ne déclenchent pas de litige/régularisation automatique.

## Points secondaires encore ouverts (non bloquants pour la structure, bloquants pour certaines actions)
- Rôles exacts/circuit/justificatifs acceptables pour la clôture exceptionnelle d'affectation.
- Rôles exacts pour validation des régularisations/réformes au-delà de la règle générale (seuils/approbations).
- Table de correspondance finale des rôles legacy (détail opérationnel).
- Option T-21/T-02 : procédure de détachement explicite du composant de kit avant réforme (à définir dans le service, sans contournement).
- Types/forme des justificatifs documentaires (document_id existant ou référence externe) pour régularisations/réformes.

## Consigne d'implémentation
- Ne pas implémenter la clôture exceptionnelle tant que ses contrôles ne sont pas définis.
- Ne pas activer une régularisation/réforme sans les contrôles de rôle/justificatif définis.
- Toute action bloquée doit être refusée explicitement par l'API avec erreur métier claire.