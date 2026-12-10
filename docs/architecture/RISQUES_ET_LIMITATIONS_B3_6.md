# Risques et limitations B3.6

Date : 2026-12-09

## Choix signalés

- **Catégories de consommables** : le schéma cible stocke `consumables.category`
  en texte, sans table de catégories. B3.6 expose donc les catégories réellement
  utilisées et ne crée pas de table parallèle. Une vraie table de catégories
  demanderait un arbitrage et une migration.
- **Stock initial** : toujours 0 à la création. Toute quantité vient d'un
  mouvement attribué. Un import de stock initial doit passer par des mouvements.
- **Ajustement** : réservé à ADMINISTRATEUR / GESTIONNAIRE, motif obligatoire.
  Aucun circuit de validation à deux niveaux n'est implémenté.
- **Exports** : plafonnés à 5000 lignes et non diffusés en flux. Un export plus
  grand doit être découpé par filtres. Aucun PDF ni XLSX.
- **Rapports** : aucun cache. Chaque appel lit la base. Les rapports agrégés sont
  plafonnés à 500 groupes.

## Risques restants

- Aucun test de charge HTTP multi-instance : la concurrence SQLite n'a été
  éprouvée qu'en processus local (B3.5).
- La règle multi-constat reste non validée ; les rapports retours/résolutions
  n'en tirent aucune conclusion automatique.
- L'absence de preuve matérielle indépendante reste entière.
- La campagne exhaustive des triggers n'est pas refaite en B3.6.
- Aucun frontend B3.6 : les écrans de consultation restent à construire.
- Aucune réservation, aucun seuil d'alerte au-delà de `min_quantity`, aucune
  règle de réapprovisionnement.

## Points non étendus (hors périmètre)

- clôture exceptionnelle d'affectation ;
- workflow multi-étapes de réforme ;
- ouverture automatique des litiges ;
- preuve matérielle externe.

## Données

Aucune base réelle n'a été lue, modifiée, réinitialisée ou migrée. Les tests
utilisent des fichiers SQLite temporaires supprimés à la fin.
