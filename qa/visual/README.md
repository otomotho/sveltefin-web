# Porte visuelle — captures, DOM valide, baseline et diff borné

La revue visuelle était une checklist humaine : « les captures existent, elles ont l'air
bien ». Cette porte la rend **reproductible et bloquante**. Elle rend notre build (jamais la
référence) contre un serveur Jellyfin jetable, capture chaque écran déclaré, valide le DOM
**rendu**, compare aux baselines versionnées et écrit un rapport consultable.

```text
qa/visual/
  run.mjs                 # orchestrateur (build, stack, rendu, validation, rapport)
  screens/                # registre : login (active), home (active)
  container/render.mjs    # Playwright + diff, exécuté DANS l'image épinglée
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
| `--keep-work` | garde la stack et les fichiers de travail (debug, non propre) |

Ce que fait un run :

1. `npm run build` (sauf `--skip-build`) ;
2. démarre `jellyfin` + notre `sveltefin` (nginx statique) via les fichiers Compose de la
   parité ; aucune image de référence n'est construite ;
3. provisionne le serveur à froid (`qa/provision.mjs`) et récupère les identifiants de test ;
4. lance `render.mjs` dans l'image Playwright épinglée : captures, DOM, comparaison ; les
   images d'items sont synthétiques (SVG par id) et ne touchent jamais le serveur ;
5. valide chaque DOM avec `html-validate` (même configuration que `tests/helpers/html.ts`) ;
6. écrit `qa/visual/report/index.html` (baseline / actuel / diff + verdicts) et imprime sur
   stdout la ligne de chaque vue en échec ;
7. `docker compose down -v`, supprime le workdir et vérifie **zéro résidu** (conteneurs,
   volumes, réseaux, répertoire).

Le run sort en code ≠ 0 si : une baseline manque, le diff dépasse le seuil, `html-validate`
signale une erreur, une erreur console inattendue apparaît, ou un résidu subsiste.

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
   masks?, expectedConsole? }` ;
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
