<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	// Identifiants techniques invariants (pas de copie d'interface à traduire).
	const STACK = 'SvelteKit 3.4.1 · Svelte 5 · Vite 8';
	const FALLBACK_FILE = 'index.html';
	const BUILD_DIR = 'build/';
	const WEB_DIR = '/web';
	const CODE_CHECK = 'check';
	const CODE_LINT = 'lint';

	const i18n = getI18nStore();
</script>

<div class="page">
	<section class="hero" aria-labelledby="hero-title">
		<p class="eyebrow">{i18n.t('App.HomeEyebrow')}</p>
		<h1 id="hero-title">{i18n.t('App.HomeTitle')}</h1>
		<p class="lede">{i18n.t('App.HomeLede')}</p>
	</section>

	<section class="cards" aria-label={i18n.t('App.HomeCardsLabel')}>
		<article class="card">
			<span class="card-index" aria-hidden="true">01</span>
			<h2>{i18n.t('App.StaticBuild')}</h2>
			<p>
				{i18n.t('App.StaticBuildHelpPrefix')} <code>{FALLBACK_FILE}</code>
				{i18n.t('App.StaticBuildHelpMiddle')} <code>{BUILD_DIR}</code>
				{i18n.t('App.StaticBuildHelpSuffix')} <code>{WEB_DIR}</code>.
			</p>
		</article>

		<article class="card">
			<span class="card-index" aria-hidden="true">02</span>
			<h2>{i18n.t('App.DesignTokens')}</h2>
			<p>{i18n.t('App.DesignTokensHelp')}</p>
		</article>

		<article class="card">
			<span class="card-index" aria-hidden="true">03</span>
			<h2>{i18n.t('App.QualityGates')}</h2>
			<p>
				<code>{CODE_CHECK}</code>, <code>{CODE_LINT}</code>,
				{i18n.t('App.QualityGatesHelp')}
			</p>
		</article>
	</section>

	<footer class="footer">
		<p>{STACK}</p>
		<p>{i18n.t('App.FooterBuild')}</p>
	</footer>
</div>

<style>
	.page {
		display: flex;
		flex: 1;
		flex-direction: column;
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
		max-width: 20ch;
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

	.cards {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
		margin-top: var(--space-48);
		margin-bottom: var(--space-48);
	}

	.card {
		min-width: 0;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.card-index {
		display: block;
		margin-bottom: var(--space-24);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
	}

	.card h2 {
		margin: 0 0 var(--space-8);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.card p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: break-word;
	}

	.card code {
		padding: 0 var(--space-4);
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-12);
	}

	.footer {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-8) var(--space-24);
		margin-top: auto;
		padding-top: var(--space-24);
		border-top: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.footer p {
		margin: 0;
	}

	@media (min-width: 640px) {
		.page {
			padding-top: var(--space-64);
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 768px) {
		.cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
