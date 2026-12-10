# Rapport de tests du schéma cible sur SQLite

## 1. Contraintes (step D)
- Suite `scripts/_schema_tests.mjs` sur base neuve.
- **20/20 tests concluants.**
- Couvre : CHECK des axes, XOR affectation, unicités, FK, CHECK statuts, kit_model unique, serial partiel, role_permissions, username, returns/inventories clôture.

## 2. Vues (step E)
- Suite `scripts/_views_scenarios.mjs`.
- **16/16 vues exécutées avec succès** sur jeu de données fictif non vide.

## 3. Scénarios métier/triggers (step F)
- **14 scénarios de refus + 1 scellement valide exécutés**, tous conformes (refus attendus obtenus).
- Triggers complémentaires T-03 (sync kit) et T-21 (effet de réforme) vérifiés avec succès.

## 4. Mécanismes non couverts
- Tests de concurrence multi-connexions non réalisés (une seule connexion) — documenté comme limite.
- Procédure exceptionnelle de clôture d'affectation sans retour physique non définie (arbitrage ouvert).