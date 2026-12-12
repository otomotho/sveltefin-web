<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	const i18n = getI18nStore();
</script>

<!-- 404 utilisateur : aucun dump d'URL, et un `<section>` (pas un second `<main>`)
     pour rester sous la zone de contenu du shell. -->
<section class="not-found" data-testid="route-fallback" aria-labelledby="not-found-title">
	<p class="eyebrow">{i18n.t('HeaderNavigation')}</p>
	<h1 id="not-found-title">{i18n.t('App.PageNotFound')}</h1>
	<p class="lede">{i18n.t('App.PageNotFoundHelp')}</p>
	<a class="home-link" href="#/home">{i18n.t('App.GoHome')}</a>
</section>

<style>
	.not-found {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.eyebrow {
		margin: 0 0 var(--space-12);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.lede {
		max-width: 62ch;
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-20);
	}

	.home-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-32);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.home-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 640px) {
		.not-found {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.not-found {
			padding: var(--space-64) var(--space-32) var(--space-48);
		}
	}

	@media (min-width: 1920px) {
		.home-link {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
