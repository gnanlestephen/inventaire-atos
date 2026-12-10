# Rapport de tests B3.1

**Commande :** `npm run test:b3` (`node --disable-warning=ExperimentalWarning scripts/test-b3-1.mjs`)
**Base :** fichier de recette temporaire `%TEMP%/inventaire-b3-*.db` (schéma cible appliqué à la volée).
**Résultat :** 16/16 contrôles réussis.

## Contrôles exécutés

| # | Contrôle | Résultat |
|---|---|---|
| 1 | `PRAGMA foreign_keys = ON` | ok |
| 2 | `PRAGMA busy_timeout = 5000` | ok |
| 3 | 5 rôles présents | ok |
| 4 | ADMINISTRATEUR peut écrire `users` | ok |
| 5 | LECTEUR ne peut pas écrire `users` | ok |
| 6 | MAGASINIER ne peut pas sceller (action sensible) | ok |
| 7 | GESTIONNAIRE peut sceller | ok |
| 8 | Désactivation du dernier admin refusée (service) | ok |
| 9 | Audit insert ok | ok |
| 10 | Audit update refusé (trigger T-18) | ok |
| 11 | Audit delete refusé (trigger T-18) | ok |
| 12 | Rollback transaction échouée (aucune écriture partielle) | ok |
| 13 | Atomicité T-17 (consommable : quantité inchangée après abort) | ok |
| 14 | Session create / read / revoke | ok |
| 15 | Validation invalide lève `AppError` (VALIDATION_FAILED) | ok |
| 16 | `nextReference` incrémente le compteur | ok |

## Couverture demandée (§6 du cahier B3.1)

- Cinq rôles et leurs permissions : couverts (contrôles 3–7).
- Refus d'accès non autorisés : couverts (5, 6).
- Protection du dernier administrateur : couvert (8) + trigger T-11.
- Intégrité des journaux d'audit : couverts (9–11).
- Rollback d'une transaction échouée : couvert (12).
- Atomicité des opérations : couvert (13).
- Gestion des sessions : couvert (14).
- Validation des entrées invalides : couvert (15).
- Gestion des conflits concurrents : stratégie documentée (BEGIN IMMEDIATE, busy_timeout) ; tests de concurrence approfondis déjà validés en B2.2 (8 exécutions multi-connexions). Non re-testé en B3.1 au-delà de la sérialisation transactionnelle.

## Limitations des tests

- Tests synchrones sur une seule connexion ; la concurrence multi-connexions réelle a été validée en B2.2.
- Pas de tests HTTP (aucune route B3 exposée dans cette phase).
- Pas de tests de charge ni de contention au-delà du `busy_timeout`.
- Les services métier transactionnels (S-1 à S-8) ne sont pas encore implémentés (B3.2).

## Conclusion

Les fondations B3.1 sont opérationnelles et vérifiées sur base de recette. Prêt pour validation humaine avant B3.2.
