# Matrice des rôles cible

**Objet :** stabiliser les 5 rôles, leurs permissions et la transition depuis l'ancien modèle.
**Statut :** proposition cohérente avec l'API cible ; **matrice à valider par le métier**.
**Aucun code modifié.**

---

## 1. Ce que fait réellement le modèle actuel (vérifié dans `src/`)

| Contrôle | Emplacement | Portée réelle |
|---|---|---|
| Session obligatoire | `src/server.mjs:901-904` | toute route `/api/*` non publique → **401** |
| Création d'utilisateur | `src/server.mjs:667` | `role !== 'admin'` → **403** |
| Lecture des utilisateurs | `src/server.mjs:663` | **tout utilisateur authentifié** |
| Réinitialisation | `src/server.mjs:823` | **aucun contrôle de rôle** |
| Toutes les autres routes | — | **aucun contrôle** |

**Conclusion [CONFIRMÉ] :** il n'existe **que deux rôles** (`admin`, `operateur`) et **aucune permission fine**. `operateur` peut tout faire sauf créer un compte — **y compris vider la base via `POST /api/reset`**. Le prototype, avec ses 5 rôles, est donc **en avance** sur le backend : c'est précisément l'écart à combler.

> Conséquence immédiate : la matrice ci-dessous n'est pas une formalisation de l'existant, c'est une **création**. Elle doit être validée avant implémentation.

---

## 2. Les cinq rôles

| Rôle | Mission | Responsabilités principales | Ne fait pas |
|---|---|---|---|
| **ADMINISTRATEUR** | Gouvernance du système | comptes, rôles, paramètres, référencement, toutes les validations, réinitialisation | ne peut pas se retirer le dernier accès admin |
| **GESTIONNAIRE** | Pilotage du parc et des opérations | affectations, manifestes, **scellement**, exclusions, retours, litiges, inventaires, rapports | pas de gestion des comptes ni des paramètres |
| **MAGASINIER** | Exécution logistique | mouvements, préparation de manifeste, **départ physique**, réception, retours, stocks, relevés d'inventaire | ne scelle pas, ne valide pas une exclusion, ne clôture pas un litige |
| **TECHNICIEN** | Intervention technique | maintenance, réceptions techniques, **résolutions de composants** | n'affecte pas, ne scelle pas, ne gère pas les litiges |
| **LECTEUR** | Consultation | lecture de tous les modules, journal d'audit | aucune écriture, aucun export de masse |

---

## 3. Matrice des permissions (lecture `R` / écriture `W` / aucune `-`)

| Module | ADMIN | GESTIONNAIRE | MAGASINIER | TECHNICIEN | LECTEUR |
|---|---|---|---|---|---|
| Équipements | W | W | R | R | R |
| Kits | W | W | R | R | R |
| Modèles de kits | W | W | R | R | R |
| Catégories / Emplacements | W | R | R | R | R |
| Affectations | W | W | R | R | R |
| Mouvements | W | W | W | R | R |
| Manifestes (préparation) | W | W | W | R | R |
| Exclusions | W | W | R | R | R |
| Départs physiques | W | W | W | - | R |
| Réceptions | W | W | W | W | R |
| Retours | W | W | W | R | R |
| Résolutions | W | W | - | W | R |
| Litiges | W | W | - | R | R |
| Maintenances | W | W | - | W | R |
| Consommables | W | W | W | R | R |
| Inventaires | W | W | W | R | R |
| Rapports | W | W | R | R | R |
| Journal d'audit | R | R | - | - | R |
| Utilisateurs | W | - | - | - | - |
| Rôles & permissions | W | - | - | - | - |
| Paramètres | W | - | - | - | - |

## 4. Actions sensibles (permissions distinctes de l'écriture)

| Action | ADMIN | GESTIONNAIRE | MAGASINIER | TECHNICIEN | LECTEUR | Justification |
|---|---|---|---|---|---|---|
| **Sceller un manifeste** | ✔ | ✔ | ✖ | ✖ | ✖ | acte d'engagement : fige le contenu |
| **Valider / rejeter une exclusion** | ✔ | ✔ | ✖ | ✖ | ✖ | décision, pas exécution |
| **Déclarer le départ** | ✔ | ✔ | ✔ | ✖ | ✖ | constat physique sur le quai |
| **Enregistrer une réception** | ✔ | ✔ | ✔ | ✔ | ✖ | constat à l'arrivée |
| **Ouvrir un retour** | ✔ | ✔ | ✔ | ✖ | ✖ | déclenché par le retour du matériel |
| **Clôturer un retour** | ✔ | ✔ | ✖ | ✖ | ✖ | contrôle des résolutions |
| **Résoudre un composant** | ✔ | ✔ | ✖ | ✔ | ✖ | expertise technique |
| **Ouvrir un litige** | ✔ | ✔ | ✔ | ✔ | ✖ | tout constat d'anomalie |
| **Clôturer un litige** | ✔ | ✔ | ✖ | ✖ | ✖ | décision |
| **Clôturer une maintenance** | ✔ | ✔ | ✖ | ✔ | ✖ | retour d'intervention |
| **Clôturer un inventaire** | ✔ | ✔ | ✖ | ✖ | ✖ | validation de campagne |
| **Exporter en masse** | ✔ | ✔ | ✖ | ✖ | ✖ | maîtrise de la diffusion |
| **Réinitialiser la base** | ✔ | ✖ | ✖ | ✖ | ✖ | opération destructrice |
| **Réattribuer un rôle** | ✔ | ✖ | ✖ | ✖ | ✖ | gouvernance |

**Cohérence vérifiée** : chaque action de ce tableau correspond à un service transactionnel de `API_CIBLE_PROPOSITION.md` §3 (S-1 à S-8) ; aucune action sensible n'est laissée à un `PATCH` générique.

