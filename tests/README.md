# Harnais de tests unitaires

`bun test --conditions browser` exécute `tests/unit/` (préload happy-dom + Svelte
dans `tests/bun-preload.ts`). `bun run test:coverage` ajoute le rapport de
couverture. Aucun test ne touche le réseau : MSW intercepte `fetch` et échoue sur
tout appel non déclaré.

## Harnais e2e (Playwright)

`bun run test:e2e` démarre deux serveurs (voir `playwright.config.ts`) :

- le build statique servi par `tests/serve-static.ts` sur le port 4173. C'est un
  serveur `node:http` asynchrone : `python3 -m http.server` ne traite qu'une
  requête à la fois et saturait sous parallélisme maximal (#139) ;
- un serveur de dev Vite sur 4174 pour les états internes `#/_states`.

Les ports sont partagés par tous les worktrees. La readiness du serveur statique
porte l'identité du worktree (`/__e2e/ready?worktree=…`) : Playwright ne réutilise
que le serveur de ce checkout. Si le port appartient à un autre worktree, le
pré-contrôle échoue avant le build en donnant le pid à arrêter. Le serveur répond
404 explicitement sur un fichier absent (aucun fallback SPA : le routage est en
hash).

Pour répéter la suite et vérifier l'absence de `ERR_CONNECTION_REFUSED` :

```sh
node tests/e2e-repeat.ts --runs 20
```

## Ajouter un handler MSW

Les handlers par défaut servent les fixtures de `tests/fixtures/api/`. Pour un
test qui a besoin d'une autre réponse, remplacer le handler localement :

```ts
import { jellyfinHandlers, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi(); // une fois en haut du fichier

server.use(
	jellyfinHandlers.items({ Items: [makeItem({ Name: 'Seul film' })], TotalRecordCount: 1 })
);
```

`afterEach` restaure les handlers par défaut : un `server.use` ne fuit pas vers
le test suivant. Pour un nouveau endpoint, ajouter une fabrique dans
`jellyfinHandlers` (`tests/helpers/msw.ts`) et l'inclure dans `defaultHandlers`.

## Ajouter une factory

`tests/factories/index.ts` expose `makeItem`, `makeLibrary`, `makeUser` et
`makePlaybackInfo`. Les overrides sont typés `DeepPartial<T>` : les objets
imbriqués sont fusionnés, les tableaux remplacés.

```ts
const movie = makeItem({ Name: 'Dune: Part Two', ProductionYear: 2024 });
const source = makePlaybackInfo({ PlaySessionId: 'session-test' });
```

Une propriété absente du modèle `@jellyfin/sdk` est refusée à la compilation.

## Ajouter un test

1. Créer `tests/unit/<sujet>.test.ts` (seul ce dossier est scanné).
2. Si le test parle à l'API, appeler `setupJellyfinApi()` au niveau du fichier.
3. Rendre un composant avec `renderWithProviders(Component, { props, providers })`
   depuis `tests/helpers/render.ts` : le thème est appliqué, l'i18n est installée en
   français par `tests/bun-preload.ts`, et `providers.beforeRender` permet d'installer un
   contexte local (routeur, autre locale).

```ts
import { describe, expect, it } from 'bun:test';
import Shelf from '../fixtures/MediaShelf.svelte';
import { JELLYFIN_ORIGIN, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

it('affiche les items', async () => {
	const view = await renderWithProviders(Shelf, {
		props: { url: `${JELLYFIN_ORIGIN}/Users/demo/Items` }
	});
	expect(await view.findAllByTestId('shelf-item')).toHaveLength(3);
});
```

Les fixtures (`tests/fixtures/api/`) sont des littéraux `satisfies` les modèles
du SDK : renommer ou inventer un champ casse `bun run check`.
