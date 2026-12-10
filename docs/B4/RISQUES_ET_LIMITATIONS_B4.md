# B4 — Risques et limitations identifiés

Aucun de ces points n'a été contourné par une règle inventée dans l'interface.

## 1. Blocages du backend découverts pendant B4

### 1.1 Manifeste de kit — résolu en B4.5

Le manifeste copie la composition réelle à la création ; les lignes sont créées automatiquement. À la réception, les composants restent `DANS_KIT` (seule la présence/localisation change) et le kit passe `DISPONIBLE` si tous les constats sont `RECU`. Le scellement reste bloqué avec raisons listées (`KIT_MANIFEST_NOT_SEALABLE`) et le manifeste devient en lecture seule après scellement. Le départ ne casse pas `DANS_KIT`.

### 1.2 Litige depuis un constat de réception — résolu en B4.5

Les lignes de réception sont exposées par `GET /reception-lines` et `GET /receptions/:id`. L'ouverture d'un litige est manuelle, impose le constat de la ligne (`ABSENT`/`REFUSE`), refuse une origine non litigieuse ou incohérente, et empêche un second litige ouvert pour le même équipement. La clôture est documentée et ne change aucune présence ni statut.

### 1.3 Confirmation d'un constat `A_CONFIRMER` — résolue en B4.5

Le constat est retrouvé par `GET /reception-lines` (filtre `pending=1` possible) avec équipement, manifeste, réception et mouvement d'origine. La confirmation crée un nouvel événement de réception avec `parent_reception_id`, auteur et date, et conserve l'événement initial. Aucun écrasement ni conversion en `PERDU`. La double confirmation est refusée.

### 1.4 Cas métier laissés ouverts par B3.5

- Règle multi-constat non tranchée.
- Preuve matérielle indépendante non spécifiée.
- Clôture exceptionnelle d'affectation non exposée.
- Réforme multi-étapes non exposée.
- Ouverture automatique de litige non implémentée (choix assumé).

### 1.5 Paramètres métier non inventés

- Règle de réservation.
- Seuil d'alerte autre que `min_quantity`.
- Règle de réapprovisionnement.
- Règle d'affectation consommable → kit ou affectation.

## 2. Limites de l'interface

1. **Sélecteurs plafonnés à 200 éléments.** Les données de référence (équipements, kits, membres) sont chargées avec `limit=200`. Au-delà, un élément peut manquer dans une liste déroulante. Les listes principales restent paginées côté serveur.
2. **Pas de verrou optimiste.** Deux utilisateurs qui modifient la même fiche : le dernier enregistrement gagne.
3. **Pas de fusion de doublons** ni de recherche globale multi-modules.
4. **Pas de brouillon local.** Un rechargement perd une saisie non soumise.
5. **Session de 7 jours sans renouvellement.** Le retour à la connexion se fait à la première réponse 401.
6. **Export CSV seulement**, plafonné à 5 000 lignes par le serveur. Le message le dit avant et après l'export.
7. **Anomalies d'inventaire calculées à l'affichage** (10 premières campagnes ouvertes), faute de rapport serveur dédié.
8. **Audit sans filtre** : pagination par `limit`/`offset` seulement.
9. **Pas d'alertes temps réel** (pas de WebSocket, pas de notifications).
10. **Accessibilité** : focus visible, libellés et rôles ARIA de base, mais aucun audit RGAA/WCAG complet.

## 3. Risques opérationnels

- Le service statique ajouté sert tout `public/`. La traversée de répertoire est bloquée et testée, mais un fichier déposé dans `public/` serait public par construction.
- La base de recette `.data/b4-recette.db` contient des données fictives. Elle ne doit pas être confondue avec `.data/inventaire.db`, jamais touchée.
- La matrice sensible dupliquée peut diverger si `roles.mjs` change sans mise à jour de `public/js/session.js`.

## 4. Recommandations avant B5

1. ~~Trancher le manifeste de kit~~ — résolu en B4.5.
2. ~~Exposer les lignes de réception et la confirmation `A_CONFIRMER`~~ — résolu en B4.5.
3. Exposer les actions sensibles dans `/auth/me`.
4. Ajouter un compteur d'anomalies dans les rapports d'inventaire.
5. Ajouter des filtres à l'audit et une recherche paginée pour les sélecteurs.
