<script lang="ts">
	/**
	 * Refus de lecture par la politique utilisateur (#42).
	 *
	 * Même message que le plugin `playAccessValidation` de la référence
	 * (`MessagePlayAccessRestricted`) : un contenu interdit n'affiche jamais une
	 * erreur technique ni un lecteur vide. Le lecteur n'est pas monté : la
	 * décision est prise avant la négociation.
	 */
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let { onBack }: { onBack?: () => void } = $props();

	const i18n = getI18nStore();
</script>

<div class="denied" data-testid="play-access-denied" role="alert">
	<div class="panel">
		<h1>{i18n.t('App.AccessDenied')}</h1>
		<p>{i18n.t('MessagePlayAccessRestricted')}</p>
		{#if onBack}
			<button type="button" class="button" onclick={onBack}>
				{i18n.t('ButtonBack')}
			</button>
		{/if}
	</div>
</div>

<style>
	.denied {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: calc(100vh - var(--app-header-offset, var(--header-height)));
		padding: var(--space-32) var(--space-16);
		box-sizing: border-box;
	}

	.panel {
		width: 100%;
		max-width: 480px;
		padding: var(--space-32);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		box-sizing: border-box;
	}

	h1 {
		margin: 0 0 var(--space-16);
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
	}

	p {
		margin: 0 0 var(--space-24);
		color: var(--color-text-muted);
		line-height: var(--line-height-body);
	}

	.button {
		min-height: var(--control-min);
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.button:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}
</style>
