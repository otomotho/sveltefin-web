# Installation, montage et rollback

Ce document décrit l'artefact publié par le workflow `Release` : une archive statique
prête à remplacer le client web de **Jellyfin** (`jellyfin/jellyfin`) ou de
**Ferrofin** (`ghcr.io/mangoleaf/ferrofin`), sans reconstruire d'image.

## Ce que contient une release

| Fichier publié                   | Rôle                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sveltefin-web-<version>.tar.gz` | le contenu de `build/` **à la racine** (donc `/web` une fois extrait) + `LICENSE`, `NOTICE`, `NOTICE.dependencies.md`, `README.md`, `PARITY.md`, `CHANGELOG.md`, `sbom.cyclonedx.json` |
| `SHA256SUMS`                     | empreintes SHA-256 de l'archive, du SBOM et de la NOTICE des dépendances                                                                                                               |
| `sbom.cyclonedx.json`            | SBOM CycloneDX (syft)                                                                                                                                                                  |
| `NOTICE.dependencies.md`         | liste des paquets installés et de leurs licences                                                                                                                                       |

`index.html`, `version.json`, `config.json`, `manifest.json`, `sw.js`, `_app/` et les
assets (`pdfjs/`, `libass/`) sont à la racine de l'archive. Rien d'autre n'est nécessaire
au serveur : ni `node_modules`, ni sources, ni serveur de développement.

## Versionnement

La version est portée par un seul fichier, `version.json` à la racine du dépôt :

```json
{
	"version": "13.0.0",
	"reference": { "project": "jellyfin/jellyfin-web", "version": "13.0.0", "commit": "6d967b1…" },
	"compatibility": { "jellyfinServer": "12.4.x" }
}
```

- Le **tag** de release est `v<version>` (`v13.0.0`) et doit correspondre à `version.json` :
  le workflow refuse un tag qui ne correspond pas.
- La correspondance version ↔ référence ↔ serveur, et la règle de bump, sont dans
  [`COMPATIBILITY.md`](COMPATIBILITY.md).
- La version suit la série de `jellyfin-web` visée. La référence de parité
  (`master@6d967b1`, 2026-12-01) déclare `13.0.0` dans son `package.json` ; le serveur de
  référence testé reste **12.4.x** (`jellyfin/jellyfin:12.4.20261026`), car aucune release
  13.0 n'existe. Le client 13.0 est compatible avec un serveur 12.4.
- La version est injectée à la compilation (`__SVELTEFIN_VERSION__`), écrite dans
  `build/version.json` et sur `<html data-app-version="…">` par le build.

Vérification côté serveur :

```sh
curl -fsS http://127.0.0.1:8096/web/version.json | grep '"version"'
# → "version": "13.0.0"
curl -fsS http://127.0.0.1:8096/web/index.html | grep -o 'data-app-version="[^"]*"'
# → data-app-version="13.0.0"
```

## Prérequis

- Docker (ou Podman) et l'image du serveur, épinglée par tag **et** digest.
- Un dossier par version installée, par exemple `/srv/sveltefin-web/13.0.0`.
- Les données du serveur (`/config` pour Jellyfin, `/data` pour Ferrofin) restent dans
  leurs volumes habituels : cette installation ne les touche jamais.

## Vérifier l'archive

```sh
curl -LO https://github.com/otomotho/sveltefin-web/releases/download/v13.0.0/sveltefin-web-13.0.0.tar.gz
curl -LO https://github.com/otomotho/sveltefin-web/releases/download/v13.0.0/SHA256SUMS
sha256sum -c SHA256SUMS
```

Puis extraire dans un dossier **par version** (ne jamais extraire par-dessus l'installation
en cours : le rollback se fait en changeant le montage) :

```sh
sudo mkdir -p /srv/sveltefin-web/13.0.0
sudo tar -xzf sveltefin-web-13.0.0.tar.gz -C /srv/sveltefin-web/13.0.0
test -f /srv/sveltefin-web/13.0.0/index.html
```

Le dossier extrait **est** `/web` : `index.html` doit être à sa racine.

## Jellyfin

### docker compose

```yaml
services:
  jellyfin:
    image: jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
    volumes:
      - ./config:/config
      - ./cache:/cache
      - /srv/sveltefin-web/13.0.0:/jellyfin/jellyfin-web:ro
      # médias…
    ports:
      - '8096:8096'
