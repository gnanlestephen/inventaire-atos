# Revue de code — `prototype/atos-inventory-prototype.html`

**Statut :** document d'analyse. Aucune modification du prototype n'a été effectuée.

**Légende des niveaux de certitude**
- **[CONFIRMÉ]** — vérifié directement dans le fichier ou par exécution.
- **[DÉDUIT]** — déduit du code sans exécution exhaustive.
- **[HYPOTHÈSE]** — appréciation d'ingénierie, non validée par les documents d'architecture.
- **[À ARBITRER]** — décision produit/technique à prendre.

---

## 1. Périmètre et méthode

| Élément | Valeur |
|---|---|
| Fichier examiné | `prototype/atos-inventory-prototype.html` |
| Taille | 1 779 lignes, 1 fichier, 0 dépendance externe |
| Découpage | CSS ≈ 291 lignes, JavaScript ≈ 1 425 lignes, HTML ≈ 60 lignes |
| Vérification syntaxique | `node --check` sur le script extrait → **OK** [CONFIRMÉ] |
| Contrôles statiques | comptage fonctions / `innerHTML` / `addEventListener` / `setTimeout` / `esc(` / `aria-*` / `tabindex` / `onclick` [CONFIRMÉ] |
| Contrôles dynamiques | navigation 25/25, 19 fiches, formulaire, filtres, recherche, rôles, responsive 420 / 1440 px, console vide [CONFIRMÉ] |

**Métriques statiques relevées**

| Métrique | Valeur | Commentaire |
|---|---|---|
| Déclarations de fonctions / constantes fonctionnelles | 54 | modules `SCREENS`, rendus, fiches |
| Affectations `innerHTML` | 9 | rendu global par écran |
| `addEventListener` | 19 | dont 5 dans des `setTimeout` |
| `setTimeout` | 3 | uniquement pour câbler les listeners après rendu |
| Appels `esc(` | 135 | échappement majoritaire mais non systématique |
| Attributs `aria-*` | 15 | insuffisant pour 25 écrans |
| `tabindex` | **0** | aucun parcours clavier des lignes/entêtes |
| `role="…"` | 2 | `dialog` sur la modale, `status` sur le toast |
| Handlers inline `onclick=` | 0 | bon point |

---

## 2. Architecture réelle du fichier

```
<html>
  <head>
    <style>   design system (variables, layout, composants, responsive)
  <body>
    coquille statique : sidebar, topbar, drawer, modal, toast
    <script>
      §0  utilitaires ($, esc, nf, dt, pct, label, chip)
      §1  DATA            — jeu fictif complet (≈ 300 lignes)
      §2  référentiels    — CHIP, ROLES, PERMS, NAV, VIEW_META
      §3  moteur          — toast, drawer, modal, table, filtres, formulaires
      §4  SCREENS         — 21 écrans de gestion déclaratifs
      §5  fiches          — 19 renderers de détail
      §6  vues spéciales  — dashboard, rapports, rôles, paramètres
      §7  routage + câblage global
```

**Appréciation.** La séparation *interne* est réelle et plutôt propre : un noyau générique (§3), des déclarations de données (§4) et des vues spécifiques (§5–6). Le problème n'est pas l'absence de structure, c'est que **tout partage le même scope global** et que la frontière données / règles / rendu n'est pas matérialisée par des modules. C'est acceptable pour une maquette de 1 779 lignes, insuffisant pour une base de code qui va vivre.

---

## 3. Points forts à préserver

