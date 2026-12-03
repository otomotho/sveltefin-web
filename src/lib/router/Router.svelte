<script lang="ts">
	import { onMount } from 'svelte';

	import RouteBoundary from '#lib/ui/states/RouteBoundary.svelte';

	import FallbackPlaceholder from './FallbackPlaceholder.svelte';
	import DetailsPage from '#lib/details/DetailsPage.svelte';
	import HomePage from '#lib/home/HomePage.svelte';
	import MediaGridPage from '#lib/media-grid/MediaGridPage.svelte';
	import MusicPage from '#lib/music/MusicPage.svelte';
	import RoutePlaceholder from './RoutePlaceholder.svelte';
	import ListPage from '#lib/media-list/ListPage.svelte';
	import LoginPage from '#lib/login/LoginPage.svelte';
	import SearchPage from '#lib/search/SearchPage.svelte';
	import { resolveLocation, type Resolution } from './match.js';
	import { ScrollMemory } from './scroll.js';

	const scrollMemory = new ScrollMemory();
	// Démonstration interne des états : jamais disponible dans un build de production.
	const statesPreviewEnabled = import.meta.env.DEV;

	function readHash(): string {
		return typeof window === 'undefined' ? '' : window.location.hash;
	}

	function canonicalize(next: Resolution): void {
		if (typeof window === 'undefined') return;
		if (next.canonicalHash === window.location.hash) return;
		window.history.replaceState(window.history.state, '', next.canonicalHash);
	}

	let resolution = $state<Resolution>(resolveLocation(readHash()));

	onMount(() => {
		const { history } = window;
		if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

		canonicalize(resolution);
		let activeKey = resolution.canonicalHash;

		function apply(hash: string): void {
			const next = resolveLocation(hash);
			scrollMemory.save(activeKey, window.scrollY);
			resolution = next;
			activeKey = next.canonicalHash;
			canonicalize(next);

			const target = scrollMemory.restore(next.canonicalHash) ?? 0;
			const restore = (): void => {
				if (typeof window.scrollTo === 'function') window.scrollTo(0, target);
			};

			if (typeof window.requestAnimationFrame === 'function') {
				window.requestAnimationFrame(restore);
			} else {
				restore();
			}
		}

		function onHashChange(): void {
			apply(window.location.hash);
		}

		window.addEventListener('hashchange', onHashChange);
		// Les entrées créées par `history.pushState` (filtres d'une grille) ne
		// déclenchent pas `hashchange` en revenant : `popstate` couvre le retour
		// arrière et le retour avant sur tous les types d'entrée.
		window.addEventListener('popstate', onHashChange);
		return () => {
			window.removeEventListener('hashchange', onHashChange);
			window.removeEventListener('popstate', onHashChange);
		};
	});
</script>

{#key resolution.canonicalHash}
	<RouteBoundary>
		{#if statesPreviewEnabled && resolution.kind === 'fallback' && resolution.path === '_states'}
			<!-- Page interne de démonstration des états (M1) : _states n'est pas une route Jellyfin. -->
			{#await import('#lib/ui/states/StatesPreview.svelte') then { default: StatesPreview }}
				<StatesPreview scenario={resolution.rawQuery.get('scenario')} />
			{/await}
		{:else if resolution.kind === 'route'}
			{#if resolution.route.id === 'home'}
				<HomePage />
			{:else if resolution.route.id === 'login'}
				<LoginPage query={Object.fromEntries(resolution.rawQuery.entries())} />
			{:else if resolution.route.id === 'details'}
				<DetailsPage itemId={String(resolution.query.id ?? '')} />
			{:else if resolution.route.id === 'list'}
				<ListPage
					parentId={typeof resolution.query.parentId === 'string'
						? resolution.query.parentId
						: null}
					type={typeof resolution.query.type === 'string' ? resolution.query.type : null}
				/>
			{:else if resolution.route.id === 'tv'}
				<MediaGridPage routeId="tv" />
			{:else if resolution.route.id === 'search'}
				<SearchPage
					parentId={typeof resolution.query.parentId === 'string'
						? resolution.query.parentId
						: null}
					collectionType={typeof resolution.query.collectionType === 'string'
						? resolution.query.collectionType
						: null}
					initialQuery={typeof resolution.query.query === 'string' ? resolution.query.query : ''}
				/>
			{:else if resolution.route.id === 'movies'}
				<MediaGridPage routeId="movies" />
			{:else if resolution.route.id === 'mixed'}
				<MediaGridPage routeId="mixed" />
			{:else if resolution.route.id === 'homevideos'}
				<MediaGridPage routeId="homevideos" />
			{:else if resolution.route.id === 'boxsets'}
				<MediaGridPage routeId="boxsets" />
			{:else if resolution.route.id === 'musicvideos'}
				<MediaGridPage routeId="musicvideos" />
			{:else if resolution.route.id === 'playlists'}
				<MediaGridPage routeId="playlists" />
			{:else if resolution.route.id === 'books'}
				<MediaGridPage routeId="books" />
			{:else if resolution.route.id === 'music'}
				<MusicPage />
			{:else}
				<RoutePlaceholder {resolution} />
			{/if}
		{:else}
			<FallbackPlaceholder path={resolution.path} hash={resolution.normalizedHash} />
		{/if}
	</RouteBoundary>
{/key}
