# QA — médiathèque et comptes de test

Serveur Jellyfin **jetable** + médiathèque générée + provisioning 100 % API, pour le
harnais Playwright dual-run (issue #7) et les tests de contrat.

Tout tourne sur l'hôte Docker `thomo@10.50.20.12` (le Mac n'a pas Docker). Seul
`provision.mjs` tourne sur le Mac : il ne parle qu'en HTTP au serveur.

## Contenu

| Fichier | Rôle |
|---|---|
| `docker-compose.qa.yml` | Jellyfin `12.4.20261026-211555` (build 12.4 du 2026-10-26, épinglé par digest), port loopback, config/cache jetables, médias en lecture seule, healthcheck, générateur de fixtures en one-shot |
| `fixtures/make-media.sh` | génère toute la médiathèque avec ffmpeg (aucun contenu sous copyright), exécuté avec l'UID de l'hôte (`QA_UID`) pour que le nettoyage ne demande pas de sudo |
| `provision.mjs` | wizard, bibliothèques, scan, 3 utilisateurs, états, écrit `ids.json` (Node ≥ 18, zéro dépendance) |
| `ids.json` | **généré, non versionné** : IDs réels des bibliothèques/items/utilisateurs + identifiants de test |

Images épinglées (tag **et** digest, pour une cible de parité immuable) :

| Image | Digest |
|---|---|
| `jellyfin/jellyfin:12.4.20261026-211555` (build 12.4 du 2026-10-26) | `sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771` |
| `linuxserver/ffmpeg:9.0.2` | `sha256:6570e68912d840b3923fc9e9e396af4b88199a19dad44b53ff117d80a90babf5` |

Médiathèque produite (8,8 Mio au total, 17 items indexés) :

```
Movies/Aurora Drift (2026)/Aurora Drift (2026) - 2160p HEVC HDR.mp4   4K HEVC Main10 HDR10, bt2020/PQ, 30 s
Movies/Harbor Lights (2025)/Harbor Lights (2025) - 1080p H.264.mkv     1080p H.264/AAC, 24 s
Shows/Signal Lost (2024)/Season 01|02/...                             2 saisons × 3 épisodes, 720p, 12 s
Music/The Lighthouse Band/Open Water/01..03 - *.flac                  3 pistes FLAC taguées, 8 s
Books/The Little Server That Could.epub                               EPUB 3 minimal valide
Photos/Harbor Sunset.jpg                                               photo 1920×1280
```

Comptes créés par `provision.mjs` :

| Utilisateur | Mot de passe | Particularité |
|---|---|---|
| `admin` | `sveltefin-qa-admin` | administrateur |
| `user` | `sveltefin-qa-user` | utilisateur standard, porte les états de test |
| `child` | `sveltefin-qa-child` | non admin, `MaxParentalRating=13`, accès limité aux bibliothèques Movies + Shows, Live TV et téléchargements désactivés |

