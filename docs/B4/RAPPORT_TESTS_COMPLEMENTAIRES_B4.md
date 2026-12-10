# RAPPORT TESTS COMPLÉMENTAIRES — B4.5

Date : 9 décembre 2026.

## 1. Tests HTTP B4.5 (`npm run test:b4-5`)

19 contrôles réussis sur une base temporaire isolée (`.data` temporaire, jamais `.data/inventaire.db`).

- Manifeste de kit : création avec copie de la composition réelle.
- Consultation de la composition et des exclusions.
- Refus d'une ligne hors composition (`NOT_KIT_COMPONENT`).
- Scellement refusé si la composition réelle change (`KIT_MANIFEST_NOT_SEALABLE`).
- Scellement autorisé puis lecture seule.
- Départ sans casser le statut `DANS_KIT` des composants.
- Réception complète : kit disponible, composants toujours dans le kit.
- Réception : constat `ABSENT` exposé avec équipement et origine.
- Litige : ouverture manuelle depuis le constat de réception.
- Litige : origine incohérente refusée.
- Litige : second litige ouvert refusé pour le même équipement.
- Litige : clôture documentée sans changement automatique de présence.
- `A_CONFIRMER` : réception en transit, présence inchangée.
- `A_CONFIRMER` : opération refusée sans permission.
- `A_CONFIRMER` : confirmation = nouvel événement, auteur et date conservés.
- `A_CONFIRMER` : double confirmation refusée et constat initial conservé.
- `A_CONFIRMER` : confirmation sur un constat qui n'est pas `A_CONFIRMER` refusée.
- `A_CONFIRMER` : constat d'un autre manifeste non exposé par erreur.
- Non-régression : manifeste équipement simple toujours scellable et réceptionnable.

## 2. Régressions rejouées

- `npm test` : 30/30.
- `npm run test:b4` : 23/23.
- `npm run test:b3-4` : 27/27.
- `npm run test:b3-5` : 12/12.
- `npm run test:b3-5-1` : 23/23.
- `npm run test:b3-5-mp` : OK.
- `npm run test:b3-6` : 41/41.

## 3. Navigateur (Chrome headless)

- Captures : `CAPTURES_PARCOURS_MANIFESTES_KITS/` (7), `CAPTURES_PARCOURS_LITIGES_RECEPTION/` (4), `CAPTURES_PARCOURS_CONFIRMATION/` (4).
- Résolutions : 1440 × 900 et 390 × 844.
- Exceptions JavaScript : 0.
- Erreurs console : 0.
- États de chargement vérifiés (attente de `#view[data-route]` et disparition de `.loading-block`).

## 4. Ce qui n'a pas été testé automatiquement

- Clôture d'un litige avec décision longue et contrôle d'autorisation par rôle (couvert en partie par `test:b4`).
- Confirmation avec emplacement différent de l'origine (chemin couvert par l'API, non capturé).
- Concurrence de deux utilisateurs sur le même constat (pas de verrou optimiste).

## 5. Base de recette

- Base isolée `.data/b4-recette.db` uniquement. Aucune écriture dans `.data/inventaire.db`. Aucun `/api/reset` sur la base réelle.
- Données fictives uniquement (aucune donnée Atos/ANID).
