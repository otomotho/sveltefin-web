# Porte visuelle — captures, DOM valide, baseline et diff borné

La revue visuelle était une checklist humaine : « les captures existent, elles ont l'air
bien ». Cette porte la rend **reproductible et bloquante**. Elle rend notre build (jamais la
référence) contre un serveur Jellyfin jetable, capture chaque écran déclaré, valide le DOM
**rendu**, compare aux baselines versionnées et écrit un rapport consultable.

```text
qa/visual/
  run.mjs                 # orchestrateur (build, stack, rendu, validation, rapport)
  screens/                # registre : login (active), home (active), règles par écran
  container/render.mjs    # Playwright + diff, exécuté DANS l'image épinglée
  container/audit.mjs     # les sept règles mécaniques + mutations de preuve
  lib/rules.mjs           # identifiants et libellés des règles
  baselines/<écran>/<vue>.png
  report/index.html       # rapport généré (gitignoré)
  artifacts/<run>/        # captures de travail, logs (gitignoré)
```

## Pourquoi un conteneur pour le navigateur

La baseline n'est utile que si le rendu est stable. Une police système rendue sur macOS et
sur Ubuntu ne produit pas les mêmes pixels : une baseline macOS ferait échouer la CI sans
aucun changement de code. Le rendu tourne donc dans
`mcr.microsoft.com/playwright:v1.65.2-noble`, épinglée par digest : même Chromium, mêmes
polices, même anti-aliasing sur l'hôte QA (`linux/amd64`) et sur le runner GitHub. Les
baselines sont donc **sans suffixe de plateforme** et comparables partout.

Le serveur Jellyfin, les fixtures et le provisioning sont ceux du harnais de parité
(`qa/docker-compose.qa.yml`, `qa/provision.mjs`, `qa/parity/lib/*`) : `qa/visual` réutilise
`ParityStack` par sous-classe (`lib/stack.mjs`) et ne duplique ni les Compose, ni le
provisionnement, ni le teardown.

## Commandes

Prérequis :

- Node ≥ 22 et dépendances installées (`bun install` ou `npm install`) ;
- Docker accessible localement (CI) **ou** sur l'hôte QA (`thomo@10.50.20.12` depuis le Mac) ;
- l'image Playwright est téléchargée au premier run (~2 Go, une fois).

Depuis le Mac, sans Docker local :

```sh
node qa/visual/run.mjs --host thomo@10.50.20.12
```

Docker local (CI ou poste avec Docker) :

```sh
node qa/visual/run.mjs
```

Options :

| Option | Effet |
|---|---|
| `--list` | liste les écrans et leur statut (`active` / `pending`) |
| `--screen <id>` | restreint à un écran ; un écran `pending` sort en **code 2** avec sa raison |
| `--view <nom>` | restreint une ou plusieurs vues (`initial-1440x900,erreur-390x844`) |
| `--host <user@hôte>` | Docker via SSH (défaut : `$VISUAL_HOST`, `$PARITY_HOST`, sinon local) |
| `--skip-build` | réutilise `build/` |
| `--skip-fixtures` | réutilise la médiathèque en cache |
| `--update-baselines` | remplace les baselines des vues jouées (**exige `--reason`**) |
| `--reason <texte>` | justification écrite, recopiée dans le rapport |
| `--selftest-invalid-dom` | diagnostic : injecte un `<div>` dans un `<p>` du DOM rendu (preuve négative de `html-validate`) |
| `--selftest-rule <id>` | preuve négative d'une règle mécanique (`column`, `truncate`, `overflow`, `focus`, `contrast`, `overlap`, `header-align`) ; la mutation est appliquée **après** la capture, donc le diff pixel reste à 0 |
| `--keep-work` | garde la stack et les fichiers de travail (debug, non propre) |

Ce que fait un run :

1. `npm run build` (sauf `--skip-build`) ;
2. démarre `jellyfin` + notre `sveltefin` (nginx statique) via les fichiers Compose de la
   parité ; aucune image de référence n'est construite ;