États posés sur `user` (vérifiés par relecture API avant d'écrire `ids.json`) :

- `watched` : Harbor Lights marqué vu ;
- `resume` : S01E01 à 45 % (`PlaybackPositionTicks` calculé depuis `RunTimeTicks`) ;
- `favorite` : Aurora Drift en favori ;
- `rated` : piste 2 notée **8/10** (`UserItemData.Rating`, pas un simple like).

## Rejouer — commandes exactes

Prérequis : clé SSH vers `10.50.20.12`, Docker 27.5+, Node ≥ 18 sur le Mac.
`rsync` n'est pas installé sur le Mac de dev : les commandes utilisent `tar` sur SSH.

```sh
# 1. Copier la QA sur l'hôte (dossier de travail isolé)
tar -cf - -C qa . \
  | ssh thomo@10.50.20.12 'rm -rf ~/sveltefin-qa && mkdir -p ~/sveltefin-qa/media && tar -xf - -C ~/sveltefin-qa'

# 2. Générer les médias (one-shot, ~77 s, 8,8 Mio)
ssh thomo@10.50.20.12 'cd ~/sveltefin-qa && docker compose -f docker-compose.qa.yml --profile fixtures run --rm fixtures'

# 3. Démarrer Jellyfin à froid (volumes de config vides)
ssh thomo@10.50.20.12 'cd ~/sveltefin-qa && docker compose -f docker-compose.qa.yml up -d jellyfin'

# 4. Provisionner depuis le Mac, via un tunnel SSH (le port n'écoute qu'en loopback)
ssh -f -N -L 18096:127.0.0.1:8096 thomo@10.50.20.12
node qa/provision.mjs --base-url http://127.0.0.1:18096
# → qa/ids.json

# 5. Rejouer sur le même serveur (idempotent) : relancer simplement l'étape 4.

# 6. Nettoyage complet
ssh thomo@10.50.20.12 'cd ~/sveltefin-qa && docker compose -f docker-compose.qa.yml down -v --remove-orphans'
ssh thomo@10.50.20.12 'rm -rf ~/sveltefin-qa'
pkill -f 'ssh -f -N -L 18096:127.0.0.1:8096' || true
rm -f qa/ids.json

# 7. Vérifier qu'il ne reste rien (noms de conteneurs générés par Compose :
#    filtrer par label de projet, pas par nom de conteneur)
ssh thomo@10.50.20.12 'docker ps -a --filter label=com.docker.compose.project=sveltefin-qa; docker volume ls --filter label=com.docker.compose.project=sveltefin-qa; docker network ls --filter label=com.docker.compose.project=sveltefin-qa; test ! -e ~/sveltefin-qa && echo host-clean'
```

`container_name` n'est volontairement pas fixé : Compose nomme les conteneurs d'après le
projet (`sveltefin-qa-jellyfin-1`, etc.). Pour faire tourner deux stacks en parallèle sur
le même hôte, donner un projet et un port distincts à chacune — par exemple
`docker compose -p qa-12 ...` avec `QA_PORT=8097` — et nettoyer avec la même option `-p`.

Le port est publié sur `127.0.0.1` uniquement (`QA_BIND`, `QA_PORT` surchargeables).
Pour un accès LAN ponctuel : `QA_BIND=0.0.0.0`, mais les identifiants de test sont
publics — préférer le tunnel.

Les volumes `sveltefin-qa_jellyfin-config` / `-cache` sont supprimés par `down -v`.
**Un run à froid suppose ces volumes absents** ; `provision.mjs` rejoue le wizard à
chaque démarrage et refuse de continuer si un mot de passe existant diffère.

## Durées mesurées (2026-12-02, hôte `docker-hosts`)

| Étape | Mesure |
|---|---|
| Génération des fixtures (une fois, hors porte) | **77 s**, 8,8 Mio |
| Démarrage du serveur jusqu'à `/health = Healthy` | **14,4 s** à froid |
| Scan de la bibliothèque | **20,2 s** à froid (27,2 s au tout premier run), 7,9 s à chaud |
| Run à froid complet (up + provision) | **51 s**, **54 s** et **59 s** sur trois essais |
| Re-run idempotent sur serveur chaud | **11 s** |
| Empreinte de bibliothèque | **identique sur deux runs à froid** (noms, types, chemins, utilisateurs, états ; seuls les UUID diffèrent, la base étant neuve) |

La cible « démarrage serveur + scan < 60 s » est tenue avec 1 à 9 s de marge selon la
charge de l'hôte. Le téléchargement initial des images (`jellyfin/jellyfin`,
`linuxserver/ffmpeg`) n'est pas compté : il est fait une seule fois. Les images restent
en cache (~2,5 Go) pour accélérer les runs suivants ; `docker image rm` les supprime.

## `ids.json`

Ignoré par git (`.gitignore`) car il contient des UUID réels et les mots de passe de
test. Structure :

```jsonc
{
  "baseUrl": "http://127.0.0.1:18096",
  "server": { "id": "...", "version": "12.4.0" },
  "credentials": { "admin": { "username": "admin", "password": "..." }, "user": {...}, "child": {...} },
  "users": { "admin": {...}, "user": {...}, "child": {...} },
  "libraries": { "Movies": { "id": "...", "collectionType": "movies", "path": "/media/Movies" }, ... },
  "items": {
    "movies": { "hdr4k": {...}, "h264_1080p": {...} },
    "series": { "id": "...", "seasons": [...] },
    "episodes": { "s01e01": {...}, ... },
    "album": { "id": "...", "tracks": [...] },
    "book": {...}, "photo": {...}
  },
  "states": { "watched": {...}, "resume": {...}, "favorite": {...}, "rated": {...} },
  "scan": { "status": "Completed", "scanMs": 20217 }
}
```

## Limites connues

- **Live TV non couverte.** Jellyfin ne fournit pas de tuner factice : une chaîne Live TV
  exige une source HTTP (M3U) qui sert un flux. L'option propre, non implémentée ici,
  est un `.m3u` statique pointant vers un HLS généré par ffmpeg
  (`ffmpeg -re -i fixture.mkv -f hls ...`) servi par un petit conteneur HTTP, plus un
  XMLTV optionnel. À faire dans une issue dédiée si un scénario Live TV devient
  nécessaire — rien n'est inventé ici.
- Les médias sont synthétiques (gradients/testsrc/sine) : valides pour les codecs, le
  scan et la lecture, pas pour juger la qualité visuelle.
- Le titre 4K est en MP4 (et non MKV) car ffprobe ne relit pas `color_primaries` /
  `color_transfer` dans un MKV généré ici ; le MP4 conserve les métadonnées HDR10.
- `~/sveltefin-qa` remplace `/srv/sveltefin-qa` : le compte `thomo` n'a pas les droits
  d'écriture sur `/srv` sans sudo. Même nettoyage, même isolation.
- Pas de scan Internet : les options de bibliothèque désactivent les metadata providers
  pour rester déterministe et rapide.
