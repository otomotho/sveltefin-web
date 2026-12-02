<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	const i18n = getI18nStore();
</script>

<section class="state" role="status" aria-label={i18n.t('App.LoadingSession')}>
	<div class="skeleton" aria-hidden="true">
		<span class="line line-title"></span>
		<span class="line"></span>
		<span class="line line-short"></span>
	</div>
	<p class="visually-hidden">{i18n.t('App.LoadingSession')}</p>
</section>

<style>
	.state {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.skeleton {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		max-width: 62ch;
		min-height: calc(var(--space-48) * 3);
	}

	.line {
		display: block;
		height: var(--space-24);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.line-title {
		width: 60%;
		height: var(--space-32);
	}

	.line-short {
		width: 35%;
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 640px) {
		.state {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.state {
			padding: var(--space-64) var(--space-32) var(--space-48);
		}
	}
</style>
