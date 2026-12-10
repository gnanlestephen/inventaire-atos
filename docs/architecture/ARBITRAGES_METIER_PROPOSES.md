# Arbitrages métier proposés

**Nature :** décisions **proposées**, prêtes à être validées par le responsable métier.
**Effet :** ces arbitrages ont été répercutés dans le DDL documentaire (`schema.cible.proposition.sql`) et dans le catalogue. Aucune base, aucun code, aucun prototype n'a été modifié.

**Légende** — `CONFIRMÉ` : décision explicite de la consigne ; `PROPOSÉ` : conséquence technique que je propose ; `OUVERT` : reste à trancher.

---

## Synthèse

| # | Sujet | Décision | État |
|---|---|---|---|
| 1 | `RETIRE` / `REFORME` | `RETIRE` = statut de gestion ; `REFORME` = type de régularisation | CONFIRMÉ + PROPOSÉ |
| 2 | Exclusions après scellement | Interdites ; correction = annulation + nouveau manifeste | CONFIRMÉ + 1 point OUVERT |
| 3 | `A_CONFIRMER` | Constat de réception uniquement ; résolution par nouvel événement | CONFIRMÉ + délai OUVERT |
| 4 | Retours partiels | `RETOUR_PARTIEL` = progression, jamais terminal | CONFIRMÉ |
| 5 | Unicité des résolutions | Par constat d'origine, pas par équipement | CONFIRMÉ |
| 6 | Kits imbriqués | Interdits en V1 (restriction assumée) | CONFIRMÉ |
| 7 | Ancien rôle `operateur` | Aucune conversion automatique ; moindre privilège | CONFIRMÉ + mapping OUVERT |

---

## Décision 1 — `RETIRE` et `REFORME` ne sont pas interchangeables

### Décision
- **`RETIRE`** est une valeur de **`statut_gestion`** (équipement et kit) : l'objet est sorti du parc actif.
- **`REFORME`** est une valeur de **`resolution_type`** dans `component_resolutions` : c'est l'opération de régularisation qui constate la réforme.
- Aucune des deux valeurs n'est utilisée dans la colonne de l'autre.

### Justification
Le prototype et le schéma actuel confondaient les deux registres : `items.status = 'REFORME'` (statut) alors que la consigne définit `REFORME` comme un type de régularisation. Fusionner les deux rendrait impossible de distinguer **ce qu'est l'objet** (sorti du parc) de **ce qui a été décidé** (réforme prononcée, avec pièce et auteur).

### Conséquences appliquées
| Élément | Avant | Après |
|---|---|---|
| `equipments.statut_gestion` | `RETIRE` | inchangé — jamais `REFORME` |
| `component_resolutions.resolution_type` | `RETOUR_PHYSIQUE`, `REGULARISATION`, `MISE_EN_REBUT` | `RETOUR_PHYSIQUE`, `REGULARISATION`, **`REFORME`** |
| `MISE_EN_REBUT` | type de résolution | **supprimé** : devient un *motif* dans `justification` |
| `CHECK` de justification | obligatoire pour `REGULARISATION` | obligatoire pour `REGULARISATION` **et** `REFORME` |
| Trigger | — | **T-21** : une résolution `REFORME` passée à `RESOLU` met l'équipement en `HORS_SERVICE` + `RETIRE` |
| Migration legacy | `items.status='REFORME'` | → `etat_physique='HORS_SERVICE'`, `statut_gestion='RETIRE'` |

### Cohérence vérifiée
- Aucun `statut_gestion` ne contient `REFORME` dans le DDL.
- Aucun `resolution_type` ne contient `RETIRE`.
- Les mouvements n'ont **pas** de type `REFORME` : une réforme peut s'accompagner d'un mouvement `SORTIE`, mais le mouvement décrit un déplacement, pas une décision.
- Le prototype utilise encore `HORS_SERVICE` + statut `RETIRE` sur `EQP-0011` : cohérent avec cet arbitrage.

### Reste à valider
- **OUVERT** : la suppression de `MISE_EN_REBUT` comme type est-elle acceptable, ou faut-il conserver une distinction entre « réformé » (sortie administrative) et « mis au rebut » (destruction physique) ? Si la distinction est métier, il faudra **deux** types et deux effets distincts.

---

## Décision 2 — Aucune exclusion après scellement

