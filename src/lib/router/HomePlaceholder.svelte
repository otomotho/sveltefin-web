<div class="page">
	<section class="hero" aria-labelledby="hero-title">
		<p class="eyebrow">M0 — Fondations &amp; harnais</p>
		<h1 id="hero-title">Squelette prêt pour la parité.</h1>
		<p class="lede">
			Une SPA statique, des tokens et des portes de qualité. Aucun écran produit n’est encore
			branché : ce banc vérifie le cadre avant la première fonctionnalité.
		</p>
	</section>

	<section class="cards" aria-label="Ce que le squelette fournit">
		<article class="card">
			<span class="card-index" aria-hidden="true">01</span>
			<h2>Build statique</h2>
			<p>
				SPA sans SSR, fallback <code>index.html</code> et assets relatifs : le dossier
				<code>build/</code> se dépose tel quel dans <code>/web</code>.
			</p>
		</article>

		<article class="card">
			<span class="card-index" aria-hidden="true">02</span>
			<h2>Tokens de design</h2>
			<p>
				Échelle 4 px, typographie 12 → 40, thèmes sombre et clair pilotés par variables CSS, avec un
				focus clavier toujours visible.
			</p>
		</article>

		<article class="card">
			<span class="card-index" aria-hidden="true">03</span>
			<h2>Portes opérationnelles</h2>
			<p>
				<code>check</code>, <code>lint</code>, bun test et Playwright : les garde-fous tournent dès
				le premier écran, avant la moindre fonctionnalité produit.
			</p>
		</article>
	</section>

	<footer class="footer">
		<p>SvelteKit 3.4.1 · Svelte 5 · Vite 8</p>
		<p>Build statique · SSR désactivé · hash routing actif</p>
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
