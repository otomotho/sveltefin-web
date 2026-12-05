# Drop-in — preuve fonctionnelle dans les images

Généré par `node scripts/dropin-report.mjs` depuis `parity/dropin-results.json` (run `20261205T044238Z-40969`) et reproduit par `node qa/dropin/prove.mjs --publish`. Ne pas éditer à la main.

## Chiffre réel

- **30/30 lignes image × client × parcours passent** (assets sans 404, login réel, session restaurée, accueil peuplé, lecture vidéo, lecture audio, 5 routes, 0 erreur console) ;
- 2/2 images épinglées sont mesurées ; aucune indisponibilité.
- Le même parcours est joué avec le `/web` d'origine de l'image : la référence passe aussi, donc les résultats mesurent le client et pas l’environnement.
- Nettoyage vérifié : docker ps -a (label run), répertoire de travail, tunnels SSH fermés → 0 résidu.

Ce n'est pas un « 30/30 » abstrait : 30 parcours réels ont été exécutés sur les deux clients, dans chaque image, contre le serveur de cette image avec les fixtures média montées.

## Images et versions épinglées

| Image | Référence | Digest | Dossier `/web` remplacé | Version serveur | Statut |
| --- | --- | --- | --- | --- | --- |
| Jellyfin | `jellyfin/jellyfin:12.4.20261026-211555` | `jellyfin/jellyfin@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771` | `/jellyfin/jellyfin-web` | 12.4.0 | **mesurée** |
| Ferrofin | `ghcr.io/mangoleaf/ferrofin:v1.5.3` | `ghcr.io/mangoleaf/ferrofin@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135` | `/usr/share/ferrofin/web` | 12.4.0 | **mesurée** |

## Parcours

| Image | Client | Parcours | Statut | Preuve |
| --- | --- | --- | --- | --- |
| Jellyfin | référence | shell + tous les assets référencés | **pass** | 52 assets référencés servis, 106 requêtes statiques, 0 échec |
| Jellyfin | référence | login contre le serveur de l’image | **pass** | authentification API 200 puis accueil visible |
| Jellyfin | référence | session restaurée après rechargement | **pass** | session restaurée après rechargement complet |
| Jellyfin | référence | accueil peuplé | **pass** | accueil : 6 sections, 11 cartes (Mes médias=5, Books, ajouts récents=1, Movies, ajouts récents=2, Music, ajouts récents=1, Photos, ajouts récents=1, Shows, ajouts récents=1) |
| Jellyfin | référence | lecture vidéo directe | **pass** | lecture directe : t=1.7 s / 24 s (+1.2 s en 1,2 s), flux 206 |
| Jellyfin | référence | lecture audio | **pass** | lecture audio : <audio> t=1.7 s (+1.2 s en 1,2 s), flux 200 |
| Jellyfin | référence | 5 routes majeures | **pass** | 5/5 routes majeures chargées, aucune erreur console |
| Jellyfin | Sveltefin | shell + tous les assets référencés | **pass** | 30 assets référencés servis, 40 requêtes statiques, 0 échec |
| Jellyfin | Sveltefin | login contre le serveur de l’image | **pass** | authentification API 200 puis accueil visible |
| Jellyfin | Sveltefin | session restaurée après rechargement | **pass** | session restaurée après rechargement complet |
| Jellyfin | Sveltefin | accueil peuplé | **pass** | accueil : 6 sections, 11 cartes (Mes médias=5, Books, ajouts récents=1, Movies, ajouts récents=2, Music, ajouts récents=1, Photos, ajouts récents=1, Shows, ajouts récents=1) |
| Jellyfin | Sveltefin | lecture vidéo directe | **pass** | lecture directe : t=1.7 s / 24 s (+1.2 s en 1,2 s), flux 206 |
| Jellyfin | Sveltefin | lecture audio | **pass** | lecture audio : <audio> t=1.7 s (+1.2 s en 1,2 s), flux 206 |
| Jellyfin | Sveltefin | 5 routes majeures | **pass** | 5/5 routes majeures chargées, aucune erreur console |
| Ferrofin | référence | shell + tous les assets référencés | **pass** | 52 assets référencés servis, 106 requêtes statiques, 0 échec |
| Ferrofin | référence | login contre le serveur de l’image | **pass** | authentification API 200 puis accueil visible |
| Ferrofin | référence | session restaurée après rechargement | **pass** | session restaurée après rechargement complet |
| Ferrofin | référence | accueil peuplé | **pass** | accueil : 6 sections, 11 cartes (Mes médias=5, Books, ajouts récents=1, Movies, ajouts récents=2, Music, ajouts récents=1, Photos, ajouts récents=1, Shows, ajouts récents=1) |
| Ferrofin | référence | lecture vidéo directe | **pass** | lecture directe : t=1.7 s / 24 s (+1.2 s en 1,2 s), flux 206 |
| Ferrofin | référence | lecture audio | **pass** | lecture audio : <audio> t=1.7 s (+1.2 s en 1,2 s), flux 200 |
| Ferrofin | référence | 5 routes majeures | **pass** | 5/5 routes majeures chargées, aucune erreur console |
| Ferrofin | Sveltefin | shell + tous les assets référencés | **pass** | 30 assets référencés servis, 40 requêtes statiques, 0 échec |
| Ferrofin | Sveltefin | login contre le serveur de l’image | **pass** | authentification API 200 puis accueil visible |
| Ferrofin | Sveltefin | session restaurée après rechargement | **pass** | session restaurée après rechargement complet |
| Ferrofin | Sveltefin | accueil peuplé | **pass** | accueil : 6 sections, 11 cartes (Mes médias=5, Books, ajouts récents=1, Movies, ajouts récents=2, Music, ajouts récents=1, Photos, ajouts récents=1, Shows, ajouts récents=1) |
| Ferrofin | Sveltefin | lecture vidéo directe | **pass** | lecture directe : t=1.7 s / 24 s (+1.2 s en 1,2 s), flux 206 |
| Ferrofin | Sveltefin | lecture audio | **pass** | lecture audio : <audio> t=1.7 s (+1.2 s en 1,2 s), flux 206 |
| Ferrofin | Sveltefin | 5 routes majeures | **pass** | 5/5 routes majeures chargées, aucune erreur console |

