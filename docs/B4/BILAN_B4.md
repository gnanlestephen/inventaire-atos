# BILAN B4 — Intégration du frontend réel

Date : 9 décembre 2026 · Statut : **livré, en attente de validation humaine**. B5 non démarré.

## 1. Objectif

Relier une interface réelle au backend B3 (`/api/v1`) : authentification, cinq rôles, tous les modules métier, rapports et exports, avec preuves navigateur. Sans créer d'application parallèle et sans modifier la base réelle.

## 2. Ce qui est livré

### Application

- Interface unique, JavaScript natif, sans dépendance ni build, servie par le serveur B3 sur le même port (3210).
- 22 écrans : connexion, tableau de bord, parc, kits, équipes, affectations, manifestes, réceptions, retours, résolutions, maintenance, inventaires, litiges, consommables, rapports, utilisateurs, audit.
- Design aligné sur la maquette fournie : barre latérale blanche, accent bleu, tuiles d'indicateurs, cartes de filtres, badges, tableaux paginés.
- Responsive : menu hors écran sous 980 px, indicateurs empilés sous 720 px.
- Aucune donnée fictive dans l'application. Le jeu de recette est créé par script dans `.data/b4-recette.db`.

### Fonctions vérifiées

- Connexion, création du premier compte, déconnexion, session expirée, CSRF.
- Parc : création, fiche à trois axes, historique, retrait motivé.
- Kits : modèles versionnés, composition, comparaison attendu/réel.
- Équipes, membres, affectations et clôture contrôlée.
- Manifestes : brouillon, scellement, départ, réception avec constats.
- Retours, résolutions, litiges.
- Maintenance avec vérification obligatoire avant clôture.
- Inventaires avec anomalies et gel après clôture.
- Consommables : entrées, sorties, ajustement réservé.
- 17 rapports, filtres réels, export CSV plafonné à 5 000 lignes.
- Utilisateurs et audit.

### Livrables

| Fichier | Contenu |
|---|---|
| `docs/B4/RAPPORT_AUDIT_FRONTEND_B4.md` | audit de l'existant et décisions |
| `docs/B4/MATRICE_ECRANS_API_B4.md` | correspondance écran ↔ API |
| `docs/B4/RAPPORT_INTEGRATION_AUTHENTIFICATION_B4.md` | authentification et structure |
| `docs/B4/RAPPORT_INTEGRATION_MODULES_B4.md` | intégration module par module |
| `docs/B4/RAPPORT_TESTS_NAVIGATEUR_B4.md` | tests HTTP et navigateur |
| `docs/B4/MATRICE_PERMISSIONS_FRONTEND_B4.md` | permissions visibles et contrôlées |
| `docs/B4/RISQUES_ET_LIMITATIONS_B4.md` | blocages et limites |
| `docs/B4/CAPTURES_ECRANS_B4/` | 24 captures PNG + rapport navigateur |
| `docs/B4/RAPPORT_FINAL_PARCOURS_B4.md` | bilan B4.5 des trois parcours |
| `docs/B4/RAPPORT_TESTS_COMPLEMENTAIRES_B4.md` | tests HTTP et navigateur B4.5 |
| `docs/B4/CAPTURES_PARCOURS_MANIFESTES_KITS/` | 7 captures du parcours manifestes de kits |
| `docs/B4/CAPTURES_PARCOURS_LITIGES_RECEPTION/` | 4 captures du parcours litiges de réception |
| `docs/B4/CAPTURES_PARCOURS_CONFIRMATION/` | 4 captures du parcours confirmation A_CONFIRMER |
| `docs/B4/BILAN_B4.md` | ce bilan |

### Code