1. **Aucune dépendance externe, aucun appel réseau** [CONFIRMÉ par `grep`] : `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `/api/`, `node:sqlite` sont absents. Le prototype ne peut pas atteindre la base réelle.
2. **Échappement majoritaire** (135 appels `esc`) et **zéro handler inline**, ce qui élimine les deux vecteurs XSS les plus courants.
3. **Rendu déclaratif** : `SCREENS` décrit colonnes, filtres, formulaires et fiches ; ajouter un écran reste local.
4. **Règles métier réellement appliquées dans l'UI**, pas seulement affichées : refus de sceller un manifeste non brouillon, refus de clôturer un retour avec composant non résolu, refus de désactiver le dernier administrateur. Vérifié en exécution.
5. **Sémantique HTML de base correcte** : `lang="fr"`, `meta viewport`, un seul `h1`, navigation en `<button>`, `aria-label` sur les boutons icônes.
6. **Responsive sans débordement** : à 420 px, sidebar 0 / −258 px, drawer 395 px, `scrollWidth == innerWidth`.

---

## 4. Défauts constatés

### 4.1. Défauts majeurs

| ID | Constat | Preuve | Gravité |
|---|---|---|---|
| **CR-01** | **Aucune route d'URL.** L'état vit uniquement dans `state.view` ; pas de `location.hash`, pas d'`history.pushState`. Rafraîchir, partager un lien ou utiliser Précédent renvoie au tableau de bord. | `go()` ne touche jamais `location` ; `render()` lit `state.view` | **Majeure** — UX et recette |
| **CR-02** | **Parcours clavier impossible sur les listes.** Les `<tr>` ouvrent une fiche via `click` mais n'ont ni `tabindex`, ni `role="button"`, ni gestion `Entrée/Espace`. Les `<th>` de tri sont des cellules cliquables, non focalisables. | `tabindex` = 0 occurrence ; `tr.addEventListener("click")` ; `th.addEventListener("click")` | **Majeure** — accessibilité (WCAG 2.1.1) |
| **CR-03** | **Gestion du focus absente dans le drawer et la modale.** Pas de piège de focus, pas de restitution du focus à la fermeture, pas de `role="dialog"`/`aria-modal` sur le drawer, pas de verrouillage du scroll d'arrière-plan. | drawer : `aria-label` seul ; `closeDrawer()` ne restaure rien | **Majeure** — accessibilité |
| **CR-04** | **Câblage des listeners après rendu via `setTimeout(…, 0)`.** Le rendu écarte le DOM, puis `setTimeout` rebinde sur les nouveaux nœuds. Fragile (ordre d'exécution, rendus rapprochés), et un `innerHTML` complet est refait à **chaque frappe** dans la recherche. | 3 `setTimeout` dans `listTable`/`toolbar` ; `input` → `render()` | **Majeure** — robustesse |

### 4.2. Défauts moyens

| ID | Constat | Détail |
|---|---|---|
| **CR-05** | Recherche partielle et dépendante de la première ligne. | `applySearch(rows, cols.filter(k => typeof rows[0]?.[k] !== "object"))` : seules les clés des colonnes sont fouillées, et le filtre est calculé sur `rows[0]` uniquement. Un kit n'est pas trouvable par le code de ses composants ; une ligne hétérogène fausse le jeu de clés. |
| **CR-06** | Générateur de références incohérent. | `nextRef("MOD-ENR-", …)` produit `MOD-ENR-0004` alors que les données existantes sont `MOD-ENR-03` ; `CON-` + `padStart(2)` produit `CON-05` vs `CON-TONER-01`. Risque de collision et d'incohérence de format. |
| **CR-07** | Duplication de la vérité métier. | La matrice `PERMS` (écran Rôles) et la fonction `perm()` (contrôle d'affichage) sont deux sources ; les badges de navigation sont recalculés dans `renderNav()` indépendamment des indicateurs du tableau de bord ; `companyBar()` sert deux sémantiques différentes (`PRESENT` pour les kits, `RECU`/constats pour les retours). Toute évolution devra modifier 2 à 3 endroits. |
| **CR-08** | XSS latent dès l'arrivée de données serveur. | `kv(k, v)` injecte du HTML brut ; les renderers concatènent des chaînes. Aujourd'hui les valeurs viennent de `DATA` (fixtures internes) et sont échappées dans la majorité des cas, donc le risque **actuel** est faible. Il devient réel dès que les mêmes renderers recevront des données API, notamment les champs libres (`motif`, `note`, `commentaire`). |
| **CR-09** | Fichier unique de 1 779 lignes, scope global. | Aucun découpage, aucun build, aucune isolation. Voir §6. |

### 4.3. Défauts mineurs / hygiène

| ID | Constat |
|---|---|
| **CR-10** | IDs globaux recréés à chaque rendu (`#listSearch`, `#btnNew`, `#formCancel`) et `id` aléatoire `f_…` généré par `toolbar()` mais jamais utilisé. Fonctionne car un seul écran est monté à la fois ; fragile si deux listes coexistent. |
| **CR-11** | Toasts : `role="status"` mais aucun `aria-live` explicite ; les messages de refus (règle métier) ne sont pas focalisés ni répétés dans la fiche. Un utilisateur lecteur d'écran peut manquer le refus. |
| **CR-12** | Tableaux sans `<caption>` ni `scope="col"` ; l'association en-tête/cellule n'est pas explicite. |
| **CR-13** | `dt()` renvoie « — » pour une chaîne non ISO ; `today()` utilise `toISOString()` (UTC). À Lomé (UTC+0) l'écart est nul, mais la règle doit être documentée avant tout déploiement dans un autre fuseau. |
| **CR-14** | Aucune gestion d'erreur globale (`window.onerror`, `try/catch`) : une exception dans un renderer laisse `#content` vide sans message. |
| **CR-15** | `go()` remet `state.search` à zéro mais `renderSettings()` ne réinitialise pas l'état de recherche des autres écrans ; cohérence dépendante du chemin d'appel. |
| **CR-16** | `state.tab` est remis à zéro par `go()`, mais un changement d'onglet Paramètres ne repasse pas par `go()` : comportement correct, dépendance implicite à documenter. |
| **CR-17** | `esc()` n'échappe pas l'apostrophe. Sans danger en contenu texte et en attributs entre guillemets doubles (usage actuel), à ne pas réutiliser tel quel dans un attribut entre apostrophes. |

### 4.4. Ce qui n'est **pas** un défaut

