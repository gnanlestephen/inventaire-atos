# Bilan de la phase B2.1

## État
- Compilé : oui (38 tables, 16 vues, 40 triggers, 51 index).
- Exécuté : oui (DDL complet sur base de recette).
- Testé : oui (20 contraintes, 16 vues, 14 scénarios de refus + 2 succès triggers).
- Réussi : oui (20/20, 16/16, tous scénarios conformes).
- Échoué : non.
- Non vérifié : tests de concurrence multi-connexions.
- En attente d'arbitrage : procédure exceptionnelle de clôture d'affectation sans retour physique ; seuil/validateur pour régularisations.

## Limites
- Une seule connexion SQLite utilisée ; pas de test de concurrence réel.
- Base réelle `.data/inventaire.db` non touchée.
- Aucune migration ni intégration frontend/backend.