3. provisionne le serveur à froid (`qa/provision.mjs`) et récupère les identifiants de test ;
4. lance `render.mjs` dans l'image Playwright épinglée : captures, DOM, comparaison ; les
   images d'items sont synthétiques (SVG par id) et ne touchent jamais le serveur ;
5. valide chaque DOM avec `html-validate` (même configuration que `tests/helpers/html.ts`) ;
6. joue les **sept règles mécaniques** (#123, #162) sur le DOM rendu et imprime chaque échec en
   `écran/vue — règle — attendu/constaté` ;
7. écrit `qa/visual/report/index.html` (baseline / actuel / diff + verdicts + règles) et
   imprime sur stdout la ligne de chaque vue en échec ;
8. `docker compose down -v`, supprime le workdir et vérifie **zéro résidu** (conteneurs,
   volumes, réseaux, répertoire).

Le run sort en code ≠ 0 si : une baseline manque, le diff dépasse le seuil, `html-validate`
signale une erreur, une **règle mécanique** échoue, une erreur console inattendue apparaît,
ou un résidu subsiste.

## Règles mécaniques (#123, #162)

La revue humaine ne doit plus traiter que la composition : les défauts mécaniques sont
vérifiés sur le DOM rendu, pour chaque vue déclarée, par `qa/visual/container/audit.mjs`.
Chaque échec s'imprime sur stdout au format exact :

```text
login/initial-1440x900 — colonne — attendu 32px (bord gauche du header) / constaté 40px (h1)
home/initial-390x844 — troncature — attendu scrollWidth ≤ clientWidth + 1 / constaté 480 > 296 (span.card-title)
home/erreur-1440x900 — contraste — attendu ratio ≥ 4,5:1 (corps : p.message) / constaté 2.13:1 (#9a9a9a sur #e0e0e0)
login/initial-1440x900 — chevauchement — attendu aucun chevauchement > 1px entre éléments interactifs/badges / constaté 8px × 30px entre button et button
login/initial-1440x900 — alignement en-tête — attendu bord gauche du texte de « Taille » aligné sur les valeurs (±2 px) / constaté décalage 20px (th.probe-header vs td.probe-value)
```

| Règle | Ce qui est mesuré | Seuil |
|---|---|---|
| `colonne` | chaque bloc principal vs le **bord de contenu** du header (rect + bordure + padding gauches) | écart ≤ 1 px |
| `troncature` | chaque élément visible porteur de texte : `scrollWidth` vs `clientWidth` | `scrollWidth ≤ clientWidth + 1` |
| `débordement` | `document.scrollingElement.scrollWidth` vs `window.innerWidth` | `scrollWidth ≤ innerWidth` |
| `focus` | `outline-style`, largeur et alpha sur le premier élément focusable, atteint par une vraie pression de `Tab` (une ancre temporaire force le début du document) | outline non `none`, largeur > 0, couleur opaque |
| `contraste` | paires titre/corps/muted déclarées : couleur calculée (alpha composité sur les fonds ancêtres) vs fond résolu, formule WCAG | ratio ≥ 4,5:1 |
| `chevauchement` | chaque paire d'éléments **interactifs** (`button`, `a[href]`, `[role=button]`, `[role=link]`) et de **badges/chips** : intersection des `getBoundingClientRect()` | aucune intersection > 1 px sur les deux axes |
| `alignement en-tête` | pour chaque `table`, `[role=table]` ou `[role=grid]` : bord du **texte** de l'en-tête (`th`, `[role=columnheader]`) vs bord du texte des valeurs de sa colonne ; l'alignement (gauche/droite) est déduit des valeurs, jamais du CSS de l'en-tête | écart ≤ 2 px |

**Vocabulaire du chevauchement.** Les badges/chips sont les classes réellement utilisées dans
`src/` : `.badge`, `.badge-current`, `.chip`, `.filter-chip`, `.live-badge`, `.channel-badge`,
`.rating-badge`, plus les marqueurs `[data-badge]` / `[data-chip]`. Elles sont listées
explicitement (pas de `[class*=badge]`) pour qu'une classe décorative ne puisse jamais activer
la règle par accident.

**Exemptions du chevauchement.** Une paire est ignorée dans trois cas, tous documentés :

1. **élément imbriqué** : un badge dans le lien qui le porte n'est pas un chevauchement ;
2. **overlay légitime** : si un seul des deux éléments est dans `dialog[open]`,
   `[role=dialog]`, `[aria-modal=true]`, `[role=tooltip]`, `.tooltip` ou `[data-overlay]`,
   l'un recouvre la page par design (dialogue ouvert, infobulle) et la paire est exemptée ;
3. **exemption d'écran** : `rules.overlap.ignore: ['.sélecteur']` dans le module de l'écran,
   à réserver aux cas que la porte ne possède pas, avec un commentaire justificatif.

`data-overlay` marque une couche au premier plan qui recouvre volontairement du contenu
interactif (dialogues, tooltips, actions de carte) ; à n'utiliser que quand le chevauchement
est le comportement attendu, jamais pour faire taire une règle. Les paires dont **les deux**
membres sont dans la même couche restent contrôlées (deux boutons d'une barre d'actions ne
doivent pas se chevaucher).

**Alignement : ce que la règle ne couvre pas.** Elle s'applique aux tables **sémantiques**
(`table`, `role=table`, `role=grid`). Une grille en `div` (`div.log-head` + `ul.log-list` sans
rôle ARIA) n'expose ni `th` ni `[role=columnheader]` : elle doit ajouter ces rôles pour entrer
dans le périmètre. Le décalage d'en-têtes de la liste des journaux relève de cette limite et
du ressort de la PR des journaux, pas de cette porte.

**Déclaration par écran.** Chaque écran ajoute un objet `rules` dans son module
(`qa/visual/screens/<id>.mjs`) ; sans lui, `colonne` et `contraste` échouent explicitement
(une règle ne passe jamais par omission) :

```js
rules: {
	// Header = élément dont le bord de contenu sert de référence.
	column: { header: '.header-inner', blocks: '[data-testid="home-page"] > :not(.visually-hidden)' },
	// Paires texte/fond principales : nom libre + sélecteur.
	contrast: [
		{ name: 'titre', selector: '.section-title' },
		{ name: 'corps', selector: '.card-title' },
		{ name: 'muted', selector: '.card-parent' }
	],
	// Exemptions de troncature propres à l'écran (voir ci-dessous).
	truncate: { allow: ['.card-parent'] },
	// Exemptions de chevauchement propres à l'écran (facultatif, justifier ici).
	overlap: { ignore: ['.exemple'] }
}
```

**Exempter une troncature.** Une ellipse volontaire n'est pas un défaut de rendu, mais elle
doit être déclarée :

1. **Mécanisme canonique** : ajouter `data-allow-truncate` sur l'élément source (et sur son
   parent si le texte déborde de plusieurs niveaux). C'est la forme à privilégier pour un
   composant dont on maîtrise le markup.
