<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		active = false,
		onclick = undefined,
		label = undefined
	}: {
		/** Vrai quand une session Cast est connectée : le bouton reste visible. */
		active?: boolean;
		onclick?: () => void;
		label?: string;
	} = $props();

	const i18n = getI18nStore();
</script>

<button
	type="button"
	class="cast-button"
	class:active
	data-testid="cast-button"
	aria-label={label ?? i18n.t('App.CastButton')}
	aria-pressed={active}
	title={label ?? i18n.t('App.CastButton')}
	{onclick}
>
	<!-- Icône Cast canonique : écran + ondes concentriques, distincte de PiP. -->
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path class="screen" d="M3 5h18v14h-7" />
		<path class="wave" d="M2 21h2a2 2 0 00-2-2v2zM2 17v2a4 4 0 014 4h2a6 6 0 00-6-6z" />
		<path class="wave" d="M2 12v3h3a3 3 0 00-3-3zM2 7v3a8 8 0 018 8h3A11 11 0 002 7z" />
	</svg>
</button>

<style>
	.cast-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--color-osd-text);
		cursor: pointer;
	}

	.cast-button.active {
		color: var(--color-osd-accent);
		background: var(--color-osd-hover);
	}

	.cast-button svg {
		width: var(--space-24);
		height: var(--space-24);
	}

	.cast-button .screen {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.cast-button .wave {
		fill: currentColor;
		stroke: none;
	}

	.cast-button:hover {
		background: var(--color-osd-hover);
	}

	.cast-button:focus-visible {
		outline: 2px solid var(--color-osd-focus);
		outline-offset: 2px;
	}

	@media (min-width: 1500px) {
		.cast-button {
			width: var(--control-tv);
			height: var(--control-tv);
		}

		.cast-button svg {
			width: var(--space-32);
			height: var(--space-32);
		}
	}
</style>
