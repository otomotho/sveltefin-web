# 0016 — Note par étoiles : plugin interne, cœur 1:1

- Statut : accepté
- Date : 2026-12-07
- Issue : #231

## Contexte

La release `jellyfin/jellyfin-web@12.4.0` (`0a580ce`) a retiré les boutons
like/dislike : son apiclient ne connaît plus que `updateUserItemRating(likes:
boolean)`, et aucun écran ne l'appelle. Thomas veut une note par étoiles, et un
jour la synchroniser avec Simkl.

La spec OpenAPI de Simkl (`api.simkl.org/openapi.json`) fixe la contrainte :
`RatingItem.rating` est un **entier de 1 à 10**. Les valeurs hors bornes (0, 11,
négatif) sont **silencieusement ignorées**, et un retrait passe par
`POST /sync/ratings/remove`, jamais par 0. Simkl note les `movies`, les `shows`
et les `anime`, **pas les épisodes**.

Décision d'architecture : la note ne vit **pas dans le cœur**. Le cœur doit
rester aligné sur la release et ne pas dépendre des développeurs de
`jellyfin-web` ; tout ajout hors release va dans un **plugin interne**, activé
par configuration et désactivable.

## Décision

### Plugins internes

`src/lib/plugins/` est le point d'extension unique des ajouts hors release :

- `types.ts` — `SveltefinPlugin { id, description, slot, component }`, un seul
  slot `details-actions` aujourd'hui ;
- `registry.ts` — **pur, sans réseau ni état** : `enabledPlugins(config,
  available)` lit `config.sveltefin.plugins`, rend les plugins connus dans
  l'ordre déclaré, ignore un id inconnu en le signalant (diagnostic retourné,
  pas d'exception), et rend `[]` si la clé est absente ou vide. La liste
  disponible est passée en argument pour que le registre ne tire pas le code
  des plugins dans le bundle ;
- `index.ts` — liste **statique** des plugins embarqués (`rating`), composant
  importé au build ;
- `runtime.svelte.ts` — état réactif alimenté une fois au boot par
  `config.json`, testable sans fetch via `setPluginConfig` / `resetPlugins`.

**Ce ne sont pas des plugins tiers installables.** Aucun code n'est chargé
depuis la configuration : `config.json` choisit seulement quels plugins
embarqués sont actifs. Une config ne peut donc pas exécuter du code arbitraire.

Activation dans `static/config.json`, à côté de la clé `plugins` de la
référence (qui n'est pas touchée) :

```json
{ "sveltefin": { "plugins": ["rating"] } }
```

Absent ou vide ⇒ aucun plugin ⇒ cœur strictement 1:1. Désactiver = retirer
l'id.

### Le plugin `rating`

- **Échelle stockée : entiers 1–10**, sans conversion. Cinq étoiles, deux crans
  par étoile (gauche = `2k−1`, droite = `2k`). Ce que l'utilisateur choisit est
  exactement ce que Simkl acceptera ; un pont futur est une copie directe.
- **Retrait** : Jellyfin représente « non noté » par `Rating: 0`. L'UI envoie
  0 quand l'utilisateur reclique le cran actif ou utilise « Retirer la note ».
  Le pont Simkl futur devra traduire ce 0 en `POST /sync/ratings/remove`
  (Simkl ignorerait un rating à 0).
- **Périmètre** : uniquement `Type === 'Movie'` et `Type === 'Series'`. Sur un
  épisode, le plugin ne rend rien : Simkl ne note pas les épisodes.
- **Seuil Jellyfin** : une note ≥ 7 est « aimée » (`Rating ≥ 6,5` ⇒
  `Likes: true`), une note ≤ 6 ne l'est pas.
- **UI** : la rangée d'étoiles est un seul `role="slider"` (`aria-label`
  « Votre note », `aria-valuemin=1`, `aria-valuemax=10`, `aria-valuenow`,
  `aria-valuetext` « n sur 10 »). La position X choisit le demi-cran (gauche
  d'une étoile = `2k−1`, droite = `2k`), donc aucun nœud par valeur. Flèches =
  ±1, `Home` = 1, `End` = 10, `Delete`/`Retour arrière` retirent. Trois nœuds
  focusables au plus : le slider, la valeur numérique (« 7/10 », clic = retrait)
  et le bouton « Retirer la note ». Rangée ≥ 44 px, demi-étoiles de 24 px de
  large sur mobile. Pendant l'action, le slider est `aria-disabled` (pas
  `disabled`) pour ne pas perdre le focus clavier.
- **Écriture optimiste** : le cran bascule immédiatement, revient en arrière et
  affiche un message si le serveur refuse.

### Mesures sur Jellyfin 12.4.0

Mesuré le 2026-12-07 sur une instance 12.4.0 réelle :

- `POST /UserItems/{itemId}/UserData?userId=…` avec `{"Rating": n}` fonctionne ;
  `n` accepté de 0 à 10 (11 et -1 rendent **HTTP 400**) ;
- les décimales sont acceptées (9,5 persisté) — nous n'en envoyons pas ;
- `Rating: null` est équivalent à 0 ;
- `GET /Items?Fields=UserData` renvoie `UserData.Rating` ;
- `Rating ≥ 6,5` force `Likes: true` (6,4 = false, 6,5 = true).

La release n'appelle jamais cet endpoint : c'est une **extension** au contrat,
déclarée dans `parity/api-extensions.json` (méthode `setUserItemRating`).

## Conséquences

- Le cœur ne connaît plus la note : `DetailsStore` n'a ni `rating`, ni
  `setRating`, ni `toggleRating`, et `DetailsApi` n'inclut pas
  `setUserItemRating`. `DetailsHero` ne garde que lu/favori et rend le slot des
  plugins actifs ; sans plugin, aucun contrôle n'est produit.
- `setUserItemRating` reste dans `src/lib/api/domains/items.ts` (extension de
  contrat) : c'est le plugin qui l'appelle.
- Le rapport d'identité reste à **5 écarts justifiés** ; le harnais de contrat
  gagne un scénario `setUserItemRating` (pose 8, relit `Rating: 8` **et**
  `Likes: true`, pose 3 → `Likes: false`, remet 0).
- Le test négatif du registre et le test e2e « config sans plugin » protègent
  la promesse cœur 1:1 : ni `details-rating`, ni « Noter … sur 10 ».

## Rollback

Désactiver suffit : retirer `"rating"` de `sveltefin.plugins` rend le cœur 1:1
au prochain chargement, sans redéploiement de code. Sinon, revert de la PR :
aucun schéma serveur n'est touché, les notes sont des `UserData.Rating`
standard remises à 0 par le même endpoint.