### Décision
Un manifeste `SCELLE`, `EN_TRANSIT` ou `RECEPTIONNE` est **immuable** :
- aucune **création** de ligne d'exclusion,
- aucune **modification** (validation, rejet, motif),
- aucune **suppression**.

### Justification
L'exclusion retire un objet du transport. Si elle peut être ajoutée après le départ, elle devient un moyen de justifier a posteriori un objet manquant. Le prototype illustre exactement ce défaut (`EXC-0008` en attente sur `MAN-2026-014` scellé, anomalie D-19).

### Conséquences appliquées
| Élément | Mécanisme |
|---|---|
| Exclusions | **T-22** : `BEFORE INSERT/UPDATE/DELETE` sur `manifest_exclusions` si le manifeste n'est pas `BROUILLON` → `ABORT` |
| Lignes | **T-04** (déjà) : contenu figé au scellement |
| Scellement | **T-05** : refus si une exclusion est `EN_ATTENTE` |
| DDL | Aucun changement de colonne : la règle est portée par les triggers |

### Procédure de correction ultérieure (PROPOSÉ)
En cas d'erreur après scellement, **on ne réécrit pas** :
1. annuler le manifeste (`status = 'ANNULE'`, motif obligatoire, auteur, horodatage) ;
2. émettre un **nouveau** manifeste avec un nouveau numéro ;
3. consigner l'annulation dans `audit_log` et dans `dispute_events` si un écart est en cause.

### Reste à valider
- **OUVERT** : faut-il un **déscellement** exceptionnel (administrateur, nouveau numéro de scellé, trace) plutôt qu'une annulation ? Ma proposition est l'annulation seule, plus simple et non falsifiable. Si un déscellement est retenu, il exige une route dédiée, une permission spécifique et un nouveau scellé — jamais la réutilisation de l'ancien.

---

## Décision 3 — `A_CONFIRMER` est un constat, jamais une présence

### Décision
- `A_CONFIRMER` vit **exclusivement** dans `reception_lines.constat`.
- Il est **structurellement impossible** dans `equipments.presence` : les deux énumérations sont disjointes et contraintes par `CHECK`.
- Sa résolution exige un **événement explicite** : une nouvelle réception, référençant l'événement d'origine.
- **Aucun délai automatique** ne transforme `A_CONFIRMER` en `PERDU`.

### Justification
Confondre un constat de réception avec un état de présence revient à dire « l'objet est peut-être là ». La présence décrit une localisation constatée ; le constat décrit une action de réception. Les mélanger rendrait tout inventaire faux.

### Conséquences appliquées
| Élément | Mécanisme |
|---|---|
| Présence | `CHECK presence IN ('PRESENT','NON_LOCALISE','PERDU','VOLE')` — `A_CONFIRMER` absent |
| Constat | `CHECK constat IN ('RECU','ABSENT','REFUSE','A_CONFIRMER')` |
| Confirmation | nouvelle colonne **`receptions.parent_reception_id`** : l'événement de confirmation référence celui qu'il corrige |
| Immutabilité | T-08 : `UPDATE`/`DELETE` interdits sur `receptions` et `reception_lines` |
| Délai | **aucun** traitement automatique ; valeur configurable `settings.reception_confirmation_alert_days` (nullable, non renseignée) |

### Délai de traitement (PROPOSÉ, valeur OUVERTE)
- La clé `reception_confirmation_alert_days` existe **sans valeur par défaut**.
- Si elle est renseignée, elle ne produit qu'une **alerte de suivi** (liste des constats anciens), jamais un changement d'état.
- La valeur (24 h, 48 h, 72 h, 7 j) doit être fixée par le métier. **Je ne propose aucune valeur par défaut.**

### Reste à valider
- **OUVERT** : qui peut confirmer (rôle) et la confirmation doit-elle exiger une pièce ?
- **OUVERT** : une confirmation peut-elle être répétée (deux confirmations successives) ou une seule fois ?

---

## Décision 4 — Retours partiels : progression, jamais clôture

### Décision
- **Un seul** mouvement physique `RETOUR_AFFECTATION` par retour, quel que soit le nombre de composants.
- Le suivi est **par composant**, dans `return_lines`.
- `RETOUR_PARTIEL` est un **indicateur de progression** : il ne clôture rien et ne remplace pas `RETOUR_EN_COURS`.
- Le retour n'est **clos** que lorsque chaque composant est soit physiquement revenu (`PRESENT`), soit valablement régularisé (résolution terminale).
- **Aucun composant absent n'est déclaré `PERDU` automatiquement.**

