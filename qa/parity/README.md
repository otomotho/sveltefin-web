# Parité dual-run — même scénario, deux clients, un serveur

Preuve de parité de l'ADR-0003 : un scénario est joué **deux fois** — d'abord sur
`jellyfin-web` (référence figée), puis sur notre build Sveltefin — contre **le même**
serveur Jellyfin jetable. Le harnais compare la séquence d'appels API et un état DOM
stable, et écrit un rapport avec les captures.

```text
                ┌──────────────────────────────┐
                │ jellyfin 12.4 (un conteneur) │  ← même base, mêmes comptes
                └──────────────┬───────────────┘
                     proxy API │ (réseau Compose, aucune requête externe)
          ┌───────────────────┴───────────────────┐
   ┌──────┴───────┐                       ┌───────┴───────┐
   │ :80 reference│  /web/ = jellyfin-web │ :80 sveltefin │  /web/ = notre build
   └──────────────┘                       └───────────────┘
                     Playwright (harnais, local)
```

Chaque client est servi par **son propre nginx statique** sous `/web/` ; ce nginx
proxifie tout le reste vers `jellyfin:8096`. Les deux clients parlent donc à la même
origine que leur API (pas de CORS) et au même serveur applicatif.

## Commandes

Prérequis :

- Node ≥ 22 et dépendances installées (`bun install` ou `npm install`) ;
- Playwright Chromium (`npx playwright install chromium`) ;
- Docker : local (runner GitHub, poste de travail) **ou** sur l'hôte QA via SSH.

Depuis le Mac, sans Docker (hôte `thomo@10.50.20.12`) :

```sh
node qa/parity/run.mjs --scenario login --host thomo@10.50.20.12
```

Docker local (CI, ou poste avec Docker) :

```sh
node qa/parity/run.mjs --scenario login
```

Options utiles :

| Option                | Effet                                                                            |
| --------------------- | -------------------------------------------------------------------------------- |
| `--list`              | liste les scénarios et leur statut (`active` / `pending`)                        |
| `--scenario <id>`     | scénario à jouer (défaut : `login`) ; un `pending` sort en code 2 avec la raison |
| `--host <user@hôte>`  | Docker via SSH (défaut : `$PARITY_HOST`/`$DROPIN_HOST`, sinon local)             |
| `--skip-build`        | réutilise `build/` au lieu de relancer `npm run build`                           |
| `--skip-fixtures`     | ne régénère pas la médiathèque (cache présent)                                   |
| `--media-cache <dir>` | cache des fixtures sur l'hôte (défaut : `~/.cache/sveltefin-parity/media`)       |
| `--ids <chemin>`      | fichier `ids.json` écrit par le provisioning (défaut : `qa/ids.json`)            |
| `--keep-work`         | conserve stack et fichiers de travail (debug ; le contrôle zéro résidu échouera) |

Ce que fait un run :

1. `npm run build` (sauf `--skip-build`) ;
2. construit l'image de la référence **si elle manque** (`sveltefin-parity-reference:<commit court>`,
   commit lu depuis `version.json`) ;
3. démarre `jellyfin` + les deux statiques (`docker compose up -d --wait`), ports éphémères en loopback ;
4. provisionne le serveur à froid avec `qa/provision.mjs` et écrit `qa/ids.json` ;
5. joue le scénario sur la référence puis sur Sveltefin, dans deux viewports (1440×900, 390×844) ;
6. compare, écrit `qa/parity/artifacts/<run>/report.md` et `report.json` ;
7. `docker compose down -v --remove-orphans`, supprime le répertoire de travail et vérifie
   qu'il ne reste **aucun** conteneur, volume, réseau ni répertoire.

Le harnais sort en **code ≠ 0** au premier écart de comparaison, si `qa/ids.json` est absent
ou invalide après le provisioning, si le serveur ne devient pas `Healthy`, ou s'il reste un
résidu. Les erreurs sont écrites dans `report.md` (section `Erreur`) et dans les logs du run.