```

Monté sur le dossier que l'image sert par défaut, aucun réglage supplémentaire n'est
nécessaire. **Ce chemin dépend de l'image** : sur l'image épinglée
`jellyfin/jellyfin:12.4.20261026`, `JELLYFIN_WEB_DIR=/jellyfin/jellyfin-web` (vérifié :
`/usr/share/jellyfin/web` n'existe pas) ; d'autres builds utilisent `/usr/share/jellyfin/web`.
Vérifier avant de monter :

```sh
docker run --rm --entrypoint sh <image> -c 'echo $JELLYFIN_WEB_DIR; ls "$JELLYFIN_WEB_DIR" | head'
```

Le montage ci-dessus utilise donc `/jellyfin/jellyfin-web`. Si l'image déclare un autre
dossier, monter au chemin affiché, ou forcer `JELLYFIN_WEB_DIR=/web` et monter sur `/web`.

### docker run

```sh
docker run -d --name jellyfin \
  -v /srv/jellyfin/config:/config \
  -v /srv/jellyfin/cache:/cache \
  -v /srv/sveltefin-web/13.0.0:/jellyfin/jellyfin-web:ro \
  -p 8096:8096 \
  jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
```

Variante utilisée par la porte drop-in (`qa/dropin/run.sh`) : monter sur `/web` et poser
`JELLYFIN_WEB_DIR=/web`. Les deux fonctionnent ; `JELLYFIN_WEB_DIR` évite de remplacer le
dossier de l'image.

## Ferrofin

Ferrofin cherche son client dans `/usr/share/ferrofin/web` ; la porte drop-in utilise
`FERROFIN_WEB_DIR=/web`. Les deux montages sont valides :

```sh
docker run -d --name ferrofin \
  -v /srv/ferrofin/data:/data \
  -v /srv/sveltefin-web/13.0.0:/web:ro \
  -e FERROFIN_WEB_DIR=/web \
  -p 8096:8096 \
  ghcr.io/mangoleaf/ferrofin:v1.5.3@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135
```

Sans `FERROFIN_WEB_DIR`, monter directement sur `/usr/share/ferrofin/web`.

## Kubernetes / GitOps (Ferrofin)

Ferrofin lit son client web dans le dossier pointé par `FERROFIN_WEB_DIR`. Sur Kubernetes,
le client peut être fourni par un volume, sans reconstruire l'image Ferrofin.

### Archive de release (disponible aujourd'hui)

Extraire l'archive dans un dossier **versionné** d'un volume persistant, le monter en
lecture seule, puis pointer `FERROFIN_WEB_DIR` dessus :

```yaml
spec:
  template:
    spec:
      containers:
        - name: ferrofin
          env:
            - name: FERROFIN_WEB_DIR
              value: /web/12.4.0+18
          volumeMounts:
            - name: web
              mountPath: /web
              readOnly: true
      volumes:
        - name: web
          persistentVolumeClaim:
            claimName: sveltefin-web