- **Pas de pagination** : inutile sur 16 lignes fictives ; indispensable côté API (voir `API_CIBLE_PROPOSITION.md`).
- **Pas de tests automatisés** : hors périmètre d'une maquette, mais la logique métier simulée (`seal`, `close return`, `last admin`) devra être couverte par des tests serveur.
- **Données en constantes JS** : choix assumé et correct pour un prototype isolé.

---

## 5. Accessibilité — état détaillé

| Critère | État | Action recommandée |
|---|---|---|
| Langue du document | OK (`lang="fr"`) | — |
| Structure de titres | 1 `h1`, `h2` de cartes, `h3` de sections | OK |
| Navigation au clavier | **Échec** : listes et tris non focalisables | `th` → `<button>`, `tr` → `tabindex="0"` + `keydown` |
| Drawer / modale | **Partiel** : `dialog` sur la modale seulement, pas de piège | `role="dialog" aria-modal="true"`, focus initial, focus trap, restitution |
| Contrastes | [HYPOTHÈSE] conformes (navy `#0b2540` sur blanc, accent `#00a3e0` sur navy) | Vérifier au moins les chips `warn`/`muted` au contraste AA |
| Textes alternatifs | Boutons icônes `aria-label` OK ; pas d'image | — |
| Messages dynamiques | Partiel (`role="status"`) | Ajouter `aria-live="polite"` et annoncer les refus |
| Zoom / responsive | Texte en `rem/px`, pas de blocage de zoom | — |
| Formulaire | `label` explicites, champs `required` | Ajouter `aria-describedby` pour les aides `help` |

---

## 6. Fichier unique : risque réel et modularisation justifiée

### 6.1. Risques mesurés
1. **Conflits et régressions** : une modification de `DATA` peut casser 19 renderers sans qu'aucun test ne le signale.
2. **Revue difficile** : 1 425 lignes de JS dans un diff unique ; pas de frontières pour la revue.
3. **Réutilisation impossible** : aucune fonction exportable ; le futur frontend réel ne pourra pas réutiliser les renderers, seulement s'en inspirer.
4. **Performance** : acceptable à cette échelle (rendu complet < 5 ms sur 25 lignes), mais l'`innerHTML` global par frappe ne passe pas l'échelle à 500 lignes réelles.
5. **Cache** : un seul fichier de 100 Ko rechargé en entier à chaque modification.

### 6.2. Proposition **conditionnelle** (non appliquée)
Découper en 5 modules ES, **uniquement si le prototype est servi par HTTP** (le protocole `file://` bloque les modules ES pour raison de CORS ; la Preview actuelle passe par un serveur local, donc c'est viable) :

```
prototype/
  atos-inventory-prototype.html   (coquille + <script type="module" src="src/main.js">)
  src/fixtures.js                 DATA + CHIP + ROLES + PERMS
  src/ui.js                       $, esc, chip, drawer, modal, toast, table, form
  src/screens.js                  SCREENS (déclaratif)
  src/views.js                    dashboard, rapports, rôles, paramètres, fiches
  src/main.js                     NAV, routage (hash), câblage
```

**Garde-fous** : conserver le fichier mono-fichier actuel jusqu'à validation ; produire le découpage en une opération atomique et rejouer les 8 contrôles de la §7 ; ne pas introduire de bundler.

**Avis** [HYPOTHÈSE] : cette modularisation a une valeur réelle mais **ne doit pas précéder** l'arbitrage du schéma. Le prototype reste la référence visuelle ; le vrai gain de maintenabilité viendra du frontend adossé à l'API.

---

## 7. Plan de correction priorisé (à autoriser avant exécution)

| Priorité | Correctifs | Effort | Impact |
|---|---|---|---|
| **P1** | CR-01 (routage hash), CR-02 (clavier), CR-03 (focus) | ~120 lignes | Conformité et testabilité |
| **P2** | CR-04 (délégation d'événements, suppression des `setTimeout`), CR-05 (recherche multi-champs) | ~80 lignes | Robustesse |
| **P3** | CR-06 (générateur de références), CR-07 (source unique des permissions), CR-08 (helper `h()` sûr) | ~90 lignes | Dette technique |
| **P4** | CR-09 (modularisation), CR-11/12 (a11y restante), CR-14 (gestion d'erreur) | ~1 j | Maintenabilité |

**Reproche honnête à formuler sur ce prototype** : il a été écrit comme une maquette, et deux choix qui allaient vite (listeners dans `setTimeout`, `innerHTML` complet) sont exactement ceux qui coûteront le plus cher s'ils migrent vers l'application réelle. Ils doivent être corrigés **avant** de brancher l'API, pas après.

---

## 8. Conclusion

Le prototype est **utilisable comme référence fonctionnelle et visuelle** : navigation complète, règles métier simulées de façon crédible, aucune connexion à la base, rendu responsive sans débordement. Il n'est **pas** prêt à devenir le frontend de production : absence de routage, d'accessibilité clavier, de gestion de focus, et câblage d'événements fragile.

Aucune correction n'a été appliquée. Les correctifs P1 à P4 attendent une autorisation explicite.
