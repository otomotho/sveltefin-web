# Drop-in `/web` — preuve Jellyfin et Ferrofin

Le build statique (`build/`) doit fonctionner **tel quel** quand il remplace le client
web d'une image Jellyfin ou Ferrofin, sans serveur de dev et sans préfixe absolu.

`run.sh` construit le build, le monte en lecture seule sur `/web` dans deux conteneurs
épinglés (tag **et** digest), attend qu'ils soient prêts, puis vérifie le contrat HTTP.
Le script a **deux modes**, choisis par `DROPIN_HOST` :

| `DROPIN_HOST` | Mode | Usage |
|---|---|---|
| vide (défaut) | Docker **local** | GitHub Actions (le runner a Docker), tout poste avec Docker |
| `thomo@10.50.20.12` | Docker **via SSH** | Mac sans Docker (hôte QA `docker-hosts`) |

Dans les deux cas le build reste local ; seul l'hôte Docker change.

Le build embarque aussi les deux fichiers que le serveur fournissait dans son propre
`/web` et qui disparaissent quand on remplace le dossier :

| Fichier | Source | Contenu |
|---|---|---|
| `config.json` | `static/config.json` | schéma runtime de la référence : `includeCorsCredentials: false`, `multiserver: false`, thèmes `dark`/`light` seulement, `menuLinks`/`servers`/`plugins` vides |
| `manifest.json` | `static/manifest.json` | PWA : nom, `start_url` relative (`./`), `display: standalone`, `theme_color`, icône `favicon.svg` |

`src/app.html` référence le manifest en chemin relatif (`href="manifest.json"`).

## Images épinglées

| Serveur | Image | Version | Digest |
|---|---|---|---|
| Jellyfin | `jellyfin/jellyfin:12.4.20261026-211555` | build 12.4 du 2026-10-26 | `sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771` |
| Ferrofin | `ghcr.io/mangoleaf/ferrofin:v1.5.3` | **v1.5.3**, dernier stable au 2026-12-02 | `sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135` |

Le digest Ferrofin est celui de l'index multi-arch (le manifeste `linux/amd64` est
`sha256:88616bb7f01a6e0f2a08a911c395089fa163249e17c37df11e65a7a7ef2a6776`). Pour
revérifier le dernier stable et le digest :

```sh
gh api repos/mangoleaf/ferrofin/releases \
  --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name' | head -1
docker buildx imagetools inspect ghcr.io/mangoleaf/ferrofin:v1.5.3
```

Le tag est épinglé **avec** son digest : même si l'image est reconstruite, la cible de
preuve ne bouge pas.

## Prérequis

- Node ≥ 22 (Node 24 en CI) et les dépendances installées dans le worktree
  (`npm install` ou `bun install`) ;
- **mode local** : Docker 27+ et `python3` sur la machine qui lance le script ;
- **mode SSH** : clé SSH sans mot de passe vers l'hôte Docker (`thomo@10.50.20.12`),
  Docker 27+ et `python3` sur cet hôte.

Les images sont téléchargées si absentes.

## Commande

Docker local (CI, ou poste avec Docker) :

```sh
qa/dropin/run.sh
```

Depuis le Mac, sans Docker, via l'hôte QA :

```sh
DROPIN_HOST=thomo@10.50.20.12 qa/dropin/run.sh
```

Variables utiles :

| Variable | Défaut | Rôle |
|---|---|---|
| `DROPIN_HOST` | *(vide)* | vide → Docker local ; `user@hôte` → Docker via SSH |
| `DROPIN_SKIP_BUILD` | `0` | `1` réutilise `build/` sans relancer `npm run build` (test négatif) |
| `DROPIN_REMOTE_DIR` | `/tmp/sveltefin-<run-id>` | répertoire de travail sur l'hôte Docker |

Le script sort en **code ≠ 0** au premier contrôle qui échoue. Le nettoyage est
systématique (trap `EXIT`) : conteneurs, volumes, réseaux et répertoire, puis vérification
qu'il ne reste rien (`docker ps/volume/network ls --filter label=sveltefin.dropin=…` et
`test ! -e <remote-dir>`), en local comme en SSH.

## Ce qui est vérifié