### Correspondance avec les états demandés
| État métier | Représentation |
|---|---|
| Composant repris | `return_lines.constat = 'PRESENT'` |
| Composant physiquement reçu | `PRESENT` (même ligne, même événement de retour) |
| Composant non reçu | `ABSENT` |
| Composant refusé | `REFUSE` |
| Composant à régulariser | `ABSENT` ou `REFUSE` **sans** résolution `RESOLU` |
| Composant en litige | `ABSENT`/`REFUSE` **avec** un `dispute` ouvert |

### Conséquences appliquées
| Élément | Mécanisme |
|---|---|
| Statuts | `CHECK status IN ('RETOUR_EN_COURS','RETOUR_PARTIEL','CLOTURE')` — `RETOUR_PARTIEL` non terminal |
| Clôture | **T-13** : refus si un composant non `PRESENT` n'a pas de résolution `RESOLU` |
| Unicité du mouvement | un `asset_movements` `RETOUR_AFFECTATION` par retour (contrôle service, pas trigger) |
| Absence | aucun service ne passe `presence` à `PERDU` ; seule une décision humaine peut le faire |
| Litige | `disputes` ouvert indépendamment, ne bloque pas la clôture s'il est clos ou si la résolution existe |

### Reste à valider
- **OUVERT** : `RETOUR_PARTIEL` doit-il être calculé (dérivé du nombre de lignes non reçues) plutôt que saisi ? **Proposition** : calculé, jamais écrit — un statut saisi peut mentir.

---

## Décision 5 — Unicité de la résolution par constat d'origine