---

## 5. Séparation des tâches (PROPOSÉ)

| Règle | Portée | Motif |
|---|---|---|
| Le scellement et le départ ne sont pas faits par la même personne sur le même manifeste | GESTIONNAIRE / MAGASINIER | éviter qu'un seul agent fige et expédie |
| La réception n'est pas faite par le déclarant du départ | tous | contrôle contradictoire |
| La clôture d'un litige n'est pas faite par son ouvreur | tous, sauf ADMINISTRATEUR | éviter l'auto-absolution |
| Un utilisateur ne modifie pas son propre rôle | tous | évite l'auto-élévation |

**Ces quatre règles ne sont pas dans les documents officiels** : elles sont proposées en cohérence avec la séparation affectation/mouvement et la traçabilité exigée. Elles sont **à valider** — et, si elles sont retenues, elles nécessitent chacune une colonne d'acteur (déjà présente) et un contrôle serveur, pas un trigger.

---

## 6. Écarts avec la matrice du prototype

| Point | Prototype | Cible | Raison |
|---|---|---|---|
| Scellement | MAGASINIER inclu (écriture manifeste) | **réservé** ADMIN/GESTIONNAIRE | acte d'engagement |
| Exclusions | MAGASINIER inclu | **validation réservée** ADMIN/GESTIONNAIRE | décision |
| Modèles / catégories / emplacements | non listés dans `PERMS` → écriture refusée à tous sauf admin, par défaut implicite | explicitement **W** pour GESTIONNAIRE | cohérence : un gestionnaire gère le référentiel |
| Exports | simulés, accessibles à tous | **réservés** ADMIN/GESTIONNAIRE | diffusion de données |
| Audit | LECTEUR inclu | identique | transparence |
| Rôle effectif | sélecteur simulé côté navigateur | **session serveur** | sécurité |

---

## 7. Transition depuis l'ancien rôle `operateur`

### 7.1. Principe
- **Aucune conversion automatique.** Le mapping est une **décision humaine, utilisateur par utilisateur**.
- Par défaut : `LECTEUR` (moindre privilège), droits d'écriture **inactifs** jusqu'à confirmation.
- L'ADMINISTRATEUR réattribue les rôles depuis l'écran Utilisateurs ; chaque attribution est auditée.

### 7.2. Table de correspondance (à remplir)
| Utilisateur | Rôle actuel | Rôle cible | Décidé par | Date | Actif |
|---|---|---|---|---|---|
| `admin` | `admin` | `ADMINISTRATEUR` | *(existant)* | — | oui |
| *(à compléter)* | `operateur` | `LECTEUR` par défaut | | | non |

### 7.3. Procédure proposée
1. Migrer tous les comptes `operateur` en `LECTEUR`, `status='ACTIF'` (ils peuvent consulter).
2. L'administrateur passe chaque compte au rôle confirmé.
3. Tant qu'un compte n'est pas confirmé, il reste en lecture seule.
4. Les attributions sont journalisées (`audit_log`, module `users`).

### 7.4. Risque d'exploitation
Les opérateurs actuels **perdront l'écriture** au moment de la bascule. C'est un choix de sécurité assumé, mais il doit être **planifié** (fenêtre, communication) et non subi. Alternative temporaire : attribuer `MAGASINIER` aux opérateurs dont l'usage réel est logistique, après vérification — **jamais par défaut**.

---

## 8. Règles d'application (serveur, non négociables)

| Règle | Mécanisme |
|---|---|
| Le rôle vient de la **session**, jamais du client | `sessionUser()` puis lecture de `role_permissions` |
| Chaque route déclare `module` + `read/write` | middleware `requirePermission()` |
| Les actions sensibles ont leur propre permission | `manifests:seal`, `disputes:close`, `users:write`, `settings:write` |
| Le dernier administrateur actif est protégé | service **et** trigger T-11 |
| Aucun auto-changement de rôle | contrôle service |
| Toute mutation écrit dans `audit_log` | même transaction |
| `POST /reset` (si conservé) | permission `settings:write` + confirmation explicite — **défaut actuel à corriger** |

**Rappel** : SQLite n'a ni rôles SQL ni RLS. Si le fichier `.db` est lisible par un autre processus, ces permissions ne protègent plus rien. La sécurité repose sur le serveur, le système de fichiers et HTTPS.

---

## 9. Contrôles de cohérence à passer en revue

| # | Contrôle | Résultat |
|---|---|---|
| 1 | Chaque module des 25 écrans a au moins un rôle en écriture | ✔ |
| 2 | Chaque action sensible a un rôle unique responsable de la décision | ✔ (sauf ouverture de litige : 4 rôles — assumé) |
| 3 | Aucun rôle ne peut se donner de droits | ✔ (seul ADMIN, et pas sur lui-même : ajout proposé) |
| 4 | Le LECTEUR a accès à tous les écrans de consultation, y compris l'audit | ✔ |
| 5 | Le TECHNICIEN ne peut pas modifier le parc | ✔ (R sur équipements/kits) |
| 6 | Le MAGASINIER ne peut pas décider (sceller, valider, clôturer) | ✔ |
| 7 | Les exports ne sont pas accessibles au LECTEUR | ✔ (choix à valider) |

---

## 10. Décisions humaines attendues

1. **Valider la matrice** §3 et §4 (notamment : le MAGASINIER prépare-t-il les manifestes ?).
2. **Trancher** les 4 règles de séparation des tâches (§5).
3. **Remplir** la table de correspondance (§7.2) **avant** la bascule.
4. **Choisir** le sort du LECTEUR vis-à-vis des exports.
5. **Confirmer** la suppression de l'accès `operateur` à `POST /reset` — défaut de sécurité du code actuel.
