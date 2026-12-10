# Décisions métier figées

## Décision 1 — « Réformé » (REFORME)

`REFORME` n'est pas un statut métier. C'est une **régularisation terminale** qui clôt un constat de composant en décidant la sortie définitive du parc.

Effets obligatoires du traitement « Réformé » (même transaction) :

- présence finale : `NON_LOCALISE`
- état physique final : `HORS_SERVICE`
- statut de gestion final : `RETIRE`
- l'équipement ne réapparaît plus dans le stock disponible
- l'équipement ne peut plus être affecté, scellé dans un manifeste, ni déclaré en mouvement opérationnel
- l'historique reste consultable et auditable

**Règle de passage :** un équipement ne peut être `RETIRE` que par une résolution terminale de type `REFORME` (validée le 2026-12-08).

La seule exception future admise serait une procédure distincte explicitement prévue par le cahier des charges (archivage administratif, perte définitive actée, etc.). Aucune autre voie de mise à `RETIRE` n'est autorisée.

---

## Décision 2 — Kit et présence

L'assignation d'un équipement à un kit **ne change pas sa présence physique**.

- L'appartenance au kit est une relation de composition, pas un mouvement.
- Seuls les mouvements physiques réels modifient la présence.
- Un équipement composant un kit reste `PRESENT` tant qu'aucun mouvement physique ne l'a rendu absent ou non localisé.

Conséquence : la table `kit_equipments` ne porte aucune information de présence. La présence reste portée par `equipments.presence`.

---

## Décision 3 — PERDU n'est jamais automatique

`PERDU` n'est **jamais** une conclusion automatique du système.

- `PERDU` est un statut de **présence** (pas un statut de gestion, pas un état physique).
- Le passage à `PERDU` requiert une décision humaine explicite, tracée, avec justification.
- Un constat `A_CONFIRMER`, `ABSENT` ou `REFUSE` **ne** transforme **pas** automatiquement l'équipement en `PERDU`.
- Le refus d'un bénéficiaire ne prouve pas la perte ; il ouvre un litige.

Chemin autorisé : constat → (optionnellement litige) → décision humaine de régularisation → `PERDU` si la décision le justifie.

---

## Décision 4 — Réconciliation du composant de manifeste

La ligne de manifeste (`manifest_lines`) décrit l'**intention** de départ (ce qui doit partir). La ligne de réception (`reception_lines`) décrit le **constat** réel (ce qui est effectivement constaté à l'arrivée).

Ces deux objets ne doivent pas être fusionnés.

Règles :

- Un composant sorti dans un manifeste doit être réconcilié après réception.
- Le manifeste n'est totalement soldé que lorsque chaque composant a un statut final connu.
- Les statuts de constat de réception retenus sont : `RECU`, `A_CONFIRMER`, `REFUSE`, `ABSENT`.
- `A_CONFIRMER` n'est pas un statut terminal de gestion. Il exige une confirmation ou une résolution ultérieure.
- Un même composant ne peut pas recevoir deux constats finaux contradictoires pour le même manifeste.

---

## Décision 5 — Justification obligatoire des régularisations

Toute régularisation ou réforme doit exiger :

- une justification écrite (obligatoire, non vide)
- un auteur identifié
- une date
- une référence au constat d'origine (retour ou réception) qui a déclenché la régularisation

Une régularisation sans justification est refusée par le système.

---

## Décision 6 — Réforme d'un composant de kit

Un équipement composant d'un kit ne peut pas être réformé tant qu'il est encore rattaché au kit.

Deux voies autorisées, à trancher au cas par cas lors de l'implémentation :

1. **Détacher puis réformer** : retirer l'équipement du kit (avec trace), puis appliquer la résolution `REFORME`.
2. **Bloquer** : refuser la réforme tant que le détachement n'a pas été effectué.

Ce qui est interdit : contourner le trigger T-02 en forçant la mise à jour du statut.

**Arbitrage validé (2026-12-08) :** un équipement appartenant à un kit doit être détaché explicitement et de manière tracée avant réforme, lorsque le cycle de vie du kit autorise ce détachement. Si le détachement n'est pas autorisé, la réforme doit être bloquée. Ne jamais contourner T-02.

---

## Décision 7 — Unicité de la résolution terminale

Pour un même constat d'origine (une ligne de retour ou une ligne de réception), une seule résolution de statut `RESOLU` peut exister.

Des tentatives ou résolutions `EN_COURS` peuvent exister avant la résolution terminale, mais la clôture en `RESOLU` est unique par constat d'origine. Les tentatives non terminales conservent leur historique.

Conséquence de schéma : index unique partiel sur `retour_composant_origine_id` (quand non nul) WHERE `status = 'RESOLU'`, et idem sur `reception_composant_origine_id`.

---

## Décision 8 — Source de vérité du code

- La branche `master` est la référence.
- La branche `codex` est abandonnée pour la reprise (divergence trop importante, pas mergée, travail avril non intégré).
- Aucun merge de `codex` vers `master` ne sera tenté.

---

## Décision 9 — Schéma cible

La proposition de schéma cible est retenue comme base de travail.

Réserves mineures à intégrer avant exécution en B2.2 :