1. **Build local** : un seul `index.html`, aucun `href="/…"`, `src="/…"` ni `import("/…")`,
   toutes les références relatives (HTML + imports JS/CSS, y compris les chunks dynamiques)
   existent dans `build/`, et `config.json`/`manifest.json` sont présents, JSON valides et
   conformes au schéma attendu (thèmes `dark`/`light`, tableaux vides, `start_url` relative).
2. **Conteneurs** : config/cache/data jetables, `build/` monté sur `/web:ro`, port publié
   en loopback sur un port éphémère, `JELLYFIN_WEB_DIR=/web` ou `FERROFIN_WEB_DIR=/web`,
   exécution avec l'UID SSH pour que le nettoyage ne demande pas `sudo`. Attente de
   `/web/` **et** `/health` en 200 (120 s max).
3. **Shell applicatif** : `GET /web/` → 200, contient `__sveltekit` et le fallback
   `_app/immutable/entry/start…`, sans chemin absolu ; `GET /web` redirige vers `/web/`.
4. **Assets** : chaque fichier de `build/` (18 fichiers, dont 14 sous `_app/`) répond 200
   sous `/web/…` — JS, CSS, favicon, `version.json`, `config.json`, `manifest.json`.
5. **Config runtime et PWA** : `GET /web/config.json` et `GET /web/manifest.json` → 200,
   JSON revalidé **dans le conteneur** (clés présentes, valeurs attendues, aucune fausse
   config).
6. **Page de configuration serveur** : `GET /web/configurationpage?name=AudioDb` → 200 et
   HTML de page de plugin (la page intégrée existe dans les deux images). Un nom inconnu
   doit renvoyer **404 généré par le serveur** et non le fallback SPA, sinon le script
   échoue.
7. **Zéro résidu** après le run.

`AudioDb` est un plugin intégré aux deux images ; avec un nom inexistant les deux serveurs
renvoient volontairement 404 (documenté côté Jellyfin). Le test positif utilise donc une
page réellement présente, et le test négatif vérifie que ce 404 ne vient pas de notre SPA.

## Sortie mesurée (2026-12-02)

```text
== jellyfin
PASS jellyfin  port 32781 démarrage 16s  18 fichiers (14 _app)  configurationpage AudioDb  config+manifest OK  total 17s

== ferrofin
PASS ferrofin  port 32782 démarrage  2s  18 fichiers (14 _app)  configurationpage AudioDb  config+manifest OK  total 3s

Nettoyage: 0 conteneur, 0 volume, 0 réseau, 0 répertoire
```

Jellyfin à froid prend 15 à 18 s (migrations SQLite + démarrage Kestrel) ; Ferrofin ~3 s.
Les ports sont éphémères et ne quittent pas le loopback de l'hôte.

## Test négatif (le script doit échouer)

Depuis un poste avec Docker (`qa/dropin/run.sh`) ou depuis le Mac
(`DROPIN_HOST=thomo@10.50.20.12 qa/dropin/run.sh`, à répéter ci-dessous).

```sh
npm run build
asset=$(find build/_app/immutable/entry -name 'start.*.js' | head -1)
mv "$asset" /tmp/start.bak
DROPIN_SKIP_BUILD=1 qa/dropin/run.sh; echo "exit=$?"
mv /tmp/start.bak "$asset"
```

Attendu : `exit=1`, avec la liste des références cassées (`index.html → _app/immutable/…`),
puis le nettoyage. Le crawl couvre aussi les chunks qui ne sont référencés que par la table
`__vite__mapDeps` ou par un import JS.

Fichier de contrat manquant — les deux cas doivent aussi sortir en `exit=1` :

```sh
npm run build
mv build/config.json /tmp/config.bak
DROPIN_SKIP_BUILD=1 qa/dropin/run.sh; echo "exit=$?"   # FAIL: config.json absent
mv /tmp/config.bak build/config.json

mv build/manifest.json /tmp/manifest.bak
DROPIN_SKIP_BUILD=1 qa/dropin/run.sh; echo "exit=$?"   # FAIL: manifest.json absent
mv /tmp/manifest.bak build/manifest.json
```

Un `plugins` non vide dans `config.json` est également refusé (`config.json: plugins doit
être vide`) : le harnais ne laisse pas passer une fausse config.