## Parité de l’accueil — sections × cartes

Chaque accueil est mesuré section par section (titre et nombre de cartes uniques). La comparaison est stricte : mêmes sections, mêmes nombres, même ordre. Un écart fait échouer le parcours `home-parity`, il n’est pas absorbé par un « au moins une carte ».

| Image | Section | Référence | Sveltefin | Écart |
| --- | --- | ---: | ---: | --- |
| Jellyfin | Mes médias | 5 | 5 | — |
| Jellyfin | Books, ajouts récents | 1 | 1 | — |
| Jellyfin | Movies, ajouts récents | 2 | 2 | — |
| Jellyfin | Music, ajouts récents | 1 | 1 | — |
| Jellyfin | Photos, ajouts récents | 1 | 1 | — |
| Jellyfin | Shows, ajouts récents | 1 | 1 | — |
| Jellyfin | **total** | **11** | **11** | — |
| Ferrofin | Mes médias | 5 | 5 | — |
| Ferrofin | Books, ajouts récents | 1 | 1 | — |
| Ferrofin | Movies, ajouts récents | 2 | 2 | — |
| Ferrofin | Music, ajouts récents | 1 | 1 | — |
| Ferrofin | Photos, ajouts récents | 1 | 1 | — |
| Ferrofin | Shows, ajouts récents | 1 | 1 | — |
| Ferrofin | **total** | **11** | **11** | — |

## Parcours en échec

Aucun.

## Méthode

`qa/dropin/prove.mjs` démarre l’image épinglée avec la médiathèque de fixtures montée sur `/media`, provisionne le serveur via `qa/provision.mjs` (admin, utilisateur, bibliothèques, scan), puis joue les parcours dans Chromium (Playwright) avec `--autoplay-policy=no-user-gesture-required`. Chaque variante a son contexte navigateur neuf.

