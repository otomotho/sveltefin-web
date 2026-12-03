<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		messageKey,
		emphasis = undefined
	}: {
		messageKey: string;
		emphasis?: string;
	} = $props();

	const i18n = getI18nStore();
	let box = $state<HTMLDivElement | null>(null);

	// Une erreur de validation ou d'enregistrement prend le focus : le lecteur
	// d'écran l'annonce et le clavier reste à portée de correction.
	$effect(() => {
		// La clé est lue pour relancer l'effet quand le message change.
		void messageKey;
		if (box) box.focus();
	});
</script>

<div class="wizard-alert" role="alert" tabindex="-1" bind:this={box} data-testid="wizard-error">
	{#if emphasis}
		<strong>{i18n.t(emphasis)}</strong>
	{/if}
	<p>{i18n.t(messageKey)}</p>
</div>

<style>
	.wizard-alert {
		margin: 0 0 var(--space-16);
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.wizard-alert:focus-visible {
		outline: 2px solid var(--color-danger);
		outline-offset: var(--space-4);
	}

	p {
		margin: 0;
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	strong {
		display: block;
		margin-bottom: var(--space-4);
		font-size: var(--font-size-16);
	}

	@media (min-width: 1920px) {
		p,
		strong {
			font-size: var(--font-size-20);
		}
	}
</style>
