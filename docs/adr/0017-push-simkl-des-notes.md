# 0017 — Plugin Simkl : pousser les notes, jamais l'historique

- Statut : accepté
- Date : 2026-12-09
- Issue : #237

## Contexte

Le plugin `rating` (ADR-0016) note les films et séries dans Jellyfin, en entiers
1–10 : exactement l'échelle de `RatingItem.rating` chez Simkl. Thomas veut que
ses notes arrivent dans son tracker Simkl sans quitter l'interface.

Contraintes vérifiées dans la documentation `https://api.simkl.org` le
2026-12-09 :

- le `client_id` fourni par Thomas est une application **AUTH V2** : les
  endpoints V1 (`GET /oauth/pin`) le refusent (`unauthorized_client`) ;
- le **device flow V2** (`POST /oauth2/device`, puis `POST /oauth2/token` avec
  `grant_type=urn:ietf:params:oauth:grant-type:device_code`) ne demande que le
  `client_id`, sans `client_secret`, et **sans PKCE** (le `device_code` est le
  secret, lié au `client_id` côté serveur) ;
- le jeton d'accès vit **7 jours**, le refresh token **180 jours glissants**
  (non tournant) ; le scope d'écriture doit être demandé explicitement
  (`media:read media:write`) ;
- chaque appel de données exige les paramètres de query `client_id`,
  `app-name`, `app-version`, et un header `User-Agent` ;
- `POST /sync/ratings` pose une note entière 1–10 ; un retrait passe par
  `POST /sync/ratings/remove` avec les ids seuls (une note à 0 est ignorée) ;
- Simkl note les `movies`, les `shows` et les `anime`, pas les épisodes ;
- l'API renvoie 401 (token invalide), 429 (quota) ou 5xx (retryable), et 4xx
  (requête refusée, par exemple un id inconnu).

Le client est statique : il n'y a **aucun backend** pour garder un secret ou
recevoir le token. Tout vit donc dans le navigateur de l'utilisateur.

## Décision

### Activation et identité

- Le plugin `simkl` est activé par `config.json` :

  ```json
  {
    "sveltefin": {
      "plugins": ["rating", "simkl"],
      "simkl": { "clientId": "<client_id>" }
    }
  }
  ```

- `clientId` vide ou absent ⇒ plugin **inerte** : aucun rendu, aucune requête,
  même avec une session déjà stockée. Le `client_id` n'est pas un secret (il est
  public et documenté comme tel par Simkl) ; il est donc dans `config.json`.
- Le plugin n'est monté que par les slots déclarés dans `plugins/index.ts` :
  `details-actions` (indicateur de file) et `preferences-section` (bloc
  « Connexions »). Aucune route n'est ajoutée.

### Session par utilisateur

La session Simkl (jeton d'accès, refresh token, expiration en ms epoch) est
stockée en JSON dans `localStorage` sous
`sveltefin.simkl.session.v1.<userId Jellyfin>`, et la file sous
`sveltefin.simkl.queue.v1.<userId>`. Deux comptes du même navigateur ne
partagent donc rien : ni session, ni notes en attente. Les jetons ne sont jamais
loggés, ni envoyés ailleurs qu'à `api.simkl.com`.

- **Connexion** : `POST /oauth2/device` rend `user_code` et
  `verification_uri_complete` ; l'utilisateur approuve dans Simkl
  (Connected Apps), le plugin poll `POST /oauth2/token` à l'intervalle donné.
  Sur `slow_down`, l'intervalle augmente de 5 s et on attend réellement.
- **Rafraîchissement** : si le jeton expire dans moins de 60 s avant un push,
  `grant_type=refresh_token` en redemande un ; un refus (`invalid_grant`) efface
  la session, une panne réseau la garde et la note reste en file.
- **Déconnexion** : `POST /oauth2/revoke` en meilleur effort, puis suppression
  locale (la file reste inerte).

### Sens unique : Jellyfin → Simkl

- La note Jellyfin est **la source de vérité**. Le plugin ne l'écrit jamais et
  ne l'annule jamais.
- Après une écriture Jellyfin réussie, le plugin `rating` émet
  `RatingWrittenEvent` sur le bus `events.ts` (itemId, type, providerIds,
  rating 1–10 ou `null`). Le plugin Simkl s'y abonne ; les deux plugins ne
  s'importent pas entre eux.
- Mapping : `Movie` → `movies`, `Series` → `shows`, via `ProviderIds.Tmdb` puis
  `ProviderIds.Imdb`. Un type ou un id non couvert est ignoré silencieusement.
- Une note est mise en file locale puis poussée ; en cas d'échec réseau, 429 ou
  5xx, l'entrée reste en file et sera retentée (3 essais au montage, 1 après une
  action utilisateur). Un 401 efface le token et laisse la file ; un 4xx
  permanent abandonne l'entrée.
- **Aucun pull** Simkl → Jellyfin, et **aucun scrobble** « vu » : ce serait un
  second écrivain de la vérité Jellyfin et un historique envoyé sans demande
  explicite. Un pull éventuel fera l'objet d'un incrément séparé, avec une règle
  de conflit écrite.

### UI

- Préférences → Connexions : bouton « Connecter Simkl », code utilisateur, URL
  de vérification complète (`verification_uri_complete`), compte à rebours,
  annulation, déconnexion.
- Détails : un indicateur discret quand des notes sont en attente.
- Les chaînes maison sont dans `app-strings.json` (`App.Simkl*`,
  `App.Connections`), en français et en anglais.

## Conséquences

- Le cœur reste 1:1 : sans plugin, aucune requête réseau vers Simkl et aucun
  contrôle supplémentaire.
- Seules des notes et des ids d'œuvres partent chez Simkl ; pas de nom
  d'utilisateur Jellyfin, pas d'historique de lecture.
- Les deux jetons sont des secrets d'utilisateur dans `localStorage` : une XSS
  sur l'origine pourrait les lire, comme tout token de session Jellyfin. Aucun
  secret n'est dans le dépôt, et `simkl_` rend une fuite détectable par les
  scanners de secrets de GitHub (révocation automatique).
- `appName` / `appVersion` locaux sont nommés `resolveAppName` /
  `resolveAppVersion` pour ne pas être comptés à tort comme une couverture des
  méthodes de même nom dans `PARITY.md`.
- Le `client_id` réel a été vérifié contre `POST /oauth2/device` (réponse avec
  `user_code` et `verification_uri_complete`). La preuve complète (approbation
  dans Connected Apps, note visible sur simkl.com) reste manuelle : les tests
  unitaires et e2e utilisent un `fetch` simulé et des routes Playwright.

## Rollback

Retirer `"simkl"` de `sveltefin.plugins` suffit : plus de rendu, plus de requête,
la session et la file restent locales et inertes. Sinon, revert de la PR : aucun
schéma serveur n'est touché et aucune note Jellyfin n'est modifiée par le plugin.
