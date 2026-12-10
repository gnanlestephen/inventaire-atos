# Rapport — Corrélation résolution / constat / affectation

Date : 2026-12-08
Phase : B3.5.1

## Correction appliquée

Fichier : `src/backend/assignments.mjs`

La clôture normale d'une affectation ne cherche plus une résolution `RESOLU` sur le seul équipement.

Pour chaque composant non retourné physiquement :

1. Le serveur refuse la clôture si un retour de l'affectation est encore ouvert.
2. Il prend le **dernier constat non `PRESENT`** de ce composant dans les retours clos de cette affectation.
3. Il exige une résolution `RESOLU` dont `retour_composant_origine_id` pointe exactement sur ce constat.
4. Il vérifie aussi que l'équipement de la résolution correspond au composant.

Une résolution liée à un autre constat, à un autre équipement ou restée `EN_COURS` ne suffit pas.

## Tests exécutés

Fichier : `scripts/test-b3-5-1.mjs`

- Résolution du constat exact : clôture autorisée.
- Résolution d'un autre constat du même équipement : clôture refusée.
- Résolution d'un autre équipement : clôture refusée.
- Résolution non terminale : clôture refusée.
- Composant non retourné sans résolution : clôture refusée.
- Plusieurs composants : chaque composant doit satisfaire la règle.

Résultat : 6 vérifications de corrélation réussies.

## Limite restante

Le contrôle porte sur le dernier constat non `PRESENT`. Si plusieurs constats non résolus existent pour un même composant, seul le plus récent est exigé. Ce choix évite d'accepter une résolution ancienne, mais ne ferme pas les constats antérieurs. Une règle multi-constats explicite reste à valider si nécessaire.