- Créés : `public/app.js`, `public/js/{api,session,router,ui}.js`, `public/js/views/*.js`, scripts `scripts/{test-b4,b4-seed,b4-capture}.mjs`.
- Réécrits : `public/index.html`, `public/styles.css`, `public/login.html`, `public/login.js`, `public/login.css`.
- Modifiés : `src/backend/server.mjs` (fichiers statiques), `package.json` (`dev` et `start` pointent vers le backend B3 ; `dev:legacy` conserve l'ancien serveur).

## 3. Vérifications

- `npm run test:b4` : **23 contrôles HTTP réussis, 0 échec**, sur une base temporaire isolée.
- Navigateur Chrome headless : **24 captures**, **0 exception JavaScript**, **0 erreur console**.
- Contrôle de rôle : magasinier sans menus Utilisateurs/Audit, sans bouton d'export, écran d'accès refusé sur `#/users`.
- Captures à 1440 × 900 et 390 × 844.
- Aucune écriture dans `.data/inventaire.db` ; aucune migration sur la base réelle.

## 4. Comment lancer

```bash
npm run dev                 # backend B3 + interface sur http://127.0.0.1:3210
```

Première utilisation : `/login` propose la création du compte administrateur.

Pour rejouer la recette complète :

```bash
node scripts/b4-seed.mjs
INVENTORY_B3_DB=.data/b4-recette.db npm run dev
node scripts/b4-capture.mjs
npm run test:b4
```

Comptes de recette (base `.data/b4-recette.db` uniquement) : `recette.admin`, `recette.gest`, `recette.mag`, `recette.tech`, `recette.lect` — mot de passe `Recette-B4!2026`.

## 5. B4.5 — Parcours réels des trois blocages

Statut : **livré, en attente de validation humaine**. B5 non démarré.

### Ce qui est livré

- Manifestes de kits : copie de la composition réelle à la création, composition et exclusions affichées, scellement bloqué avec raisons listées, lecture seule après scellement, départ sans casser `DANS_KIT`, réception kit-aware, kit disponible si tous les constats sont `RECU`.
- Litiges depuis constats de réception : exposition des lignes `PRESENT/ABSENT/REFUSE/A_CONFIRMER` avec équipement, manifeste, réception et observations ; ouverture manuelle uniquement ; un seul litige ouvert par équipement ; origine liée équipement+constat ; clôture documentée ; aucun changement automatique de présence/statut.
- Confirmation `A_CONFIRMER` : retrouvée par constat, équipement et mouvement d'origine affichés, confirmation par un nouvel événement avec auteur/date, événement initial conservé, historique ; jamais d'écrasement ni de conversion en `PERDU`.
- Routes ajoutées : `GET /receptions/:id`, `GET /reception-lines`, `POST /reception-lines/:id/confirm` ; vue `#/receptions/:id`.
- Helpers frontend partagés : `openDisputeForOrigin`, `openConfirmationForLine` dans `shared.js`.

### Vérifications

- `npm run test:b4-5` : **19 contrôles HTTP réussis, 0 échec**.
- Régressions : `npm test` 30/30, `test:b4` 23/23, `test:b3-4` 27/27, `test:b3-5` 12/12, `test:b3-5-1` 23/23, `test:b3-5-mp` OK, `test:b3-6` 41/41.
- Navigateur Chrome headless : captures dans `CAPTURES_PARCOURS_MANIFESTES_KITS/` (7), `CAPTURES_PARCOURS_LITIGES_RECEPTION/` (4), `CAPTURES_PARCOURS_CONFIRMATION/` (4) ; **0 exception JavaScript**, **0 erreur console** ; desktop 1440 × 900 et mobile 390 × 844.

### Points en attente d'arbitrage (mis à jour)

1. ~~Manifeste de kit non scellable~~ — résolu en B4.5.
2. ~~Lignes de réception non exposées~~ — résolu en B4.5.
3. ~~Confirmation `A_CONFIRMER` non exposée~~ — résolu en B4.5.
4. Règles métier B3.5 encore ouvertes (multi-constat, clôture exceptionnelle, réforme multi-étapes).

Détail dans `RISQUES_ET_LIMITATIONS_B4.md` et dans `RAPPORT_FINAL_PARCOURS_B4.md`.

## 6. Conclusion

B4 est terminé dans son périmètre autorisé. B4.5 rend réellement utilisables les trois parcours précédemment bloqués. Aucune fonction bloquée n'est présentée comme opérationnelle. **Aucun travail B5 n'a été commencé.** Validation humaine demandée avant toute suite.

## 6. Conclusion

B4 est terminé dans son périmètre autorisé. Aucune fonction bloquée n'est présentée comme opérationnelle. **Aucun travail B5 n'a été commencé.** Validation humaine demandée avant toute suite.
