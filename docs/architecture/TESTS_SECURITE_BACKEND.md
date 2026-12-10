# Tests de sécurité backend — ATOS INVENTORY

## 1. Environnement

- Base SQLite temporaire (`os.tmpdir()`), jamais `.data/inventaire.db`.
- Serveur démarré sur un port éphémère (`start(0)`).
- Deux comptes : `sec.admin` (admin) et `sec.oper` (operateur), créés pendant le test.
- Commande : `npm run test:security`.

## 2. Couverture

1. Requête sans authentification → 401.
2. Opérateur en lecture → 200.
3. Opérateur tentative d'écriture → 403.
4. Administrateur opération autorisée → 201.
5. Reset désactivé → 403 + aucune modification.
6. Reset par opérateur → 403.
7. Reset sans session → 401.
8. Module PUT par opérateur → 403.
9. Module PUT par admin avec données invalides → 400.
10. Liste des utilisateurs par opérateur → 403.
11. Liste des utilisateurs par admin → 200.
12. Suppression par opérateur → 403 + objet conservé.
13. Action de mutation via le bot par opérateur → 403.
14. POST bot par opérateur → 403.
15. Origine non autorisée → 403.
16. Origine absente → 403.
17. Session expirée → 401.
18. Catégorie POST par opérateur → 403.

## 3. Résultats réels

Exécution du 08/12/2026 :

```
npm run test:security
[demo] base vide : 9 objets de démonstration chargés.
  ok — setup admin
  ok — admin crée un opérateur
  ok — login opérateur
  ok — sans session → 401
  ok — opérateur lecture → 200
  ok — opérateur écriture → 403
  ok — admin création → 201
  ok — reset désactivé → 403 et aucune modification
  ok — reset par opérateur → 403
  ok — reset sans session → 401
  ok — module PUT par opérateur → 403
  ok — module PUT par admin avec données invalides → 400
  ok — users GET par opérateur → 403
  ok — users GET par admin → 200
  ok — delete par opérateur → 403
  ok — bot actions par opérateur → 403
  ok — bot POST par opérateur → 403
  ok — origine non autorisée → 403
  ok — origine absente → 403
  ok — session expirée → 401
  ok — catégorie POST par opérateur → 403

21 vérifications de sécurité réussies.
```

Tests API existants :

```
npm run test:api
30 vérifications HTTP réussies.
```

## 4. Vérifications de non-modification des données

- Chaque tentative refusée a été suivie d'une vérification de l'état de la base (compteurs, existence de l'objet) : aucune modification observée.
- La base réelle `.data/inventaire.db` n'a pas été ouverte en écriture pendant les tests.

## 5. Limites

- Tests exécutés sur SQLite (backend par défaut). Le pont PostgreSQL n'a pas été exercé.
- La matrice des 5 rôles n'est pas encore testée (politique provisoire 2 rôles).
- Pas de test de charge ni de concurrence.
- Pas de test du chemin de traversée de répertoire (couvert par revue de code).
