<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		onPrevious = undefined,
		onNext,
		nextLabel = undefined,
		nextType = 'submit',
		busy = false
	}: {
		onPrevious?: () => void;
		onNext?: () => void;
		nextLabel?: string;
		nextType?: 'submit' | 'button';
		busy?: boolean;
	} = $props();

	const i18n = getI18nStore();
	const label = $derived(nextLabel ?? i18n.t('Next'));
</script>

<div class="wizard-nav">
	{#if onPrevious}
		<button type="button" class="secondary" onclick={onPrevious} disabled={busy}>
			<span aria-hidden="true">←</span>
			{i18n.t('Previous')}
		</button>
	{/if}

	<button type={nextType} class="primary" onclick={onNext} disabled={busy} aria-busy={busy}>
		{label}
		<span aria-hidden="true">→</span>
	</button>
</div>

<style>
	.wizard-nav {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		justify-content: flex-end;
		margin-top: var(--space-24);
	}

	button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.primary {
		border: 1px solid var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.primary:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.secondary {
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.secondary:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: var(--space-4);
	}

	@media (max-width: 480px) {
		.wizard-nav {
			justify-content: stretch;
		}

		button {
			flex: 1;
			justify-content: center;
		}
	}

	@media (min-width: 1920px) {
		button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
