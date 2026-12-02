<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		available,
		onUpdate,
		onDismiss
	}: {
		available: boolean;
		onUpdate: () => void;
		onDismiss: () => void;
	} = $props();

	const i18n = getI18nStore();
</script>

{#if available}
	<section class="banner" role="status" aria-live="polite" data-testid="update-banner">
		<strong class="title">{i18n.t('App.UpdateTitle')}</strong>
		<span class="help">{i18n.t('App.UpdateHelp')}</span>
		<span class="actions">
			<button class="action action-primary" type="button" onclick={onUpdate}>
				{i18n.t('App.UpdateNow')}
			</button>
			<button class="action" type="button" onclick={onDismiss}>
				{i18n.t('App.UpdateLater')}
			</button>
		</span>
	</section>
{/if}

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8) var(--space-12);
		width: 100%;
		padding: var(--space-8) max(var(--space-16), var(--safe-area-right)) var(--space-8)
			max(var(--space-16), var(--safe-area-left));
		border-bottom: 1px solid var(--color-border);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.title {
		font-weight: var(--font-weight-bold);
	}

	.help {
		color: var(--color-text-muted);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-left: auto;
	}

	.action {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.action:hover {
		border-color: var(--color-accent);
	}

	.action-primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.action-primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	@media (min-width: 768px) {
		.banner {
			padding-right: max(var(--space-32), var(--safe-area-right));
			padding-left: max(var(--space-32), var(--safe-area-left));
		}
	}

	@media (min-width: 1920px) {
		.action {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