```

- **Mise à jour** : extraire la nouvelle version dans un nouveau dossier `/web/<version>`
  (un Job qui télécharge l'archive de la Release et vérifie `SHA256SUMS` fait l'affaire),
  puis changer `FERROFIN_WEB_DIR` **seulement après succès du Job** - deux commits GitOps.
- **Rollback** : repointer `FERROFIN_WEB_DIR` sur la version précédente. Les dossiers
  cohabitent sur le volume : ne pas les supprimer, ils sont le chemin de retour.
- `FERROFIN_WEB_DIR` retiré, Ferrofin ressert son client embarqué : c'est le repli intégré.

### Image OCI

Le workflow Release publie, pour chaque tag, une image statique minimale sur
`ghcr.io/otomotho/sveltefin-web`. Le digest immuable est joint à la release
(`IMAGE_DIGEST`) et signé en keyless (cosign).

Un `initContainer` (ou un volume `image` sur les clusters qui le supportent) remplit un
`emptyDir` depuis `ghcr.io/otomotho/sveltefin-web@sha256:…`, Ferrofin lit `/web`, et la
mise à jour comme le rollback se font en changeant le digest.

Le paquet GHCR est privé par défaut : le rendre public dans les réglages GitHub si des
pulls anonymes sont nécessaires. Le canal stable et l'ordre des versions sont décrits dans
[`COMPATIBILITY.md`](COMPATIBILITY.md).

## Vérifier après démarrage

```sh
# le shell est bien le nôtre
curl -fsS http://127.0.0.1:8096/web/index.html | grep -q '__sveltekit'
# la version annoncée est celle de l'archive
curl -fsS http://127.0.0.1:8096/web/version.json | grep '"version"'
curl -fsS http://127.0.0.1:8096/web/index.html | grep -o 'data-app-version="[^"]*"'
# le worker et le manifeste sont servis
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8096/web/sw.js
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8096/web/manifest.json
```

Ouvrir `http://<hôte>:8096/web` : la page de connexion ou de sélection de serveur doit
s'afficher. `/web` sans slash redirige vers `/web/`.

## Mettre à jour

1. Extraire la nouvelle archive dans `/srv/sveltefin-web/<nouvelle-version>`.
2. Vérifier `version.json` dans le dossier extrait.
3. Changer le montage (compose) ou recréer le conteneur avec le nouveau dossier, puis
   `docker compose up -d` / `docker restart <nom>`.
4. Refaire les vérifications ci-dessus.

Garder l'ancien dossier tant que la nouvelle version n'a pas été utilisée : il est le
point de rollback.

## Rollback

Le rollback consiste à **remonter l'archive précédente** : aucune migration de données,
aucun script. Exemple avec deux versions extraites côte à côte :

```sh
# état courant : /srv/sveltefin-web/13.0.0 monté
# rollback vers la version précédente, déjà extraite :
sudo docker rm -f jellyfin
sudo docker run -d --name jellyfin \
  -v /srv/jellyfin/config:/config \
  -v /srv/jellyfin/cache:/cache \
  -v /srv/sveltefin-web/<version-précédente>:/jellyfin/jellyfin-web:ro \
  -p 8096:8096 \
  jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771
```

Avec compose, il suffit de repointer la ligne de volume puis `docker compose up -d`
(le conteneur est recréé, `/config` reste intact).

Vérifier que le rollback a pris effet :

```sh
curl -fsS http://127.0.0.1:8096/web/version.json | grep '"version"'
# → la version précédente
```

La porte de release teste ce scénario avec deux archives du même build : montage de la
version courante, vérification, remplacement par l'archive précédente, vérification de
la version servie (voir la PR de #80).

### Après un rollback

- Le **service worker** peut avoir mis en cache l'ancien shell. Le nom du cache est
  dérivé du contenu du build, donc un rechargement force le nouveau worker ; en cas de
  doute, faire un rechargement forcé (Ctrl+Shift+R / vider le cache du site).
- Les préférences client vivent dans le `localStorage` du navigateur. Elles ne sont pas
  migrées par cette release : une version antérieure ignore simplement les clés qu'elle
  ne connaît pas. Rien n'est supprimé.

## Ce qui est irréversible

**Rien.** L'artefact ne contient que des fichiers statiques : il ne touche ni à
`/config`/`/data`, ni à la base du serveur, ni aux médias, ni aux secrets. Un rollback
remonte l'archive précédente et le serveur repart sur les mêmes données. Les seuls effets
côté navigateur (cache du service worker, `localStorage`) sont locaux et réversibles par
un rechargement forcé.

## Désinstaller

Arrêter le conteneur et remettre le client d'origine (supprimer le montage), puis
supprimer `/srv/sveltefin-web/<version>`. Les données du serveur ne sont pas concernées.
