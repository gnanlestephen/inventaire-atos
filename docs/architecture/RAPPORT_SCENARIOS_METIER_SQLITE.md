# Rapport de scénarios métier SQLite (B2.1)

## Résultat
Tous les scénarios de refus exécutés sur base de recette ont produit le refus attendu.

| Scénario | Résultat |
|---|---|
| S-01 sceller manifeste vide | refus (T-05) |
| S-02 sceller avec exclusion en attente | refus (T-05) |
| S-02b sceller après validation exclusion | succès |
| S-03 ajouter ligne après scellement | refus (T-04) |
| S-04 départ sur brouillon | refus (T-07) |
| S-05 réception sans départ | refus (T-09) |
| S-07 modification de réception | refus (T-08) |
| S-08 clôture retour incomplet | refus (T-13) |
| S-11 clôture litige sans décision | refus (T-16) |
| S-12 désactivation dernier admin | refus (T-11) |
| S-16 présence PERDU + statut DISPONIBLE | refus (T-01) |
| S-17 mouvement consommable incohérent | refus (T-17) |
| S-18 modification audit | refus (T-18) |
| T-03 sync composition kit | succès |
| T-21 effet de réforme | succès |