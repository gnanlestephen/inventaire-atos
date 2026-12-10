# Checklist pré-intégration (B2)

## A. Base de données
- [x] Base de recette isolée créée (jamais copie de `.data/inventaire.db`).
- [x] Schéma cible compilé sur SQLite 3.50.4 (38 tables, 16 vues).
- [x] Contraintes déclaratives testées (CHECK, FK, uniques).
- [ ] Triggers T-01…T-22 implémentés et testés.
- [ ] Migration réversible documentée et testée sur base fictive.
- [ ] Données fictives de recette disponibles.

## B. Sécurité backend (B1)
- [x] Reset désactivé par défaut.
- [x] Politique provisoire admin=écriture, operateur=lecture.
- [x] CSRF durci, cookie Secure conditionnel.
- [x] Tests API (30) et sécurité (21) verts.

## C. Décisions métier
- [x] Manifeste immuable (annulation + nouveau).
- [x] A_CONFIRMER comme constat.
- [x] Retours partiels non terminaux.
- [x] Résolutions uniques.
- [x] Maintenance liée à un ordre.
- [x] Litige sans effet auto.
- [x] Affectation non clôturable sans retour (sauf procédure exceptionnelle).
- [x] Anciens operateur → LECTEUR par défaut.

## D. Rôles
- [x] Matrice des 5 rôles consolidée.
- [x] Protection du dernier administrateur prévue.
- [ ] Validation humaine des séparations de tâches.
- [ ] Table de correspondance des utilisateurs remplie.

## E. Prototype
- [x] Aucune modification du prototype pendant B2.
- [x] Preview indépendante de SQLite.

## F. Blocages ouverts
- Triggers non implémentés dans le SQL cible.
- Procédure exceptionnelle de clôture d’affectation à valider.
- Seuil/validateur pour régularisations/réformes à valider.