Le workflow `.github/workflows/parity.yml` est **`workflow_dispatch` uniquement** : GitHub
exige le fichier sur la branche par défaut pour exposer le bouton « Run workflow ». Il devient
donc déclenchable depuis l'onglet Actions après le merge sur `main` ; il joue `login` puis
`home` et publie les deux rapports.

## Durées mesurées (2026-12-02, hôte `docker-hosts`)

| Étape                                                                              | Mesure                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Build de la référence (`jellyfin-web@<commit version.json>`, `npm ci` + webpack)   | **204 s** — une seule fois, image en cache ensuite                  |
| Génération des fixtures ffmpeg                                                     | **77 s** — une seule fois, cache `~/.cache/sveltefin-parity/media`  |
| Build Sveltefin                                                                    | 3–4 s                                                               |
| Démarrage serveur (Jellyfin `Healthy` + statiques)                                 | **24 s**                                                            |
| Provisionnement à froid (wizard, 5 bibliothèques, scan 17 items, 3 comptes, états) | **37–42 s**                                                         |
| Playwright (2 clients × 2 viewports, captures incluses)                            | **24–31 s** (`login` 24 s, `home` 31 s avec l’attente des sections) |
| Arrêt + nettoyage + contrôle zéro résidu                                           | **5–6 s**                                                           |
| **Run complet à chaud**                                                            | **~1 min 35 s à 1 min 50 s** (94 à 107 s selon le scénario)         |

La cible « smoke < 3 min » est tenue même au premier run qui génère les fixtures
(94 s + 77 s ≈ 2 min 51 s). Seule la construction de l'image de la référence (~204 s)
est hors cible, comme prévu par l'issue.

## Ce qui est comparé

### Trace API

Chaque requête HTTP sortante du navigateur vers son origine est enregistrée :
méthode, chemin, query assainie, statut. **Ni corps, ni en-têtes, ni jeton** ne sont
conservés. Les assets (`/web/**`, `.js`, `.css`, images, médias) sont ignorés : ce ne sont
pas des appels API.

Le scénario déclare la séquence comparable dans `api.sequence` :

```js
sequence: [
  { label: 'AuthenticateByName', method: 'POST', path: '/Users/AuthenticateByName' },
  { label: 'current user', method: 'GET', path: /^\/Users\/(?:Me|[0-9a-fA-F-]{32,36})$/ }
],
ordered: true,   // ordre strict
dedupe: true,    // doublons fusionnés (tolérance explicite)
query: 'ignore', // 'ignore' | 'keys' | 'exact'
status: true     // le statut HTTP fait partie de la clé
```

Pourquoi ces tolérances pour `login` :

- **alias** : la référence restaure la session via `GET /Users/{id}` (apiclient
  historique), Sveltefin via `GET /Users/Me` — même appel sémantique. Les chemins réels
  restent visibles dans `report.json` ;
- **doublons fusionnés** : l'accueil de la référence interroge l'utilisateur courant
  plusieurs fois. Le scénario `login` prouve « authentifier une fois, restaurer une fois » ;
  l'accueil complet sera comparé par le scénario `home` (M2). Un appel **absent** échoue.
- **query ignorée** : les deux appels comparés n'en portent pas ; les query de l'accueil
  sont comparées par `home`.

Pour `home` :

```js
sequence: [
  { label: 'Views', method: 'GET', path: '/UserViews' },
  { label: 'Resume', method: 'GET', path: '/UserItems/Resume' },
  { label: 'NextUp', method: 'GET', path: '/Shows/NextUp' },
  { label: 'Latest', method: 'GET', path: '/Items/Latest' }
],
ordered: true,
dedupe: true,
query: 'exact',
status: true,
masks: ['\\d{4}-\\d{2}-\\d{2}']
```

- **query exactes** : les 3 `Resume` (Video, Audio, Book) et les 5 `Latest` (une par vue,
  `limit` 30 pour Music) sont comparés individuellement, query comprise. Un paramètre
  manquant, un ordre différent ou un appel en trop échoue ;
