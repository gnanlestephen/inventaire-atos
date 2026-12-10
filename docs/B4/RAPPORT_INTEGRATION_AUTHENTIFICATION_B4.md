# B4 — Intégration de l'authentification et de la structure

## 1. Parcours livrés

| Parcours | Mise en œuvre | Vérification |
|---|---|---|
| Connexion | `/login` → `POST /api/v1/auth/login`, cookie `inv_session` HttpOnly, SameSite=Strict | test HTTP + capture 01 |
| Premier compte | `GET /auth/state` → mode création → `POST /auth/setup` | test HTTP (201) |
| Session courante | `GET /auth/me` → utilisateur, rôle, permissions | test HTTP + interface |
| Déconnexion | bouton utilisateur → `POST /auth/logout` → `/login` | test HTTP + session invalidée |
| Session expirée | toute réponse 401 hors `/auth/*` déclenche le retour à `/login` | client API, test 401 |
| Accès refusé (403) | message explicite, aucune donnée affichée | test HTTP + navigation `#/users` en magasinier |
| CSRF | le serveur exige `Origin`/`Referer` sur toute écriture ; le navigateur les envoie automatiquement | test POST sans origine = 403 |
| Cookie | jamais lu par JavaScript, `credentials: same-origin` | revue de code |

Aucun jeton n'est stocké dans `localStorage` ou `sessionStorage`.

## 2. Structure de l'interface

- Barre latérale blanche avec groupes : Pilotage, Parc, Opérations, Référentiels, Analyse.
- En-tête : titre, sous-titre, actions de la page.
- Zone de travail : cartes, filtres, tableaux paginés.
- Bloc utilisateur : nom, rôle, déconnexion.
- Notifications (toasts), modales de formulaire, tiroir disponible.
- Menu hors écran sous 980 px, avec voile et fermeture au clic.
- Cibles tactiles et champs de 38–40 px ; focus visible au clavier.

## 3. Navigation selon les permissions

La navigation est construite à partir de `permissions` renvoyées par `/auth/me`. Un module sans lecture est masqué. Une route directe (`#/users`) affiche un écran « Accès refusé » avant tout appel API (capture 24).

Cette visibilité est un confort. Elle ne remplace jamais le contrôle serveur : chaque route API revérifie la permission et les tests HTTP prouvent les refus 403.

## 4. Gestion des erreurs

- `ApiError` normalise : statut, code, message, détails.
- Erreur réseau : message clair, un seul nouvel essai sur les lectures, jamais sur les écritures.
- Erreur de formulaire : message serveur affiché dans la modale, saisie conservée, bouton réactivé.
- Erreur de chargement de page : panneau avec bouton « Réessayer ».
- Boutons désactivés et spinner pendant les opérations ; pas de double soumission.

## 5. Limites

- Pas d'avertissement préalable d'expiration de session (le serveur ne fournit pas l'échéance) ; le retour à `/login` se fait à la première réponse 401.
- Pas de renouvellement silencieux de session.
- Pas de gestion multi-onglets de la déconnexion (les autres onglets échouent à leur prochaine requête).
