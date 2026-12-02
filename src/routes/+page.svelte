<script lang="ts">
	import { applyTheme, persistTheme, readTheme, toggleTheme, type Theme } from '#lib/theme.js';

	const initialTheme = readTheme();
	let theme = $state<Theme>(initialTheme);

	// Pose l'attribut explicite dès l'initialisation : le thème courant est lisible dans le
	// DOM et le bouton bascule toujours depuis un état connu (le script de app.html évite
	// le flash avant hydratation).
	if (typeof document !== 'undefined') applyTheme(initialTheme);

	function handleToggle(): void {
		theme = toggleTheme(theme);
		applyTheme(theme);
		persistTheme(theme);
	}
</script>

<div class="shell">
	<header class="topbar">
		<div class="brand">
			<span class="brand-mark" aria-hidden="true">S</span>
			<span class="brand-name">Sveltefin</span>
		</div>

		<button
			class="theme-toggle"
			type="button"
			onclick={handleToggle}
			aria-pressed={theme === 'light'}
			aria-label={`Activer le thème ${theme === 'dark' ? 'clair' : 'sombre'}`}
		>
			{#if theme === 'dark'}
				<svg
					viewBox="0 0 24 24"
					width="20"
					height="20"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					aria-hidden="true"
					focusable="false"
				>
					<circle cx="12" cy="12" r="4" />
					<path
						d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"
					/>
				</svg>
			{:else}
				<svg
					viewBox="0 0 24 24"
					width="20"
					height="20"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7Z" />
				</svg>
			{/if}
		</button>
	</header>

	<main class="page">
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
					Échelle 4 px, typographie 12 → 40, thèmes sombre et clair pilotés par variables CSS, avec
					un focus clavier toujours visible.
				</p>
			</article>

			<article class="card">
				<span class="card-index" aria-hidden="true">03</span>
				<h2>Portes opérationnelles</h2>
				<p>
					<code>check</code>, <code>lint</code>, bun test et Playwright : les garde-fous tournent
					dès le premier écran, avant la moindre fonctionnalité produit.
				</p>
			</article>
		</section>
	</main>

	<footer class="footer">
		<p>SvelteKit 3.4.1 · Svelte 5 · Vite 8</p>
		<p>Build statique · SSR désactivé · hash routing à venir</p>
	</footer>
</div>

<style>
	.shell {
		display: flex;
		flex-direction: column;
		min-height: 100vh;
		min-height: 100dvh;
	}

	.topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-16) var(--space-16) 0;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-12);
		min-width: 0;
	}

	.brand-mark {
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: 1;
		flex: none;
	}

	.brand-name {
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		letter-spacing: -0.01em;
	}

	.theme-toggle {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		cursor: pointer;
		transition:
			background-color var(--transition-fast),
			border-color var(--transition-fast),
			color var(--transition-fast);
	}

	.theme-toggle:hover {
		background: var(--color-surface-raised);
		border-color: var(--color-accent);
	}

	.page {
		flex: 1;
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.eyebrow {
		margin: 0 0 var(--space-12);
		color: var(--color-accent);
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
		color: var(--color-accent);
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
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) var(--space-32);
		border-top: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.footer p {
		margin: 0;
	}

	@media (min-width: 640px) {
		.topbar {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page {
			padding-top: var(--space-64);
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}

		.footer {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 768px) {
		.cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.topbar {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}

		.page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}

		.footer {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
