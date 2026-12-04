<script lang="ts">
	import { onMount } from 'svelte';

	import RouteBoundary from '#lib/ui/states/RouteBoundary.svelte';

	import FallbackPlaceholder from './FallbackPlaceholder.svelte';
	import RoutePlaceholder from './RoutePlaceholder.svelte';
	import ScreenHost from './ScreenHost.svelte';
	import ScrollRestore from './ScrollRestore.svelte';
	import { resolveLocation, type Resolution } from './match.js';
	import { getScreenEntry } from './screens.js';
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
	// Cible de scroll de la route courante ; appliquée par `ScrollRestore`, après le
	// montage du contenu (les écrans sont chargés à la demande).
	let scrollTarget = $state(0);

	onMount(() => {
		const { history } = window;
		if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

		canonicalize(resolution);
		let activeKey = resolution.canonicalHash;
		let activeRouteId = resolution.kind === 'route' ? resolution.route.id : null;

		/** Après une navigation SPA, l'ancien écran est démonté et le focus tombe
		 *  sur `<body>` : on le ramène sur `<main>` (`tabindex="-1"`), cible
		 *  standard. Un écran qui a déjà posé son focus (champ de recherche,
		 *  dialogue) garde la main. Le premier essai est synchrone (le focus ne
		 *  doit pas dépendre d'une frame) ; le second couvre un écran qui le
		 *  remettrait sur `body` en se démontant. */
		function restoreFocus(): void {
			const focusMain = (): void => {
				const main = document.getElementById('main-content');
				const active = document.activeElement;
				if (!main || (active && active !== document.body && main.contains(active))) return;
				main.focus({ preventScroll: true });
			};

			focusMain();
			requestAnimationFrame(() => {
				if (document.activeElement === document.body) focusMain();
			});
		}

		function apply(hash: string): void {
			const next = resolveLocation(hash);
			const nextRouteId = next.kind === 'route' ? next.route.id : null;
			const routeChanged = nextRouteId !== activeRouteId;
			// `hashchange` et `popstate` peuvent décrire la même navigation : ne
			// sauvegarde la position de l'ancienne route qu'au vrai changement de clé,
			// sinon le second événement écraserait la position mémorisée par le premier
			// (scrollY n'est pas encore restauré) avec 0.
			if (next.canonicalHash !== activeKey) {
				scrollMemory.save(activeKey, window.scrollY);
				activeKey = next.canonicalHash;
			}
			activeRouteId = nextRouteId;
			resolution = next;
			canonicalize(next);

			scrollTarget = scrollMemory.restore(next.canonicalHash) ?? 0;
			if (routeChanged) restoreFocus();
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
				<ScrollRestore y={scrollTarget} />
			{/await}
		{:else if resolution.kind === 'route'}
			{@const screen = getScreenEntry(resolution.route.id)}
			{#if screen}
				<!-- Écran enregistré dans `screens.ts` : chargement à la demande, attente,
				     erreur et reprise gérées par `ScreenHost`. Ajouter un écran ne touche
				     pas ce fichier. -->
				<ScreenHost entry={screen} {resolution} {scrollTarget} />
			{:else}
				<!-- Placeholder explicite : route d'écran pas encore livrée (`SCREEN_PLACEHOLDERS`)
				     ou route auxiliaire non-écran (`configurationpage`).
				     Le générateur garantit qu'aucune route d'écran n'arrive ici par oubli. -->
				<RoutePlaceholder {resolution} />
				<ScrollRestore y={scrollTarget} />
			{/if}
		{:else}
			<FallbackPlaceholder path={resolution.path} hash={resolution.normalizedHash} />
			<ScrollRestore y={scrollTarget} />
		{/if}
	</RouteBoundary>
{/key}
