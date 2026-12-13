<script lang="ts">
	/**
	 * Index alphabétique de la grille (P2 de l'audit, `alphaPicker` de la
	 * référence) : une lettre filtre par `NameStartsWith`, un second clic sur la
	 * même lettre retire le filtre. `#` couvre chiffres et symboles : le serveur
	 * reçoit la valeur telle quelle, le tri du serveur décide du reste.
	 */
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		value = null,
		onSelect
	}: {
		value?: string | null;
		onSelect: (letter: string | null) => void;
	} = $props();

	const i18n = getI18nStore();
	const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'] as const;

	function select(letter: string): void {
		onSelect(value === letter ? null : letter);
	}
</script>

<nav class="alpha-picker" aria-label={i18n.t('App.FilterByLetter')} data-testid="media-grid-alpha">
	{#each LETTERS as letter (letter)}
		<button
			type="button"
			class="alpha-letter"
			aria-pressed={value === letter}
			data-alpha={letter}
			onclick={() => select(letter)}
		>
			{letter}
		</button>
	{/each}
</nav>

<style>
	.alpha-picker {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		margin-bottom: var(--space-16);
	}

	.alpha-letter {
		min-inline-size: var(--space-32);
		min-block-size: var(--space-32);
		padding: 0 var(--space-4);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.alpha-letter:hover {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.alpha-letter[aria-pressed='true'] {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}
</style>
