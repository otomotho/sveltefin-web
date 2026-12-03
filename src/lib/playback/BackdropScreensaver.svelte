<script lang="ts">
	/**
	 * Diaporama de fonds de l'écran de veille (#42).
	 *
	 * Équivalent du `slideshow` de `backdropScreensaver`, cadencé par
	 * `backdropScreensaverInterval` (secondes) : images pleine page, titre de
	 * l'item en incrustation. Aucun défilement, aucune barre de contrôle.
	 */
	import type { BackdropSlide } from './screensaver.js';

	let {
		slides,
		intervalMs
	}: {
		slides: readonly BackdropSlide[];
		intervalMs: number;
	} = $props();

	let index = $state(0);

	const current = $derived(slides[index] ?? slides[0] ?? null);

	$effect(() => {
		// Une nouvelle série de slides repart de la première.
		void slides;
		index = 0;
	});

	$effect(() => {
		if (slides.length <= 1 || !(intervalMs > 0)) return;

		const handle = setInterval(() => {
			index = (index + 1) % slides.length;
		}, intervalMs);

		return () => clearInterval(handle);
	});
</script>

{#if current}
	<div class="backdrop" data-testid="screensaver-backdrop">
		<img
			class="image"
			src={current.url}
			alt=""
			width="1920"
			height="1080"
			decoding="async"
			data-testid="screensaver-image"
		/>
		<div class="scrim"></div>
		<div class="caption">
			<p class="title" data-testid="screensaver-title">{current.title}</p>
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: absolute;
		inset: 0;
		overflow: hidden;
		background: var(--color-bg);
	}

	.image {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: linear-gradient(
			to top,
			color-mix(in srgb, var(--color-bg) 88%, transparent) 0%,
			color-mix(in srgb, var(--color-bg) 28%, transparent) 45%,
			transparent 100%
		);
	}

	.caption {
		position: absolute;
		inset: auto 0 0;
		padding: var(--space-32);
		padding-bottom: calc(var(--space-32) + var(--safe-area-bottom));
	}

	.title {
		margin: 0;
		color: var(--color-osd-text);
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		font-weight: var(--font-weight-bold);
		text-shadow: 0 2px 12px color-mix(in srgb, var(--color-bg) 85%, transparent);
	}

	@media (min-width: 1024px) {
		.caption {
			padding: var(--space-48);
			padding-bottom: calc(var(--space-48) + var(--safe-area-bottom));
		}

		.title {
			font-size: var(--font-size-40);
		}
	}
</style>
