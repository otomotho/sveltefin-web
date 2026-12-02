<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	const i18n = getI18nStore();

	/**
	 * Conserve la route bloquée dans le lien de connexion : après authentification,
	 * le login revient sur la page demandée au lieu de l'accueil.
	 */
	const loginHref = ((): string => {
		if (typeof window === 'undefined') return '#/login';

		const hash = window.location.hash;
		if (hash.length === 0 || hash.startsWith('#/login')) return '#/login';

		return `#/login?url=${encodeURIComponent(hash)}`;
	})();
</script>

<section class="state" aria-labelledby="connection-signed-out-title">
	<p class="eyebrow">{i18n.t('App.Session')}</p>
	<h1 id="connection-signed-out-title">{i18n.t('App.SignInRequired')}</h1>
	<p class="lede">{i18n.t('App.SignInHelp')}</p>
	<a class="state-action" href={loginHref}>{i18n.t('ButtonSignIn')}</a>
</section>

<style>
	.state {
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

	.state-action {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-24);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.state-action:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	@media (min-width: 640px) {
		.state {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.state {
			padding: var(--space-64) var(--space-32) var(--space-48);
		}
	}

	@media (min-width: 1920px) {
		.state-action {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
