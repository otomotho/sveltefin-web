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

<style>
	.theme-toggle {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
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

	@media (min-width: 1920px) {
		.theme-toggle {
			width: var(--control-tv);
			height: var(--control-tv);
		}
	}
</style>
