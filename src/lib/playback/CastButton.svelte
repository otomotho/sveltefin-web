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
	{onclick}
>
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path d="M2 8.5V6a2 2 0 012-2h16a2 2 0 012 2v12a2 2 0 01-2 2h-6" />
		<path d="M2 12.5a7.5 7.5 0 017.5 7.5M2 16.5a3.5 3.5 0 013.5 3.5M2.5 20.5h.01" />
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
	}

	.cast-button svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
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
