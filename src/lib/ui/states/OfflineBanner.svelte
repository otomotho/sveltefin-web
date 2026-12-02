<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let { online }: { online: boolean } = $props();

	const i18n = getI18nStore();
</script>

{#if !online}
	<section class="banner" role="status" aria-live="polite" data-testid="offline-banner">
		<strong class="title">{i18n.t('App.OfflineTitle')}</strong>
		<span class="help">{i18n.t('App.OfflineHelp')}</span>
	</section>
{/if}

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-4) var(--space-12);
		width: 100%;
		padding: var(--space-8) max(var(--space-16), var(--safe-area-right)) var(--space-8)
			max(var(--space-16), var(--safe-area-left));
		border-bottom: 1px solid var(--color-border);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.title {
		font-weight: var(--font-weight-bold);
	}

	.help {
		color: var(--color-text-muted);
	}

	@media (min-width: 768px) {
		.banner {
			padding-right: max(var(--space-32), var(--safe-area-right));
			padding-left: max(var(--space-32), var(--safe-area-left));
		}
	}
</style>
