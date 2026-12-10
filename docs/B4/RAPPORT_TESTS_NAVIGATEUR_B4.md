# B4 — Rapport des tests et des preuves navigateur

## 1. Recette HTTP automatisée

Commande : `npm run test:b4` (`scripts/test-b4.mjs`).

- Base SQLite temporaire dans `os.tmpdir()`, supprimée à la fin. `.data/inventaire.db` n'est jamais ouverte.
- Serveur démarré sur un port libre, cookie jar par rôle, en-tête `Origin` sur les écritures.
- Résultat de la dernière exécution : **23 contrôles réussis, 0 échec.**

Contrôles couverts :

1. Service du frontend, types MIME, page inconnue, `/login`, traversée de répertoire refusée.
2. `/auth/me` : rôle et permissions.
3. 401 sans session.
4. Déconnexion puis session invalide.
5. CSRF : POST sans origine refusé.
6. Formulaire invalide : 400.
7. Création et consultation d'équipement, historique.
8. `statut_gestion` non modifiable par PATCH (400).
9. Écriture refusée au LECTEUR (403).
10. Modèle de kit, ligne, activation, kit réel, attachement, complétude.
11. Équipe, membre, responsable, affectation.
12. Manifeste : brouillon → scellé (immuable) → en transit.
13. Réception complète, remise en stock à la destination, liste des réceptions.
14. Retour présent, clôture du retour, clôture de l'affectation.
15. Litige sur constat ABSENT : ouverture, événement, clôture ; 403 technicien sur événement.
16. Maintenance : clôture refusée sans vérification, vérification enregistrée (auteur/date/état), clôture.
17. Vérification de maintenance refusée au technicien (403).
18. Inventaire : relevé trouvé + non trouvé, anomalie, présence NON_LOCALISÉ (jamais PERDU), gel après clôture.
19. Consommable : stock initial 0, entrée, sortie, refus de sortie supérieure au stock, ajustement refusé au magasinier, ajusté par le gestionnaire, historique avec auteur.
20. 17 rapports, filtres réels, cohérence des résultats.
21. Export CSV : 403 sans permission, nom `atos-<clé>-<horodatage>.csv`, BOM UTF-8, données réelles, trace d'audit.
22. Plafond de 5 000 lignes.
23. Audit en lecture seule (POST → 405).

## 2. Preuves navigateur

Commande : `node scripts/b4-capture.mjs` (Chrome headless, CDP, sans dépendance npm).

- Base de recette : `.data/b4-recette.db`, créée par `scripts/b4-seed.mjs` avec des données fictives.
- Connexion réelle par le formulaire, puis navigation réelle dans l'application.
- Fenêtre : 1440 × 900, plus une capture mobile 390 × 844.
- **24 captures PNG** dans `docs/B4/CAPTURES_ECRANS_B4/`, plus `browser-report.json`.
- **0 exception JavaScript, 0 erreur console** sur l'ensemble du parcours administrateur et magasinier.

Captures :

| Fichier | Contenu |
|---|---|
| 01-connexion | page de connexion |
| 02-tableau-de-bord | indicateurs, répartitions, mouvements, consommables |
| 03-equipements-liste | filtres, tuiles, tableau paginé |
| 04-equipement-fiche | trois axes, mouvements, audit |
| 05-kits-liste / 06-kit-fiche | liste et composition avec complétude |
| 07-affectations | liste, clôture contrôlée |
| 08-manifeste-reception | manifeste réceptionné, immuabilité |
| 09-manifeste-brouillon | brouillon éditable |
| 10-retour-ouvert | constats et progression |
| 11-maintenance-verifiee | vérification (auteur, date, état) |
| 12-inventaire | relevés, anomalies |
| 13-consommables / 14-consommable-fiche | stocks et historique |
| 15-rapports / 16-rapport-parc | catalogue et rapport réel |
| 17-equipes / 18-categories | référentiels |
| 19-utilisateurs / 20-audit | administration |
| 21-formulaire-creation-equipement | modale réelle |
| 22-responsive-dashboard | 390 × 844 |
| 23-rapport-magasinier | magasinier : pas de bouton d'export |
| 24-acces-refuse-utilisateurs | écran d'accès refusé |

## 3. Vérifications de permissions dans le navigateur

- Magasinier connecté : menu sans Utilisateurs ni Audit, Consommables présent, titres corrects.
- Magasinier sur `#/reports/parc` : aucun bouton d'export.
- Magasinier sur `#/users` : écran « Accès refusé », aucun appel API.
- Aucune requête vers les modules non lisibles depuis le tableau de bord (contrôle des erreurs console).

## 4. Ce qui n'a pas été testé

- Navigation clavier exhaustive et lecteurs d'écran (seuls les styles de focus et les libellés ont été vérifiés à la lecture).
- Firefox, Safari, Edge et anciennes versions de Chrome.
- Montée en charge et latence réseau réelle.
- Paiement, impression, notifications : hors périmètre.
- Les parcours `A_CONFIRMER` et manifeste de kit sont bloqués par l'API (voir `RISQUES_ET_LIMITATIONS_B4.md`).

## 5. Reproductibilité

```bash
node scripts/b4-seed.mjs
INVENTORY_B3_DB=.data/b4-recette.db npm run dev
node scripts/b4-capture.mjs
npm run test:b4
```

Les scripts refusent d'utiliser une autre base que celle indiquée par `INVENTORY_B3_DB` ou le fichier de recette créé pour l'occasion.
