# Rapport de compilation du schéma cible sur SQLite

## 1. Environnement
- SQLite : version 3.50.4 (Node.js `node:sqlite`, Node v24.12.0).
- Fichier source : `docs/architecture/schema.cible.proposition.sql`.
- Base de recette : répertoire isolé `%TEMP%/recipe/recipe.db` (base neuve).

## 2. Résultats
- Compilation : **réussie**, sans erreur.
- Tables : **38**.
- Vues : **16**.
- Triggers (objets SQL) : **40** (couvrant les 22 triggers logiques du catalogue).
- Index (hors sqlite_*) : **51**.
- `PRAGMA integrity_check` : **ok**.
- `PRAGMA foreign_key_check` : **vide** (aucune violation).

## 3. Conclusion
Le DDL complet (tables, index, vues, triggers) compile intégralement sur la version SQLite réellement utilisée. Aucune erreur de syntaxe.