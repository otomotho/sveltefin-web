<script lang="ts">
	/**
	 * Dialogue « Vous regardez toujours ? » (#42).
	 *
	 * Mêmes textes que la référence (`ConfirmStillWatching`,
	 * `ContinueWatching`, `StopWatching`). Le dialogue est modal : piège de
	 * tabulation, `Échap` équivaut à « Arrêter », focus initial sur
	 * « Continuer » pour relancer la lecture sans souris.
	 */
	import { tick } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		onContinue,
		onStop
	}: {
		open: boolean;
		onContinue: () => void;
		onStop: () => void;
	} = $props();

	const i18n = getI18nStore();

	let panel = $state<HTMLElement | null>(null);
	let continueButton = $state<HTMLButtonElement | null>(null);
	let previousFocus: HTMLElement | null = null;

	$effect(() => {
		if (!open) {
			previousFocus?.focus?.();
			previousFocus = null;
			return;
		}

		previousFocus =
			typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		void tick().then(() => continueButton?.focus());
	});

	function onKeyDown(event: KeyboardEvent): void {
		if (!open) return;

		if (event.key === 'Escape') {
			event.preventDefault();
			onStop();
			return;
		}

		trapTabKey(panel, event);
	}
</script>

{#if open}
	<div class="scrim" data-testid="still-watching" role="presentation" onkeydown={onKeyDown}>
		<div
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="still-watching-title"
			bind:this={panel}
			tabindex="-1"
		>
			<h2 id="still-watching-title">{i18n.t('ConfirmStillWatching')}</h2>
			<div class="actions">
				<button
					type="button"
					class="button secondary"
					data-testid="still-watching-stop"
					onclick={onStop}
				>
					{i18n.t('StopWatching')}
				</button>
				<button
					type="button"
					class="button primary"
					data-testid="still-watching-continue"
					bind:this={continueButton}
					onclick={onContinue}
				>
					{i18n.t('ContinueWatching')}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 1100;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-16);
		background: var(--color-scrim);
	}

	.dialog {
		width: 100%;
		max-width: 420px;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-card);
		color: var(--color-text);
		box-sizing: border-box;
	}

	.dialog:focus {
		outline: none;
	}

	h2 {
		margin: 0 0 var(--space-24);
		font-size: var(--font-size-20);
		line-height: 1.2;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-12);
	}

	.button {
		min-height: 44px;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.button:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	.secondary {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	@media (max-width: 420px) {
		.actions {
			flex-direction: column-reverse;
		}

		.button {
			width: 100%;
		}
	}
</style>