2. **Échappatoire du harnais** : `rules.truncate.allow` liste des sélecteurs. À réserver aux
   éléments que la porte ne possède pas ou qu'un autre écran partage ; chaque entrée doit
   être justifiée en commentaire. Les exemptions ne doivent couvrir que des ellipses
   explicites (`text-overflow: ellipsis`), jamais un texte simplement coupé.

Les sélecteurs `column.blocks` et `contrast[].selector` ne doivent pas viser des éléments
masqués : les blocs invisibles (`visually-hidden`, `display:none`) sont ignorés, et une
paire de contraste sans cible visible alors que la page contient du texte constitue un
échec de configuration.

## Vues déclarées

`qa/visual/screens/login.mjs` déclare l'écran `login` (actif) :

| Vue | Taille | État |
|---|---|---|
| `initial-390x844` | 390 × 844 | au repos |
| `initial-1440x900` | 1440 × 900 | au repos |
| `initial-1920x1080` | 1920 × 1080 | au repos |
| `chargement-1440x900` | 1440 × 900 | authentification tenue ouverte |
| `vide-1440x900` | 1440 × 900 | soumission à champs vides |
| `erreur-390x844` | 390 × 844 | mauvais mot de passe (401 réel) |
| `erreur-1440x900` | 1440 × 900 | mauvais mot de passe (401 réel) |
| `focus-clavier-1440x900` | 1440 × 900 | `Tab` jusqu'au champ mot de passe |

