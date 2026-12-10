# Checklist avant intégration — ATOS INVENTORY

## 1. Prototype

- [x] Syntaxe HTML/CSS/JS valide (`node --check` → OK)
- [x] 25 écrans fonctionnels + sous-onglets présents
- [x] État vide par défaut (0 équipement, message d'invitation, CTA)
- [x] Mode démonstration isolé et facultatif
- [x] Tableau de bord limité à 4 indicateurs, sans graphique
- [x] Graphiques uniquement dans Rapports
- [x] Menu en 4 groupes repliables, aucune fonctionnalité supprimée
- [x] Formulaires progressifs (essentiel + compléments)
- [x] Tableaux à colonnes essentielles, recherche, filtres repliables
- [x] Fiches avec essentiel d'abord, historiques en sections secondaires
- [x] Trois axes équipement conformes aux valeurs cibles
- [x] Rattachement présenté comme information relationnelle complémentaire
- [x] Menu mobile vérifié (420 px, pas de débordement horizontal)
- [x] Rôles simulés cohérents avec la matrice cible
- [x] Compteurs dérivés des mêmes données
- [x] Aucune valeur préprogrammée si données vides
- [x] Workflows critiques vérifiés (manifeste, réception, retour, résolution, réforme, maintenance, consommables, inventaire, utilisateurs)
- [x] Règles métier conservées (scellement, départ avant réception, résolution terminale, dernier admin protégé, stock non négatif)

## 2. Backend (audit)

- [x] Toutes les routes modifiant les données identifiées
- [x] Tableau route / méthode / auth / autorisation / risque / correction produit
- [x] `/api/reset` audité, jamais appelé
- [x] Faiblesses CSRF, sessions, traversée de chemin, rate-limit, erreurs documentées
- [x] Correctifs proposés sous forme de patch préparatoire (non appliqués)
- [ ] Application des correctifs backend (en attente d'autorisation distincte)

## 3. Architecture cible

- [x] Cohérence vérifiée entre les 8 documents de `docs/architecture/`
- [x] Décisions en attente de validation humaine listées
- [x] Aucune présentation comme architecture v1.1.4 officiellement certifiée
- [ ] Validation humaine de la matrice des rôles
- [ ] Validation humaine du schéma cible
- [ ] Validation humaine de la migration additive

## 4. Protection de la base

- [x] `.data/inventaire.db` non modifié
- [x] `.data/inventaire.db-wal` non modifié
- [x] `.data/inventaire.db-shm` non modifié
- [x] Aucune migration lancée
- [x] Aucun DDL exécuté
- [x] `/api/reset` non appelé
- [x] Schéma de production non modifié
- [x] Preview non connectée à la base SQLite

## 5. Livrables produits

- [x] `docs/architecture/REVUE_FINALE_PROTOTYPE.md`
- [x] `docs/architecture/AUDIT_SECURITE_BACKEND.md`
- [x] `docs/architecture/PLAN_CORRECTIONS_RESTANTES.md`
- [x] `docs/architecture/CHECKLIST_AVANT_INTEGRATION.md`

## 6. Critères de fin

- [x] 25 écrans et sous-vues vérifiés
- [x] Trois axes des équipements conformes
- [x] Menu mobile vérifié
- [x] Incohérences de données documentées
- [x] Parcours métier revus
- [x] Route reset et routes sensibles auditées
- [x] Faiblesses de permissions documentées
- [x] Corrections restantes priorisées
- [x] Décisions humaines en attente listées

**Conclusion :** le prototype et les fondations de sécurité sont documentés et prêts pour la suite. Aucune migration ni intégration frontend/backend n'a été démarrée.
