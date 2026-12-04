<script lang="ts">
	/**
	 * Message d'échec des actions utilisateur (#43).
	 *
	 * Le store a déjà rétabli l'état optimiste ; ce bandeau explique que la
	 * bascule n'a pas été enregistrée et laisse le bouton pour le fermer.
	 */
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getUserDataStore } from './store.svelte.js';

	const i18n = getI18nStore();
	const userData = getUserDataStore();
</script>

{#if userData.error}
	<div class="alert" role="alert" data-testid="user-action-error">
		<p class="message">{i18n.t('App.UserActionError')}</p>
		<button
			class="dismiss"
			type="button"
			aria-label={i18n.t('App.Close')}
			title={i18n.t('App.Close')}
			onclick={() => userData.dismissError()}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
		</button>
	</div>
{/if}

<style>
	.alert {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		width: 100%;
		max-width: var(--content-max);
		margin: var(--space-12) auto;
		padding: var(--space-8) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.message {
		margin: 0;
		min-width: 0;
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.dismiss {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: var(--space-32);
		height: var(--space-32);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--color-text);
		cursor: pointer;
	}

	.dismiss svg {
		width: var(--space-16);
		height: var(--space-16);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.dismiss:hover {
		background: var(--color-surface-raised);
	}

	.dismiss:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