### Décision
- Une résolution terminale est unique **par constat d'origine**, jamais par équipement.
- La clé de rattachement est **`reception_composant_origine_id`** pour un constat de réception, et **`retour_composant_origine_id`** pour un constat de retour (exactement l'une des deux).
- Plusieurs constats successifs sur le même équipement restent possibles et traçables.
- Une résolution est soit un **retour physique effectivement reçu**, soit une **régularisation justifiée** (dont `REFORME`).

### Justification
Une unicité par équipement empêcherait de tracer deux histoires distinctes (un objet refusé en réception, puis absent en retour) : le second constat serait rejeté à tort. L'unicité doit porter sur **le constat**, pas sur l'objet.

### Conséquences appliquées
| Élément | Mécanisme |
|---|---|
| Renommage | `return_line_id` → **`retour_composant_origine_id`** ; `reception_line_id` → **`reception_composant_origine_id`** |
| Unicité | index partiels `ux_resolution_retour_terminal` et `ux_resolution_reception_terminal` (`WHERE status='RESOLU'`) |
| XOR | `CHECK ((retour_… IS NOT NULL) <> (reception_… IS NOT NULL))` |
| Justification | obligatoire pour `REGULARISATION` et `REFORME` |
| Litiges | mêmes colonnes renommées ; l'unicité **des litiges** reste par équipement (objet différent, décision distincte) |

### Reste à valider
- **OUVERT** : pour `RETOUR_PHYSIQUE`, faut-il exiger **la référence d'un constat `PRESENT`/`RECU`** (et non une simple justification) ? C'est ce que dit « effectivement reçu ». Proposition : oui, avec `document_id` **ou** référence à un constat, à trancher.

---

## Décision 6 — Pas de kits imbriqués en V1

### Décision
Un kit réel contient des **équipements réels et identifiables**. Un kit ne peut pas contenir un autre kit.

### Justification
L'imbrication impose une récursion (complétude, manifestes, retours, résolutions) dont la V1 n'a pas besoin.

### Conséquences
- **Aucun changement de DDL** : `kit_equipments.equipment_id` référence `equipments`, jamais `kits`. L'imbrication est **structurellement impossible**, pas seulement interdite.
- Restriction documentée comme **limite fonctionnelle assumée** de la première version.
- Évolution ultérieure : table polymorphe (`container_type`/`container_id`) ou colonne `parent_kit_id` — **hors périmètre**.

### Reste à valider
- **OUVERT** : signaler la restriction dans l'UI (« un kit contient des équipements ») et dans le README produit.

---

## Décision 7 — Aucune conversion automatique de `operateur`

### Constat vérifié dans le code existant
Recherche exhaustive des contrôles de rôle dans `src/` :

| Contrôle | Emplacement | Effet |
|---|---|---|
| Création d'utilisateur | `src/server.mjs:667` | `role !== 'admin'` → **403** |
| Liste des utilisateurs | `src/server.mjs:663` | accessible à **tout** utilisateur authentifié |
| Toutes les autres routes | middleware global | simple **authentification** (`401` si pas de session) |
| `POST /api/reset` | `src/server.mjs:823` | **aucun contrôle de rôle** — tout utilisateur authentifié peut vider la base |

**Conclusion factuelle** : dans l'application actuelle, `operateur` **n'est pas un rôle restreint**. Il peut créer, modifier, supprimer des objets, enregistrer des mouvements **et réinitialiser la base**, à la seule exception de la création de comptes. Il n'existe aucune notion de permission fine.

### Décision
- **Aucune conversion automatique** `operateur` → `GESTIONNAIRE`.
- Table de correspondance **explicite**, utilisateur par utilisateur, à valider.
- Par défaut, et par moindre privilège : **`LECTEUR`** (lecture seule), droits d'écriture à confirmer avant activation.
- L'administrateur peut réattribuer les rôles depuis l'écran Utilisateurs.

### Table de correspondance à remplir (proposée vide, à décider)
| Utilisateur | Rôle actuel | Rôle cible proposé | Justification | Validé par |
|---|---|---|---|---|
| `admin` (existant) | `admin` | `ADMINISTRATEUR` | seul compte existant, rôle inchangé | — |
| *(à compléter)* | `operateur` | `LECTEUR` par défaut | moindre privilège | — |

### Conséquences
| Élément | Effet |
|---|---|
| `users.role_id` | FK vers `roles`, aucun `UPDATE` automatique de masse |
| Migration | mapping **bloquant** : tant que la table n'est pas remplie, les comptes `operateur` restent `LECTEUR` |
| Comptes | `status='INACTIF'` possible pour les comptes non attribués, avec réactivation par l'administrateur |
| Audit | chaque attribution de rôle produit un événement `audit_log` |
| Sécurité | `POST /reset` devra passer sous permission `settings:write` (ADMINISTRATEUR seul) — **défaut actuel à corriger** |

### Reste à valider
- **OUVERT** : la table de correspondance (qui devient quoi).
- **OUVERT** : les opérateurs actuels acceptent-ils une bascule temporaire en lecture seule ? C'est une décision d'exploitation, pas technique.

---

## Journal des modifications appliquées aux documents

| Document | Modification | Motif |
|---|---|---|
| `schema.cible.proposition.sql` | `MISE_EN_REBUT` → `REFORME` | D1 |
| idem | `CHECK` justification étendu à `REFORME` | D1 |
| idem | `return_line_id` → `retour_composant_origine_id` ; `reception_line_id` → `reception_composant_origine_id` | D5 |
| idem | index `ux_resolution_return_terminal` → `ux_resolution_retour_terminal` | D5 |
| idem | ajout `receptions.parent_reception_id` | D3 |
| idem | 4 vues ajoutées (V-13 à V-16) | réconciliation des vues |
| `CATALOGUE_TRIGGERS_VUES_PROPOSE.md` | ajout **T-21** (effet de `REFORME`) et **T-22** (exclusions immuables) | D1, D2 |
| idem | V-13 à V-16 ajoutées ; note d'alignement 16/16 | réconciliation |
| `POINTS_METIER_A_ARBITRER.md` | nom d'index mis à jour | D5 |

**Aucun autre fichier n'a été touché.** Les 40+ anomalies du prototype restent en l'état (plan séparé).

---

## Ce qui reste à valider par un humain

| # | Question | Impact si non tranchée |
|---|---|---|
| 1 | `MISE_EN_REBUT` disparaît-elle comme type ? | un type de résolution en trop ou en moins |
| 2 | Déscellement exceptionnel ou annulation seule ? | route et trigger supplémentaires |
| 3 | Valeur du délai d'alerte `A_CONFIRMER` | aucune valeur par défaut n'est posée |
| 4 | `RETOUR_PARTIEL` calculé ou saisi ? | risque de statut menteur |
| 5 | `RETOUR_PHYSIQUE` exige-t-il un constat de réception ? | résolution déclarative sans preuve |
| 6 | Table de correspondance des rôles `operateur` | accès des utilisateurs existants après bascule |

Tant que ces six points ne sont pas tranchés, le DDL reste **proposé** et aucune migration ne doit être lancée.
