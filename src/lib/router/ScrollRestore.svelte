<script lang="ts">
	// Restaure la position de scroll après le rendu de la route.
	//
	// Les écrans sont chargés à la demande : quand `apply()` connaît la cible, le
	// contenu de la route n'est pas encore monté et un `scrollTo` immédiat serait
	// tronqué par la hauteur du document. Ce composant est placé après le contenu de
	// chaque branche : son `$effect` s'exécute une fois le DOM de l'écran présent.
	let { y }: { y: number } = $props();

	$effect(() => {
		const target = y;
		const restore = (): void => {
			if (typeof window.scrollTo === 'function') window.scrollTo(0, target);
		};

		if (typeof window.requestAnimationFrame === 'function') {
			const frame = window.requestAnimationFrame(restore);
			return () => window.cancelAnimationFrame(frame);
		}

		restore();
	});
</script>
