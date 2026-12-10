# B4 — Intégration des modules métier

Toutes les données affichées viennent des API `/api/v1`. Aucune donnée de démonstration n'est injectée dans l'interface.

## 5.1 Tableau de bord

- Indicateurs : total équipements, disponibles, affectés, en maintenance, non localisés, kits, affectations actives, maintenances en cours, litiges ouverts, retours ouverts, anomalies d'inventaire, situation des consommables.
- Sources : rapports `parc`, `equipements-etat`, `equipements-presence`, `kits`, `affectations`, `maintenances`, `litiges`, `inventaires`, `retours`, `mouvements` et `GET /consumables/summary`.
- Les anomalies d'inventaire sont la somme des anomalies des campagnes ouvertes (10 premières), calculée à l'affichage.
- Un module non lisible par le rôle n'est pas appelé : la tuile affiche « — ».
- Aucune valeur codée en dur ; base vide → message explicite.

## 5.2 Parc

- Catégories et emplacements : création et modification réelles.
- Liste : recherche, filtres catégorie/emplacement/statut/état/présence, pagination 25.
- Fiche : trois dimensions séparées (état physique, présence, statut de gestion), historique des mouvements et audit.
- Création : la fiche démarre DISPONIBLE/PRESENT ; le statut de gestion n'est jamais proposé à la modification.
- Retrait : motif obligatoire, action `POST /equipments/:id/retire`.

## 5.3 Kits, équipes, affectations

- Modèle : code, nom, version, statut ; lignes de composition ; activation ; nouvelle version ; archivage.
- Kit réel : création depuis un modèle ACTIF ; comparaison attendu/réel ; attachement et détachement de composants uniquement si le kit est DISPONIBLE.
- Équipes et membres : création, rattachement, désignation du responsable.
- Affectations : équipement XOR kit, personne XOR équipe, clôture contrôlée par le serveur.
- La clôture exceptionnelle d'affectation n'est pas proposée.

## 5.4 Manifestes et mouvements

- Création d'un brouillon, ajout/retrait de lignes, exclusions avec décision, scellement avec numéro unique.
- Après scellement : bandeau d'immuabilité, aucune action de modification.
- Départ physique avec confirmation du numéro de scellé.
- Réception : type, emplacement, constat par ligne (`RECU`, `ABSENT`, `REFUSE`, `A_CONFIRMER`).
- Les réceptions enregistrées sont listées sur la fiche du manifeste.

## 5.5 Retours et opérations

- Retour : ouverture depuis une affectation non clôturée, constat par composant, progression (présents, non présents, résolus), clôture.
- Résolutions : régularisation, réforme (rôles autorisés), justification ≥ 10 caractères, réforme après détachement du kit.
- Litiges : ouverture depuis un constat de retour non présent, événements, clôture avec décision écrite.
- Maintenance : ouverture, démarrage, retour, vérification, clôture. La fiche affiche l'auteur, la date et l'état physique de la vérification. La clôture est refusée sans vérification.
- Inventaires : campagne par emplacement, relevés TROUVE/NON_TROUVE/ECART_LOCALISATION, anomalies, clôture et gel des relevés.
- Non exposés volontairement : clôture exceptionnelle, circuit multi-étapes de réforme, ouverture automatique de litige, confirmation d'un constat `A_CONFIRMER`.

## 5.6 Consommables

- Liste, filtres (recherche, catégorie textuelle, emplacement, stock bas), pagination, indicateurs.
- Création à quantité 0 : tout stock vient d'un mouvement.
- Entrée et sortie avec quantité positive ; ajustement signé avec motif obligatoire.
- L'ajustement n'est proposé qu'aux rôles habilités (`consumables:adjust`).
- Fiche : quantité disponible mise en avant, historique filtrable par période et type, auteur affiché.

## 5.7 Rapports et exports

- Les 17 rapports du registre serveur sont listés et filtrables selon leurs colonnes et filtres déclarés.
- Tableaux paginés (50 par page), indicateurs de synthèse du serveur.
- Export CSV uniquement, réservé à `reports:export` et au module du rapport.
- Mention explicite du plafond de 5 000 lignes ; export tronqué signalé après téléchargement.
- Aucun export PDF ou XLSX.

## Fichiers créés ou modifiés

- Créés : `public/app.js`, `public/js/api.js`, `session.js`, `router.js`, `ui.js`, `public/js/views/{dashboard,parc,kits,manifests,ops,consumables,reports,admin,shared}.js`, `public/login.css` (réécrit), `public/styles.css` (réécrit), `public/index.html` (réécrit), `public/login.html` et `login.js` (réécrits).
- Modifiés : `src/backend/server.mjs` (service statique), `package.json` (`dev`, `start`, `dev:legacy`, `test:b4`).
- Ajoutés hors application : `scripts/test-b4.mjs`, `scripts/b4-seed.mjs`, `scripts/b4-capture.mjs`.
