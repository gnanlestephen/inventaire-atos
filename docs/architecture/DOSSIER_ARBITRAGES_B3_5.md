# Dossier d'arbitrages — Phase B3.5 (retours, résolutions, litiges, maintenances, inventaires)

**Statut :** validé par le responsable du projet le 2026-12-08. Les points ci-dessous sont des décisions de référence (pas des recommandations). Voir `VALIDATION_ARBITRAGES_B3_5.md`.

## A. Clôture des affectations — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | Décision G : pas de clôture d'affectation sans retour physique, sauf procédure exceptionnelle distincte avec motif, justificatif et audit. |
| Décision | Clôture normale uniquement après retour physique complet ou résolution terminale valide de chaque composant restant. Mission terminée insuffisante. Procédure exceptionnelle distincte possible (motif, justificatif, autorisation, audit) ; auteur de la demande et valideur distincts lorsque possible. Tableaux de bord : distinguer actif / en cours de retour. |
| Blocage restant | Clôture exceptionnelle non implémentée tant que rôles exacts, circuit de validation et justificatifs acceptables ne sont pas définis. |

## B. Retours — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | Tables `returns`/`return_lines` ; T-13/T-14 ; `RETOUR_PARTIEL` progression. |
| Décision | Retours successifs autorisés ; un composant dans un seul retour ouvert à la fois ; historique par retour ; `RETOUR_PARTIEL` calculé depuis les lignes (jamais saisi) ; clôture affectation seulement si chaque composant retourné physiquement ou résolu terminalement ; conserver réception, états constatés, écarts ; lien métier avec `RETOUR_AFFECTATION`. |
| Blocage restant | Aucun sur le fonctionnement normal ; la clôture exceptionnelle reste bloquée. |

## C. Résolutions — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | `component_resolutions` ; T-15/T-21 ; justification pour REGULARISATION/REFORME. |
| Décision | Une seule résolution terminale par constat d'origine ; tentatives non terminales historisées ; aucune suppression/modification silencieuse ; `RETOUR_PHYSIQUE` relié à une preuve de réception physique réelle (`PRESENT` seul insuffisant) ; justification obligatoire pour `REGULARISATION`/`REFORME`. |
| Blocage restant | Rôles/seuils/justificatifs acceptables à préciser avant activation des régularisations dépendantes. |

## D. Réformes — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | `REFORME` résolution terminale ; T-21 ; T-02. |
| Décision | Décision finale par `GESTIONNAIRE` ou `ADMINISTRATEUR` ; motif obligatoire ; traçabilité ; justificatif documentaire associable ; composant de kit détaché explicitement et de manière tracée avant réforme si autorisé, sinon blocage ; ne jamais contourner T-02. |
| Blocage restant | Procédure de détachement de composant de kit à implémenter de façon tracée ; justificatifs documentaires précis selon matrice. |

## E. Litiges — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | `disputes`/`dispute_events` ; T-16 ; clôture ne modifie pas présence/statut. |
| Décision | Ouverture manuelle explicite initiale ; un seul litige ouvert par équipement ; clôture = décision documentée + auteur + date ; pas de modification automatique présence/statut ; pas d'ouverture automatique en initial. |
| Blocage restant | Ouverture automatique future hors périmètre. |

## F. Maintenance — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | `maintenance_orders` ; mouvements `TRANSFERT_MAINTENANCE`/`RETOUR_MAINTENANCE`. |
| Décision | Création/validation par `GESTIONNAIRE`/`ADMINISTRATEUR` ; exécution par `TECHNICIEN` ; transfert lié à ordre valide ; équipement en `EN_MAINTENANCE` pendant intervention ; retour par `RETOUR_MAINTENANCE` ; vérification avant remise en disponibilité ; clôture respecte contrôle de retour et responsabilités ; aucun retour automatique à `DISPONIBLE`. |
| Blocage restant | Détails fins de workflow/justificatifs selon matrice. |

## G. Inventaires physiques — VALIDÉ

| Élément | Contenu |
|---|---|
| Règle existante | `inventories`/`inventory_lines` ; T-19. |
| Décision | Clôture possible avec écarts ; anomalies visibles/suivies ; `NON_TROUVE` => `NON_LOCALISE` jamais `PERDU` automatique ; `PERDU` décision humaine explicite ; `ECART_LOCALISATION` => examen avant modification définitive ; lignes figées après clôture ; `NON_TROUVE` crée anomalie traçable mais pas litige automatique ; régularisations ultérieures explicites/auditées. |
| Blocage restant | Régularisations dépendantes d'arbitrages secondaires (rôles/justificatifs). |

## Points communs validés

- Rôles : `ADMINISTRATEUR`, `GESTIONNAIRE`, `MAGASINIER`, `TECHNICIEN`, `LECTEUR`.
- `operateur` legacy => `LECTEUR` par défaut.
- Matrice des permissions validée réutilisée.
- Séparation demande/validation pour opérations sensibles lorsque possible.
- Audit append-only, transactions, pas de modification générique directe de `statut_gestion`.
- Trois dimensions indépendantes : état physique, présence, statut de gestion.