- **Variante `référence`** : l’image est lancée sans montage, son `/web` d’origine est servi. Le provisionnement crée la base ; les parcours sont la ligne de base.
- **Variante `Sveltefin`** : la même image, même configuration serveur réutilisée, avec `build/` monté en lecture seule sur le dossier découvert (`JELLYFIN_WEB_DIR` / `FERROFIN_WEB_DIR`).
- **Assets** : `index.html` et chaque référence relative (`href`, `src`, `import("./…")`) doivent répondre 2xx/3xx, et aucune requête statique de la page ne sort en 4xx/5xx.
- **Média** : la lecture est prouvée par un flux `/Videos/<id>` ou `/Audio/<id>` en 200/206 **et** un élément média dont `currentTime` avance de 1,2 s, pas par un simple HTTP 200. Le son est coupé (média muet) : Chromium headless n’a pas de sortie audio et une lecture non muette gèle l’horloge média ; le décodage, le débit et la progression restent mesurés.
- **Accueil** : une carte par élément et une section par bloc feuille. Le DOM de jellyfin-web imbrique `.card`, `.cardBox` et `.cardScalable` (compter les classes triple le total) et sa section `latestmedia` contient un `.verticalSection` par bibliothèque. Les sections, l’ordre, les titres et les cartes sont comparés strictement entre les deux clients, pas seulement « au moins une carte ».
- **Préférences d’accueil** : `GET /DisplayPreferences/usersettings` et `GET /Users/{id}` sont hydratés avant la résolution des sections (`homesection0..9`, `LatestItemsExcludes`, ordre), comme la référence. Les deux clients interrogent le même serveur avec les mêmes paramètres (`limit` 12/24/16/30).
- **Bases séparées** : chaque variante est provisionnée sur sa propre base (mêmes fixtures, mêmes comptes). La lecture faite par la référence ne modifie donc pas l’accueil mesuré ensuite chez nous (`/Items/Latest` retire un média en cours de lecture).
- **Erreurs** : zéro erreur console de même origine et zéro exception de page sur chaque parcours ; les requêtes vers un domaine externe sont bloquées et listées (la référence contacte le SDK Cast).
- **Bruit déclaré, référence seulement** : sous Linux headless, son renderer libass journalise `libass: Failed to load fonctconfig fonts` (fontconfig absent de l’image de test). Le filtre s’applique uniquement au client de référence ; la même erreur côté Sveltefin ferait échouer le parcours.

## Requêtes externes

- `jellyfin` / référence : www.gstatic.com (bloqué)
- `ferrofin` / référence : www.gstatic.com (bloqué)

La référence jellyfin-web charge le SDK Google Cast depuis `www.gstatic.com` ; la requête est bloquée par le contexte de test et ne participe à aucun parcours. Le build Sveltefin n’en émet aucune.

## Limites

- Les fixtures média sont synthétiques (`qa/fixtures/make-media.sh`) et montées en lecture seule : le test prouve le chemin de lecture, pas le décodage de chaque codec réel de la médiathèque de production.
- Ferrofin amorce un compte `admin` sans mot de passe ; le harnais ensemence `FERROFIN_ADMIN_PASSWORD` (documenté par Ferrofin) pour que `qa/provision.mjs` puisse créer le compte QA. Sur une image Ferrofin qui ne lirait pas cette variable, le provisionnement échoue explicitement.
- Un seul viewport (1440×900). Les parcours mobiles sont couverts par le harnais dual-run (`qa/parity`).
- Les captures et logs vivent dans `qa/dropin/artifacts/<run>/` (non versionnés) ; le rapport versionne la preuve textuelle (nombre d’assets, positions de lecture, statuts de flux) et le nom du run.

## Vérification

```sh
node scripts/dropin-report.mjs --check
node qa/dropin/prove.mjs --host thomo@10.50.20.12 --publish
qa/dropin/run.sh            # CI : build + contrat HTTP + parcours
```

