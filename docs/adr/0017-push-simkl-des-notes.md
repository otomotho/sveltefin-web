# 0017 — Plugin Simkl : pousser les notes, jamais l'historique

- Statut : accepté
- Date : 2026-12-09
- Issue : #237

## Contexte

Le plugin `rating` (ADR-0016) note les films et séries dans Jellyfin, en entiers
1–10 : exactement l'échelle de `RatingItem.rating` chez Simkl. Thomas veut que
ses notes arrivent dans son tracker Simkl sans quitter l'interface.

Contraintes vérifiées dans `https://api.simkl.org/openapi.json` le 2026-12-08 :

- le **PIN flow** (`GET /oauth/pin`, puis `GET /oauth/pin/{user_code}`) ne
  demande que le `client_id`, sans `client_secret` ;
- chaque appel exige les paramètres de query `client_id`, `app-name`,
  `app-version`, et un header `User-Agent` ;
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
  même avec un token déjà stocké. Le `client_id` n'est pas un secret (il est
  public dans l'URL du PIN flow) ; il est donc dans `config.json`.
- Le plugin n'est monté que par les slots déclarés dans `plugins/index.ts` :
  `details-actions` (indicateur de file) et `preferences-section` (bloc
  « Connexions »). Aucune route n'est ajoutée.

### Token par utilisateur

Le token Simkl est stocké dans `localStorage` sous
`sveltefin.simkl.token.v1.<userId Jellyfin>`, et la file sous
`sveltefin.simkl.queue.v1.<userId>`. Deux comptes du même navigateur ne
partagent donc rien : ni token, ni notes en attente. Le token n'est jamais loggé,
ni envoyé ailleurs qu'à `api.simkl.com`.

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

- Préférences → Connexions : bouton « Connecter Simkl », code PIN, URL de
  vérification, compte à rebours, annulation, déconnexion.
- Détails : un indicateur discret quand des notes sont en attente.
- Les chaînes maison sont dans `app-strings.json` (`App.Simkl*`,
  `App.Connections`), en français et en anglais.

## Conséquences

- Le cœur reste 1:1 : sans plugin, aucune requête réseau vers Simkl et aucun
  contrôle supplémentaire.
- Seules des notes et des ids d'œuvres partent chez Simkl ; pas de nom
  d'utilisateur Jellyfin, pas d'historique de lecture.
- Le token est un secret d'utilisateur dans `localStorage` : une XSS sur
  l'origine pourrait le lire, comme tout token de session Jellyfin. Aucun secret
  n'est dans le dépôt.
- `appName` / `appVersion` locaux sont nommés `resolveAppName` /
  `resolveAppVersion` pour ne pas être comptés à tort comme une couverture des
  méthodes de même nom dans `PARITY.md`.
- Le `client_id` réel n'étant pas encore fourni, la preuve de bout en bout
  (PIN réel, note visible sur simkl.com) reste à faire ; les tests unitaires et
  e2e utilisent un `fetch` simulé et des routes Playwright.

## Rollback

Retirer `"simkl"` de `sveltefin.plugins` suffit : plus de rendu, plus de requête,
le token et la file restent locaux et inertes. Sinon, revert de la PR : aucun
schéma serveur n'est touché et aucune note Jellyfin n'est modifiée par le plugin.
