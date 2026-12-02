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