`qa/visual/screens/home.mjs` déclare l'écran `home` (actif, #19 mergée en #104). Chaque vue
se connecte par le vrai formulaire au compte **`user`** provisionné : il porte les états
reprise / vu / favori, donc les sections « Continuer de regarder » et « À suivre » sont
réellement exercées (le compte admin n'a pas d'historique et les laisserait vides).

**Les images sont synthétiques** (#109). Le conteneur de rendu intercepte toute requête
`**/Items/*/Images/**` et répond un **SVG déterministe par id d'item** : teinte dérivée du
hash de l'id, titre court, même générateur que l'e2e de la grille
(`tests/e2e/media-grid.ts`). Aucune requête d'image réelle n'atteint le serveur, donc le
rendu ne dépend ni de l'affiche provisionnée, ni du tag, ni de l'image extraite d'une vidéo
au scan. Conséquence : **modifier une affiche de `qa/fixtures/artwork` ne change aucune
baseline** ; une vue `home` ne bouge que si notre UI change. C'est ce qui rend les baselines
indépendantes des données de fixture.

| Vue | Taille | État |
|---|---|---|
| `initial-390x844` | 390 × 844 | sections chargées |
| `initial-1440x900` | 1440 × 900 | sections chargées |
| `initial-1920x1080` | 1920 × 1080 | sections chargées |
| `chargement-1440x900` | 1440 × 900 | squelette (`UserViews` tenu 3 s) |
| `vide-1440x900` | 1440 × 900 | aucune bibliothèque (`UserViews` vide) |
| `erreur-390x844` | 390 × 844 | une section en erreur (500 réel intercepté) |
| `erreur-1440x900` | 1440 × 900 | une section en erreur (500 réel intercepté) |
| `focus-clavier-1440x900` | 1440 × 900 | `Tab` jusqu'à la première carte |

Les deux écrans sont actifs ; `--list` affiche leur statut et leurs vues. Un écran déclaré
`pending` (contrat du registre, comme le harnais de parité) sort en **code 2** avec sa
raison : il n'est jamais compté vert par omission.

Ajouter un écran :

1. créer `screens/<id>.mjs` avec `{ id, title, status, before?, open, states, views,
   masks?, expectedConsole?, rules }` — `rules` est **obligatoire** (voir « Règles
   mécaniques » : `column`, `contrast`, `truncate.allow` optionnel) ;
2. l'importer et l'enregistrer dans **`screens/index.mjs`** (c'est l'entrée qui rend
   l'écran visible du registre) ;
3. lancer **un run de génération** (`--update-baselines --reason "…"`) : sans baseline
   versionnée, le run suivant échoue avec le chemin exact à produire.

## Seuils de diff

Valeurs dans `qa/visual/config.mjs` (`DIFF`) :

- **delta par canal ≤ 12/255 (3,4 %)** : absorbe les dernières quantifications PNG/AA, sans
  masquer un déplacement ;
- **pixels modifiés ≤ 0,05 %** de la vue, avec un **plancher de 4 pixels** : un changement
  de bordure d'un pixel reste détecté, une marge déplacée de 4 px fait échouer la vue.

Les zones dynamiques se masquent par sélecteur dans `screen.masks[state]` : le masque pose
`visibility: hidden` (la géométrie est conservée) **avant** la capture, donc baseline et
actuel sont masqués de la même façon. `login` n'en a aucune aujourd'hui (nom de serveur fixé
par le provisioning, pas d'horloge ni de compteur).

En cas d'échec, le run **imprime sur stdout** une ligne par vue fautive — `écran/vue`,
verdict, pixels modifiés, ratio et chemin du diff — puis un récapitulatif
(`N/M vue(s) en échec`). Le diagnostic se fait donc dans le log CI, sans télécharger
l'artefact ; le rapport HTML reste disponible pour la revue visuelle.

Deux runs consécutifs sans changement produisent un diff de **0 pixel** : le rendu tourne
dans le même conteneur, les animations/transitions sont figées, le curseur est masqué et
les polices sont attendues (`document.fonts.ready`) avant la capture. C'est vérifié dans la
PR (#82).

## Mettre à jour une baseline

Une baseline ne change **que** si le rendu voulu change. La procédure est volontairement
explicite et signée :

```sh
# 1. Regarder le rapport du run en échec : qa/visual/report/index.html
#    (baseline / actuel / diff). Un échec inattendu se corrige dans le code, pas ici.
# 2. Si le changement est voulu, régénérer avec une justification :
node qa/visual/run.mjs --host thomo@10.50.20.12 \
  --update-baselines --reason "login : espacement du panneau passe à 8 px (DESIGN §3)"
# 3. Vérifier que la raison apparaît dans qa/visual/report/index.html,
#    relire les nouvelles images, puis commiter baselines + code ensemble.
```

`--update-baselines` sans `--reason` échoue. **Aucune baseline ne se met à jour sans
`--reason`**, et un run de mise à jour qui laisse une vue invalide (HTML, console) **n'écrit
aucune baseline** (« baselines NON mises à jour » dans la sortie). Le relecteur exige la
raison dans le corps de PR : « la baseline a changé » sans justification est un refus.

## Preuves négatives (rejouées à chaque évolution de la porte)

**Diff — une marge de 4 px doit faire échouer la comparaison :**

```sh
# changer un espacement de 4 px dans src/lib/login/LoginPage.svelte
node qa/visual/run.mjs --host thomo@10.50.20.12 --view initial-1440x900
# → ÉCHEC, « DIFF HORS SEUIL », pourcentage et diff visuel dans le rapport
# restaurer, relancer → PASS, diff 0 %
```

**html-validate — un `<div>` dans un `<p>` doit faire échouer :**

```sh
# Le compilateur Svelte refuse lui-même cette imbrication : on mute donc le DOM
# rendu dans Chromium, après la capture (le diff reste à 0, seul le HTML échoue).
node qa/visual/run.mjs --host thomo@10.50.20.12 --view initial-1440x900 \
  --selftest-invalid-dom
# → ÉCHEC « HTML INVALIDE », règle element-permitted-content listée
node qa/visual/run.mjs --host thomo@10.50.20.12 --view initial-1440x900
# → PASS, diff 0 %
```

**Règles mécaniques — sept mutations, une par règle.** Chaque mode applique sa mutation
**après** la capture et après l'écriture du DOM : le diff pixel reste à 0 et seule la règle
visée passe au rouge. Un mode qui ne fait échouer aucune vue sort en échec explicite
(« preuve négative SANS ÉCHEC »), une preuve ne peut donc pas devenir silencieusement vide.

```sh
# 1. colonne : marge décalée de 8 px sur le premier bloc
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule column
# → login/initial-1440x900 — colonne — attendu 529px (bord gauche du header) / constaté 537px (h1…)
#   diff 0/1296000 px — ÉCHEC attendu

# 2. troncature : white-space: nowrap sur un titre long
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule truncate
# → login/initial-1440x900 — troncature — attendu scrollWidth ≤ clientWidth + 1 / constaté 5078 > 383 (h1…)
#   diff 0/1296000 px — ÉCHEC attendu

# 3. débordement : élément de 120 % de largeur
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule overflow
# → login/initial-1440x900 — débordement — attendu scrollWidth ≤ 1440px / constaté 1728px
#   diff 0/1296000 px — ÉCHEC attendu

# 4. focus : outline: none sur tous les éléments
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule focus
# → login/initial-1440x900 — focus — attendu outline non nul sur « a.skip-link » / constaté outline: none 3px rgb(255, 255, 255)
#   diff 0/1296000 px — ÉCHEC attendu

# 5. contraste : gris trop clair sur fond clair (2,13:1)
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule contrast
# → login/initial-1440x900 — contraste — attendu ratio ≥ 4,5:1 (titre : h1…) / constaté 2.13:1 (#9a9a9a sur #e0e0e0)
#   diff 0/1296000 px — ÉCHEC attendu

# 6. chevauchement : deux boutons superposés de 8 px
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule overlap
# → login/initial-1440x900 — chevauchement — attendu aucun chevauchement > 1px entre éléments interactifs/badges / constaté 8px × 30px entre button et button
#   diff 0/1296000 px — ÉCHEC attendu

# 7. alignement en-tête : en-tête décalé de 20 px de ses valeurs
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build \
  --screen login --view initial-1440x900 --selftest-rule header-align
# → login/initial-1440x900 — alignement en-tête — attendu bord gauche du texte de « Taille » aligné sur les valeurs (±2 px) / constaté décalage 20px (th.probe-header vs td.probe-value)
#   diff 0/1296000 px — ÉCHEC attendu

# Retour au vert : sans mutation, les 16 vues repassent à 0 pixel et 7/7 règles.
node qa/visual/run.mjs --host thomo@10.50.20.12 --skip-build
# → PASS, 16/16 vues, diff 0 %
```

## Porte CI — appliquée en revue

`.github/workflows/visual.yml` tourne sur les PR qui touchent `src/**`, `static/**`,
`qa/visual/**` (et les fichiers QA dont dépend le rendu), en `pull_request` et
`workflow_dispatch`. Le runner GitHub a Docker : le navigateur et le serveur tournent en
local, l'image Playwright est téléchargée puis réutilisée. Le rapport et les diff sont
publiés en artefact (`visual-report`).

**Le check `visual (captures + HTML + diff)` échoue la PR, mais n'est pas un merge-blocker
GitHub dans ce dépôt** : rendre un check requis passe par la protection de branche, qui
n'est pas disponible ici (dépôt **public sans GitHub Pro**). La porte est donc **appliquée
en revue** : un check rouge ou une absence de captures pour un écran livré bloque le merge
humain, même si l'interface GitHub laisse le bouton actif. Cette limite est assumée, pas
contournée.

## Limites

- **Écrans** : `login` et `home` sont actifs et couverts aux trois breakpoints + états.
- **Règles `chevauchement` / `alignement en-tête`** : la première ne compare que le
  vocabulaire déclaré (interactifs + badges/chips) ; la seconde ne lit que les tables
  sémantiques. Une grille en `div` sans rôle ARIA (liste des journaux) n'est pas couverte
  tant qu'elle n'expose pas `role=table`/`grid` et `role=columnheader`.
- **États** : `chargement` tient la vraie requête d'authentification (login) ou `UserViews`
  (home) ouverte 3 s ; ce n'est pas une mesure de performance, seulement une capture de
  l'état occupé.
- **Connexion authentifiée** : `home` se connecte par le vrai formulaire au compte admin
  provisionné ; le jeton est masqué dans les DOM archivés (`api_key=<masked>`) avant
  écriture, comme la trace de parité.
- **Diff pixel** : sensible au déplacement global (voulu), aveugle à un changement de
  sémantique invisible (un `aria-label` faux sans impact visuel) — couvert par
  `html-validate`, axe et les tests unitaires, pas par l'image.
- **Premier run** : téléchargement de l'image Playwright (~2 Go) + fixtures (~77 s). Les
  runs suivants tiennent sous 2 min sur l'hôte QA.
