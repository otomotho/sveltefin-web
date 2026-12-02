# Harnais de tests unitaires

`bun test --conditions browser` exécute `tests/unit/` (préload happy-dom + Svelte
dans `tests/bun-preload.ts`). `bun run test:coverage` ajoute le rapport de
couverture. Aucun test ne touche le réseau : MSW intercepte `fetch` et échoue sur
tout appel non déclaré.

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