## Variante manuelle : volume monté

Jellyfin :

```sh
npm run build
mkdir -p /tmp/jellyfin-dropin-config /tmp/jellyfin-dropin-cache
chmod 777 /tmp/jellyfin-dropin-config /tmp/jellyfin-dropin-cache
docker run --rm -it \
  --user "$(id -u):$(id -g)" \
  -p 127.0.0.1:8096:8096 \
  -v "$PWD/build:/web:ro" \
  -v /tmp/jellyfin-dropin-config:/config \
  -v /tmp/jellyfin-dropin-cache:/cache \
  -e JELLYFIN_WEB_DIR=/web \
  jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
```

Ferrofin :

```sh
npm run build
mkdir -p /tmp/ferrofin-dropin-data
chmod 777 /tmp/ferrofin-dropin-data
docker run --rm -it \
  --user "$(id -u):$(id -g)" \
  -p 127.0.0.1:8096:8096 \
  -v "$PWD/build:/web:ro" \
  -v /tmp/ferrofin-dropin-data:/data \
  -e FERROFIN_WEB_DIR=/web \
  ghcr.io/mangoleaf/ferrofin:v1.5.3@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135
```

Ouvrir `http://127.0.0.1:8096/web`. `/web` sans slash redirige vers `/web/`.

## Variante « copie dans l'image »

Le même contrat vaut si le build est copié dans l'image au lieu d'être monté (contexte de
build = racine du repo, `build/` déjà généré) :

```sh
cat > /tmp/Dockerfile.sveltefin-jellyfin <<'EOF'
FROM jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
COPY build/ /web/
ENV JELLYFIN_WEB_DIR=/web
EOF
docker build -f /tmp/Dockerfile.sveltefin-jellyfin -t sveltefin-dropin:jellyfin .

cat > /tmp/Dockerfile.sveltefin-ferrofin <<'EOF'
FROM ghcr.io/mangoleaf/ferrofin:v1.5.3@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135
COPY --chown=1000:1000 build/ /web/
ENV FERROFIN_WEB_DIR=/web
EOF
docker build -f /tmp/Dockerfile.sveltefin-ferrofin -t sveltefin-dropin:ferrofin .
```

Les deux images contiennent déjà leur client de référence (Ferrofin dans
`/usr/share/ferrofin/web`, Jellyfin dans `/jellyfin/jellyfin-web`) ; la variable
`*_WEB_DIR` fait pointer le serveur sur `/web`. Un `docker cp build/. <conteneur>:/web`
fonctionne aussi, mais seulement si le conteneur a été créé avec la bonne variable
d'environnement.

## Limites

- **Contrat HTTP uniquement** : ce harnais prouve que le serveur sert le build et que les
  références résolvent. L'hydratation, la navigation hash et le rendu sont couverts par
  `tests/e2e/home.e2e.ts` et le harnais Playwright dual-run (issue #7).
- **Pages de plugins** : aucune extension tierce n'est installée. On teste la page intégrée
  `AudioDb` ; un nom inconnu renvoie 404 côté serveur (comportement documenté de Jellyfin),
  ce que le script distingue explicitement d'un fallback SPA.
- **Contenu de `config.json`** : volontairement limité à la réalité du scaffold — deux
  thèmes (`dark`/`light`), aucun `menuLink`, aucun serveur, aucun plugin. Les thèmes
  supplémentaires arrivent en M1-05 et le système de plugins en M7-03 ; le harnais refusera
  une config qui les annonce avant qu'ils existent.
- **`manifest.json`** : une seule icône, `favicon.svg` (`sizes: any`, SVG). Les icônes PNG
  192/512 pourront être ajoutées avec le travail PWA ; le harnais vérifie déjà que chaque
  `src` reste relatif.
- **Ports** : éphémères, en loopback uniquement ; rien n'est exposé au LAN.
- **CI** : `dropin.yml` exécute ce script sur les PR touchant `src/**`, `static/**`,
  `vite.config.*`, `package.json`, `scripts/relativize-fallback.mjs` ou `qa/dropin/**`
  (et via `workflow_dispatch`). Le runner GitHub a Docker : `DROPIN_HOST` reste vide, le
  mode local est utilisé.