- **doublons fusionnés** : le harnais recharge la page après la capture pour prouver la
  session ; les mêmes appels de sections repartent à l'identique. `dedupe` fusionne ces
  répétitions de rechargement sans masquer un appel absent ni une query différente ;
- **`nextUpDateCutoff` masqué** : la valeur est dérivée de l'horloge du navigateur
  (« aujourd'hui − maxDays »). Le masque évite un faux échec au passage de minuit ; la
  forme de la date est vérifiée par le reste de la query exacte ;
- **périmètre** : seuls les endpoints de contenu sont comparés. Bootstrap, session,
  QuickConnect, SyncPlay et `Playback/BitrateTest` appartiennent à `login` ou à la coquille ;
  `GET /Users/{id}` n'est pas non plus dans `home`. Aucun alias de chemin n'est utilisé ici :
  les deux clients appellent `/UserViews`.

Un écart est rendu lisible ainsi (sortie réelle d'un test négatif) :

```text
[parity] desktop-1440x900 DOM {"phase":"before","id":"username-label",
  "expected":"Utilisateur","actual":"Utilisateurs"}
```

### État DOM stable

Seules les sondes déclarées sont extraites : titre du formulaire, libellés associés aux
champs, texte du bouton, hash après connexion. Le markup brut et les valeurs saisies ne
sont jamais enregistrés. Les zones dynamiques seraient masquées par `masks` (regex →
`<masked>`), appliquées aux textes DOM et aux chemins/query de la trace.

Les extractions disponibles sont `text`, `label`, `value`, `attribute`, `title`, `url`,
`texts` (liste des textes d'un sélecteur) et `count` (nombre d'éléments). `home` s'en sert
pour comparer, sur les **sections visibles uniquement** :

- la liste ordonnée des titres de sections (dont le libellé de tri « ajouts récents ») ;
- le nombre de cartes par section (5 bibliothèques, puis 1/2/1/1/1 pour Books, Movies,
  Music, Photos, Shows avec les fixtures) ;
- la présence des liens de carte (11 ancres `#/…` au total).

La référence laisse dans le DOM des sections vides avec le titre masqué (`:not(.hide)`
les écarte) ; Sveltefin ne rend pas les sections vides. Le résultat visible est identique
et c'est ce qui est comparé. L'administrateur QA n'a aucune reprise en cours : les sections
Resume/NextUp sont donc vides et masquées des deux côtés, mais leurs appels API restent
comparés.

Les captures `before`/`after` (1440×900, 390×844) sont des **artefacts de preuve** : elles
ne sont pas comparées pixel par pixel tant que les écrans Sveltefin n'ont pas le rendu de
la référence (M1/M2). Le comparateur porte sur la trace API et le DOM stable.

### Réseau externe

Le harnais **interdit** toute sortie réseau : un routeur Playwright annule toute requête
qui ne vise pas l'origine du client, et Chromium est lancé avec
`--host-resolver-rules=MAP * 0.0.0.0, EXCLUDE 127.0.0.1`. La référence demande le SDK
Google Cast (`https://www.gstatic.com/...`) : la requête est bloquée et listée dans le
rapport. Aucune requête externe ne quitte la machine.

## Scénarios

`qa/parity/scenarios/index.mjs` est le registre :

| Scénario | Statut     | Rôle                                                                                             |
| -------- | ---------- | ------------------------------------------------------------------------------------------------ |
| `login`  | **active** | formulaire (mêmes champs/labels), connexion admin, accueil, session persistée après rechargement |
| `home`   | **active** | accueil : titres/cartes des sections visibles, `Views` + `Resume` ×3 + `NextUp` + `Latest` ×5    |

Un scénario `pending` est déclaré pour ne pas être silencieusement absent : `--list` l'affiche,
le lancer explicitement sort en **code 2** avec sa raison, et un futur `--all` devra le sauter
explicitement (pas d'échec muet).

Pour ajouter un scénario :

1. créez `qa/parity/scenarios/<id>.mjs` avec la forme de `login.mjs` :
   `id`, `title`, `status`, `api`, `masks`, `dom` (sondes par phase), `probes` (ce qui est
   comparé), `drivers.reference` / `drivers.sveltefin` (`homeReady`, `locators` sémantiques,
   `reachLogin`) ;
2. déclarez les sondes DOM avec un sélecteur **par client** ;
3. enregistrez l'import dans `scenarios/index.mjs` ;
4. vérifiez d'abord le test négatif (un libellé changé doit faire échouer le comparateur).

Les seules divergences par client sont confinées au `driver` : aujourd'hui la référence
affiche d'abord le sélecteur d'utilisateurs publics, Sveltefin démarre sur sa garde
« connexion requise ». La saisie, la soumission et l'attente de l'accueil sont communes.

## Gate routes (issue #77)

Le runner de scénarios joue un parcours ; `qa/parity/routes.mjs` joue **la matrice**
`parity/routes.json` (68 routes = 65 écrans + 3 auxiliaires) sur les deux clients,
contre le même serveur jetable.

```sh
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group public
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group user
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group admin
```

Les trois lots écrivent et fusionnent `parity/routes-results.json` (un lot à la fois
pour rester sous 10 min par commande). `--results <chemin>` écrit ailleurs, ce que la
CI utilise pour comparer sans toucher la baseline ; `--only`, `--state` et
`--skip-build` restreignent un run.

Chaque cas route × état (`chargé` partout, `vide` sur les écrans de contenu) est capturé
aux deux clients (1440×900) et comparé sur :

- la présence d'un titre et d'un titre commun (sous-chaîne tolérée) ;
- la présence du contenu principal et d'actions (pas leur nombre) ;
- l'absence d'écran blanc et d'erreur console/page/requête (hors bruit déclaré :
  SDK Cast bloqué, favicon, `ERR_CONNECTION_REFUSED` du `PublishedServerUrl`) ;
- l'absence de placeholder côté Sveltefin.

Le texte exact, le pixel, la mise en page et le nombre d'éléments ne sont pas comparés :
la porte visuelle et les scénarios `login`/`home` couvrent le rendu et la trace API.
Les divergences et non-jouables sont listés dans `parity/routes-report.md` et justifiés
dans `docs/adr/0015-routes-gate-divergences.md`.

Avant de jouer la matrice, le run provisionne **Live TV** avec le helper partagé
`qa/lib/livetv.mjs` : tuner M3U et guide XMLTV montés sur `/livetv` dans le conteneur,
puis attente bornée de `GET /LiveTv/Channels` et `GET /LiveTv/Programs` non vides. Les
cinq routes Live TV sont ainsi jouées pour de vrai (trois passent ; `guide` et `livetv`
divergent sur le titre, voir l'ADR). L'état serveur est mesuré sur
`GET /System/Configuration/livetv` — pas sur `/LiveTv/Info`, qui n'expose ni tuners ni
fournisseurs de guide.

Le rapport est rendu par `node scripts/routes-report.mjs` ; `--check` échoue si une route
manque ou si le rapport est périmé (job `parity` de `ci.yml`, gate de `release.yml`).
`--compare-results <fichier>` échoue en plus si une route régresse par rapport aux
résultats committés ; c'est l'étape finale du job `routes` de `parity.yml`.

Le nginx du harnais proxifie explicitement `/web/ConfigurationPages` vers Jellyfin : ce
n'est pas un fichier du client, et sans lui la référence plante tout son layout admin
(`pagesInfo.map is not a function`). Le même fichier est monté pour la référence et
pour Sveltefin, donc un changement de proxy ne demande pas de reconstruire l'image.

## Artefacts

```text
qa/parity/artifacts/<run>/
  report.md              # verdict, séquences, diff, DOM, captures, durées, nettoyage
  report.json            # mêmes données + traces complètes (assainies)
  screenshots/           # <client>-<viewport>-{before,after,failure}.png
  logs/                  # compose up/down, provision, build référence, fixtures
```

`qa/ids.json` contient les identifiants de test et des UUID réels : il est **gitignoré**,
n'est jamais copié dans les artefacts, et le rapport ne contient ni mot de passe ni jeton.
Le provisioning écrase `qa/ids.json` à chaque run (le serveur est neuf à chaque fois).

## Tests du comparateur

Le comparateur a ses propres tests (zéro dépendance) :

```sh
node --test qa/parity/lib/compare.selftest.mjs
```

Ils couvrent l'alias `/Users/Me` vs `/Users/{id}`, l'appel manquant, le statut différent,
la tolérance d'ordre, les masques de timestamps et la sonde absente.

## Preuve que le comparateur discrimine

Test négatif documenté (à refaire pour toute évolution du comparateur) :

```sh
cp src/strings/fr.json /tmp/fr.json.orig
# renommer le libellé « Utilisateur » en « Utilisateurs »
node qa/parity/run.mjs --scenario login --host thomo@10.50.20.12 --skip-fixtures
# → ÉCHEC, diff username-label attendu « Utilisateur » / obtenu « Utilisateurs »
cp /tmp/fr.json.orig src/strings/fr.json
node qa/parity/run.mjs --scenario login --host thomo@10.50.20.12 --skip-fixtures
# → PASS
```

Le même mécanisme couvre l'API : si un client cesse d'appeler `AuthenticateByName` ou de
restaurer l'utilisateur, la longueur de séquence diffère et le diff affiche `null` côté
manquant.

Pour `home`, le test négatif injecte un écart d'ordre de sections côté Sveltefin :

```sh
cp src/lib/prefs/keys.ts /tmp/keys.ts.orig
# échanger 'resume' et 'resumeaudio' dans DEFAULT_HOME_SECTIONS
node qa/parity/run.mjs --scenario home --host thomo@10.50.20.12 --skip-fixtures
# → ÉCHEC, diff section-titles + ordre des appels Resume
cp /tmp/keys.ts.orig src/lib/prefs/keys.ts
node qa/parity/run.mjs --scenario home --host thomo@10.50.20.12 --skip-fixtures
# → PASS
```

Avec l'administrateur QA, `resume` et `resumeaudio` sont vides : l'inversion ne change pas
les titres visibles, mais elle change l'**ordre des appels API** (`mediaTypes=Audio` avant
`Video`), ce que la séquence stricte détecte. Pour un écart DOM visible, renommer un titre
(`src/strings/fr.json`, clé `LatestFromLibrary`) fait échouer `section-titles` et le libellé
de section correspondant.

## Limites connues

- **Écrans** : les captures after restent des preuves visuelles, pas encore une comparaison
  pixel par pixel. `home` compare en revanche la trace API et un DOM stable (titres,
  nombre de cartes, liens) depuis #108.
- **Sections vides** : l'administrateur QA n'a pas de reprise en cours ; les sections
  Resume/NextUp sont vides et masquées des deux côtés. Leur rendu avec des éléments sera
  couvert en jouant un scénario sur le compte `user` (états de reprise provisionnés).
- **Comparaison DOM volontairement étroite** : uniquement les sondes déclarées. Un
  sélecteur cassé donne `missing: true` et échoue, jamais un silence.
- **Alias et doublons** : déclarés dans le scénario et affichés dans les tolérances du
  rapport. Ils ne masquent pas un appel manquant, seulement la forme exacte du chemin et
  les répétitions de l'accueil.
- **Référence construite depuis GitHub** : le premier build nécessite le réseau. L'image
  est ensuite réutilisée telle quelle (tag = commit). Pour forcer une reconstruction :
  `docker image rm sveltefin-parity-reference:<commit court>` (valeur de
  `version.json`).
- **Live TV : API et écrans d'administration seulement** (tuner M3U + guide XMLTV
  factices, aucun flux vidéo) et médias synthétiques : voir `qa/README.md`. La
  lecture d'une chaîne et le lecteur vidéo en direct ne sont pas couverts.
