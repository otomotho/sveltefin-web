<script lang="ts">
	// Restaure la position de scroll après le rendu de la route.
	//
	// Les écrans sont chargés à la demande : quand `apply()` connaît la cible, le
	// contenu de la route n'est pas encore monté et un `scrollTo` immédiat serait
	// tronqué par la hauteur du document. Ce composant est placé après le contenu de
	// chaque branche : son `$effect` s'exécute une fois le DOM de l'écran présent.
	//
	// Une seule frame ne suffit pas pour les écrans qui chargent leurs données
	// après le montage (fiche : `getItem`, sections, images) : la hauteur du
	// document grandit encore et `scrollTo` était tronqué → retour de lecture à 0
	// (audit P1-4). On retente tant que la cible n'est pas atteinte, dans une
	// fenêtre courte ; l'échéance évite de combattre un scroll manuel.
	const RETRY_DELAYS_MS = [0, 50, 120, 250, 450, 800, 1200] as const;

	let { y }: { y: number } = $props();

	$effect(() => {
		const target = Number.isFinite(y) ? Math.max(0, y) : 0;
		const timers: ReturnType<typeof setTimeout>[] = [];
		let settled = false;

		if (typeof window === 'undefined') return;

		const restore = (): void => {
			if (settled) return;
			window.scrollTo(0, target);

			// Cible atteinte (arrondis du navigateur tolérés) : on arrête. Tant que
			// le contenu n'est pas assez haut, `scrollY` reste en dessous et la
			// tentative suivante réessaie.
			if (Math.abs(window.scrollY - target) <= 2 || target === 0) settled = true;
		};

		for (const delay of RETRY_DELAYS_MS) {
			timers.push(setTimeout(restore, delay));
		}

		return () => {
			settled = true;
			for (const timer of timers) clearTimeout(timer);
		};
	});
</script>
