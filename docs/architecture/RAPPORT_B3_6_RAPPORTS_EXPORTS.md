# Rapport B3.6 — rapports, statistiques et exports

Date : 2026-12-09

## Principe

Un registre unique (`src/backend/reports.mjs`) déclare chaque rapport avec :

- sa clé et son titre ;
- le module de permission qui le protège ;
- ses colonnes exportables ;
- ses filtres ;
- sa requête SQL sur les tables persistées.

Aucune valeur n'est codée en dur : totaux, groupes et listes viennent de la base.
Aucune donnée fictive n'est insérée par les rapports.

## Rapports livrés

| Clé | Contenu | Module |
|---|---|---|
| `parc` | équipements avec catégorie, état, présence, statut, emplacement, kit | equipments |
| `equipements-categorie` | nombre d'équipements par catégorie | equipments |
| `equipements-etat` | répartition par état physique | equipments |
| `equipements-presence` | répartition par présence | equipments |
| `equipements-statut` | répartition par statut de gestion | equipments |
| `emplacements` | emplacements avec compteurs équipements, kits, consommables | locations |
| `kits` | kits, modèle, statut, composants attachés et attendus | kits |
| `equipes` | équipes, site, membres actifs, affectations actives | teams |
| `affectations` | objet, bénéficiaire, statut, dates | assignments |
| `mouvements` | mouvements physiques et manifeste associé | movements |
| `retours` | retours avec lignes présentes, absentes, refusées | returns |
| `resolutions` | résolutions par type et statut | resolutions |
| `litiges` | litiges par priorité et statut | disputes |
| `maintenances` | ordres, retour, vérification, clôture | maintenance |
| `inventaires` | campagnes, relevés, trouvés, écarts | inventories |
| `consommables` | stock, seuil, état, emplacement | consumables |
| `consommables-mouvements` | historique détaillé des mouvements | consumables |

## Indicateurs et détails

Chaque réponse sépare :

- `summary` : indicateurs synthétiques (totaux, compteurs par statut) ;
- `items` : lignes détaillées paginées (`page`, `limit`, `total`).

La pagination est plafonnée à 500 lignes côté JSON. Les rapports agrégés
renvoient une ligne par groupe et sont plafonnés à 500 groupes.

## Exports CSV

- CSV uniquement, sans dépendance nouvelle.
- Permission sensible `reports:export` : ADMINISTRATEUR et GESTIONNAIRE.
- La permission de lecture du module du rapport est aussi vérifiée.
- BOM UTF-8, CRLF, en-têtes explicites, nom de fichier horodaté.
- Échappement des guillemets, virgules et sauts de ligne.
- Neutralisation de l'injection de formule (préfixe `'`).
- Plafond de 5000 lignes ; le total réel est conservé dans l'audit.
- Chaque export est tracé : module `reports`, action `export`, filtres, lignes,
  total, nom de fichier.

## Limites préservées

- La règle multi-constat n'est pas résolue. Les rapports `retours` et
  `resolutions` exposent les données disponibles sans conclure à une
  corrélation automatique.
- Aucune preuve matérielle indépendante n'est présentée comme existante.
- Aucun test HTTP multi-instance sous charge n'a été fait.
- Aucun export PDF ou tableur n'est livré.

## Vérifications

`npm run test:b3-6` : 41 vérifications, dont totaux réels, filtres, pagination,
permissions des cinq rôles, en-tête CSV, échappement, neutralisation de formule
et traçabilité. Toutes réussissent.