- ajouter `REFERENCE UNIQUE` sur `equipments(reference)` (cohérence avec l'existant et les autres tables)
- confirmer que `kit_equipments` représente bien exclusivement la composition (pas la présence) — déjà conforme, à documenter explicitement

La proposition est rangée sous `docs/architecture/schema.cible.proposition.sql`. Elle ne sera pas appliquée sur la base réelle avant la fin de la Phase B2.

---

## Décision 10 — Emplacement (règle d'usage)

`location_id` sur un équipement représente l'**emplacement de référence / stockage**.

Il ne doit pas être modifié directement pour refléter un déplacement opérationnel. Les déplacements réels passent par les mouvements (`asset_movements`) et les réceptions.

`location_id` peut être modifié lors de :

- la création de l'équipement
- une correction administrative (avec audit)
- une réception validée qui fixe le nouvel emplacement de stockage

## Décision 11 — Workflow manifestes (B3.4, 2026-12-08)

1. **Scellement** = décision de verrouillage (statut passe à `SCELLE`), distinct de la sortie physique.
2. **Départ physique** = action séparée après scellement : crée un enregistrement `departures`, passe le manifeste à `EN_TRANSIT`, bascule les équipements/kit en `EN_TRANSIT` et crée les mouvements `TRANSFERT` associés.
3. **Réception** = enregistrement distinct rattaché au départ ; confirme `RECU`, constate `ABSENT`/`REFUSE`, ou marque `A_CONFIRMER` (sans modifier présence/statut de façon définitive).
4. **A_CONFIRMER** n'est jamais converti automatiquement en `PERDU` ; une confirmation ultérieure est un nouvel événement avec auteur et date.
5. **Clôture d'affectation** : décision non prise. Aucun développement de clôture tant que non arbitré.
6. **Rôles/responsabilités** : séparation proposée (scellement / départ / réception) mais non imposée en B3.4 ; matrice à valider.

## Décision 12 — Retours et clôture d'affectation (B3.5, 2026-12-08)

1. La clôture normale exige le retour physique complet des composants ou une résolution terminale valide de chaque composant restant.
2. Une mission terminée ne suffit pas à clôturer une affectation.
3. Une procédure exceptionnelle distincte peut exister (motif, justificatif, autorisation, audit). Auteur de la demande et valideur distincts lorsque possible.
4. Plusieurs retours successifs sont autorisés pour une même affectation ; un composant ne peut appartenir qu'à un seul retour ouvert à la fois.
5. `RETOUR_PARTIEL` est calculé depuis les lignes, jamais saisi manuellement.
6. Chaque retour conserve son historique et respecte le lien métier avec `RETOUR_AFFECTATION`.

## Décision 13 — Résolutions et réformes (B3.5, 2026-12-08)

1. Une seule résolution terminale par constat d'origine ; tentatives non terminales historisées.
2. Aucune suppression/modification silencieuse de l'historique des résolutions.
3. `RETOUR_PHYSIQUE` doit être relié à une preuve de réception physique réelle ; `PRESENT` seul n'est pas suffisant.
4. `REGULARISATION` et `REFORME` exigent une justification.
5. Décision finale de réforme : `GESTIONNAIRE` ou `ADMINISTRATEUR` ; motif obligatoire ; traçabilité audit/historique.
6. Composant de kit : détachement explicite et tracé avant réforme si autorisé ; sinon blocage. Ne jamais contourner T-02.

## Décision 14 — Litiges (B3.5, 2026-12-08)

1. Ouverture manuelle explicite en fonctionnement initial.
2. Un seul litige ouvert par équipement.
3. Clôture exige décision documentée, auteur et date.
4. La clôture ne modifie pas automatiquement la présence ou le statut de gestion.
5. Pas d'ouverture automatique en initial (notamment pas depuis inventaire).

## Décision 15 — Maintenance (B3.5, 2026-12-08)

1. Création/validation des ordres par `GESTIONNAIRE` ou `ADMINISTRATEUR` ; exécution par `TECHNICIEN`.
2. `TRANSFERT_MAINTENANCE` lié à un ordre valide ; équipement en `EN_MAINTENANCE` pendant l'intervention.
3. Retour via `RETOUR_MAINTENANCE` ; vérification du retour avant remise en disponibilité.
4. Clôture de l'ordre respecte contrôle de retour et responsabilités.
5. Aucun retour automatique à `DISPONIBLE` sans contrôle.

## Décision 16 — Inventaires physiques (B3.5, 2026-12-08)

1. Session clôturable même avec écarts ; anomalies visibles et suivies après clôture.
2. `NON_TROUVE` => `NON_LOCALISE`, jamais `PERDU` automatique.
3. `PERDU` reste une décision humaine explicite.
4. `ECART_LOCALISATION` nécessite examen avant modification définitive de l'emplacement.
5. Lignes figées après clôture (T-19).
6. `NON_TROUVE` crée une anomalie traçable, pas automatiquement un litige.
7. Régularisations ultérieures explicites et auditées.

## Décision 17 — Règles communes B3.5 (2026-12-08)

- Cinq rôles conservés : `ADMINISTRATEUR`, `GESTIONNAIRE`, `MAGASINIER`, `TECHNICIEN`, `LECTEUR`.
- Ancien rôle `operateur` => `LECTEUR` par défaut.
- Matrice de permissions validée réutilisée exclusivement.
- Séparation demande/validation pour opérations sensibles lorsque possible.
- Audit append-only ; transactions pour atomicité.
- Aucune modification générique directe de `statut_gestion`.
- Trois dimensions indépendantes : état physique, présence, statut de gestion.