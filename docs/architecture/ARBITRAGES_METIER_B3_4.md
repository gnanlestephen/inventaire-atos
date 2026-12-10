# Arbitrages métier B3.4

## Arbitrages déjà validés et implémentés

- Manifeste scellé immuable.
- `A_CONFIRMER` est un constat, ne convertit pas automatiquement en PERDU.
- Confirmation ultérieure en nouvel événement (auteur, date).

## Arbitrages encore en attente (non implémentés)

### A. Clôture d'affectation sans retour physique (G)
- Bloque la clôture d'affectation.

### B. Régularisations / réformes — seuil et validateur (D)
- Bloque les résolutions et réformes.

### C. Rôles pour maintenance et réformes
- Bloque les ordres de maintenance et décisions de réforme.

### D. Mappage final des rôles
- Bloque la migration des anciens comptes.

### E. Option T-21/T-02
- Bloque la réforme d'équipements composants de kits.

### F. Séparation de responsabilité scellement/départ/réception
- Proposition non validée ; non imposée dans B3.4. Un même utilisateur peut sceller et déclarer le départ.

## Fonctionnalités développées indépendamment

- Manifestes, exclusions, scellement, départs, réceptions.
- Concurrence sur le scellement.
- Immutabilité et audit.