# RAPPORT FINAL — Parcours B4.5 (manifestes de kits, litiges de réception, confirmation `A_CONFIRMER`)

Date : 9 décembre 2026 · Statut : **livré, en attente de validation humaine**. B5 non démarré.

## 1. Objectif

Rendre réellement utilisables les trois parcours bloqués pendant B4, sans refaire l'interface et sans démarrer B5 :

1. Manifestes de kits.
2. Litiges depuis des constats de réception.
3. Confirmation d'un constat `A_CONFIRMER`.

L'interface existante est conservée (sidebar blanche, accent bleu, KPI, cartes de filtres, tableaux, badges, responsive). Aucun nouveau framework.

## 2. Manifestes de kits

Comportement livré :

- Un manifeste de kit copie la composition réelle à sa création (`manifest_lines` remplis depuis `kit_equipments` actifs).
- La vue détail affiche la composition du kit, la comparaison attendu/réel, les exclusions et les contrôles de scellement.
- L'ajout manuel de ligne est restreint aux composants actifs absents du manifeste (`NOT_KIT_COMPONENT` sinon).
- Le scellement est bloqué tant que la composition réelle change ; les raisons sont listées (`KIT_MANIFEST_NOT_SEALABLE`).
- Après scellement, le manifeste est en lecture seule (aucun ajout, suppression ni exclusion).
- Le départ ne casse pas `DANS_KIT` : les composants restent `DANS_KIT`, le kit passe `EN_TRANSIT`.
- La réception est kit-aware : les composants restent `DANS_KIT`, seules la présence et la localisation changent. Le kit passe `DISPONIBLE` si tous les constats sont `RECU`.
- Le manifeste reste `EN_TRANSIT` tant qu'il existe des lignes sans constat ou `A_CONFIRMER`. La confirmation crée une nouvelle réception avec `parent_reception_id`.

## 3. Litiges depuis des constats de réception

Comportement livré :

- Les lignes de réception sont exposées avec équipement, manifeste, réception et observation (`GET /receptions/:id`, `GET /reception-lines`).
- L'ouverture est toujours manuelle. Aucune ouverture automatique.
- Le constat est imposé par la ligne d'origine (`ABSENT` ou `REFUSE`). Plus de constat libre.
- Un seul litige ouvert par équipement (index unique côté backend).
- L'origine est liée à l'équipement et au constat (`reception_composant_origine_id`).
- La clôture est documentée (décision écrite) et ne change aucune présence ni statut.
- La vue Litiges présente une carte « Constats de réception » avec filtres par constat et actions Litige/Confirmer.

## 4. Confirmation `A_CONFIRMER`

Comportement livré :

- Le constat est retrouvé avec l'équipement et le mouvement d'origine affichés.
- La confirmation crée un nouvel événement de réception (`parent_reception_id`) avec auteur et date.
- L'événement initial reste inchangé ; l'historique liste les confirmations.
- Jamais d'écrasement du constat, jamais de conversion en `PERDU`.
- La double confirmation est refusée (`Constat déjà confirmé`).

## 5. Routes créées ou modifiées

### Backend

- `GET /receptions/:id` — détail d'une réception avec lignes et confirmations.
- `GET /reception-lines` — liste des constats de réception (filtres `manifest_id`, `equipment_id`, `constat`, `pending`).
- `POST /reception-lines/:id/confirm` — confirmation d'un constat `A_CONFIRMER`.

### Frontend

- Route `#/receptions/:id` → `receptionDetail` (`public/js/views/manifests.js`).
- Carte « Constats de réception » dans `#/disputes` (`public/js/views/ops.js`).
- Helpers partagés `openDisputeForOrigin`, `openConfirmationForLine` (`public/js/views/shared.js`).

## 6. Vérifications

- `npm run test:b4-5` : **19 contrôles HTTP réussis, 0 échec**.
- Régressions : `npm test` 30/30, `test:b4` 23/23, `test:b3-4` 27/27, `test:b3-5` 12/12, `test:b3-5-1` 23/23, `test:b3-5-mp` OK, `test:b3-6` 41/41.
- Navigateur Chrome headless : captures dans `CAPTURES_PARCOURS_MANIFESTES_KITS/` (7), `CAPTURES_PARCOURS_LITIGES_RECEPTION/` (4), `CAPTURES_PARCOURS_CONFIRMATION/` (4) ; 0 exception JavaScript, 0 erreur console.
- Vérifications à 1440 × 900 et 390 × 844.

### 6.1 Contrôle de la base avant les captures

- La ligne `A_CONFIRMER` (id 5, réception 2) était déjà confirmée dans un essai précédent : la capture d'ouverture échouait au « Confirmer ».
- Base recréée depuis `scripts/b4-seed.mjs` puis complétée par `scripts/b4-5-seed-extra.mjs`. Ligne id 5 de nouveau à `A_CONFIRMER`, sans confirmation.
- Après les captures, la ligne id 5 reste `A_CONFIRMER` et une confirmation existe sur la réception 4 (`RECEPTION-2026-000004`, fille de la réception 2), ce qui montre le résultat attendu de la confirmation.

### 6.2 État de la base de démonstration après les captures

- `.data/b4-recette.db` : recréée le 9/12/2026 14:53, puis complétée par `b4-5-seed-extra.mjs`.
- `.data/demo-recette.db` : copie utilisée par le serveur de démonstration sur `http://127.0.0.1:3210`.
- `.data/inventaire.db` : non modifiée (mtime 2026-12-08 08:57, taille 139264 octets).
- Aucun `/api/reset` sur la base réelle.

## 7. Ce qui reste bloqué

- Règles métier B3.5 encore ouvertes : multi-constat, clôture exceptionnelle d'affectation, réforme multi-étapes.
- Paramètres métier non inventés : réservation, seuils d'alerte, réapprovisionnement, affectation consommable.
- Pas d'alertes temps réel, pas de verrou optimiste, sélecteurs plafonnés à 200 éléments.

## 8. Demande de validation

B4.5 est terminé dans son périmètre autorisé. **Aucun travail B5 n'a été commencé.** Validation humaine demandée avant toute suite.
