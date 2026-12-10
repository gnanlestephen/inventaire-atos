# Matrice des rôles — validation B2

## 1. Rôles consolidés
ADMINISTRATEUR, GESTIONNAIRE, MAGASINIER, TECHNICIEN, LECTEUR.

## 2. Référence
La matrice détaillée par module (21 modules) et par action sensible est dans `docs/architecture/MATRICE_ROLES_CIBLE.md` (§3 et §4), validée pour la cohérence des contrôles serveur.

## 3. Consolidations B2
- Anciens comptes `operateur` → **LECTEUR par défaut**, réattribution manuelle par l’administrateur (aucune conversion automatique en gestionnaire).
- Protection du dernier administrateur : service **et** trigger T-11 (contrôle serveur + contrainte de données).
- Les permissions ne sont jamais appliquées uniquement dans le frontend ; le rôle vient de la session serveur.
- Séparations de responsabilités proposées (§5 de la matrice) identifiées comme nécessitant confirmation : scellement/départ, réception/déclarant, clôture litige/ouvreur, auto-changement de rôle.

## 4. Couverture
- Consultation, création, modification, validation, clôture, export, administration couverts par les colonnes `can_read`/`can_write` de `role_permissions` et les permissions d’actions sensibles.
- 21 modules couverts.

## 5. Points nécessitant confirmation humaine
- Choix du MAGASINIER pour la préparation des manifestes (écriture).
- Accès du LECTEUR aux exports de masse.
- Validation des 4 règles de séparation des tâches.
- Rôles autorisés à décider des réformes et à créer des ordres de maintenance.