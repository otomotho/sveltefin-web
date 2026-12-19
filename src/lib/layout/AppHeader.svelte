<script lang="ts">
	import { onMount } from 'svelte';

	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { LayoutMode } from './detect.js';
	import { NAV_ITEMS, type NavItem } from './nav.js';
	import NavLinks from './NavLinks.svelte';
	import ThemeToggle from './ThemeToggle.svelte';
	import UserArea from './UserArea.svelte';

	// Nom de marque : invariant, jamais traduit (ce n'est pas de la copie d'interface).
	const BRAND_NAME = 'Sveltefin';

	let {
		mode,
		activePath,
		activeParentId = null,
		navItems = NAV_ITEMS,
		connection,
		drawerOpen,
		onOpenDrawer,
		showNav = true,
		showBrand = true,
		trigger = $bindable(null)
	}: {
		mode: LayoutMode;
		activePath: string;
		activeParentId?: string | null;
		navItems?: readonly NavItem[];
		connection: ConnectionStore;
		drawerOpen: boolean;
		onOpenDrawer: () => void;
		/** La barre latérale porte déjà la navigation en desktop/TV. */
		showNav?: boolean;
		/** La barre latérale porte déjà la marque en desktop/TV. */
		showBrand?: boolean;
		trigger?: HTMLButtonElement | null;
	} = $props();

	const i18n = getI18nStore();

	/*
	 * Bandeau cinéma : transparent au repos (le fond de page sert de scrim), puis
	 * voile translucide + flou dès que le contenu défile sous lui. Le seuil évite
	 * de basculer sur un rebond de 1 px en haut de page.
	 */
	let scrolled = $state(false);

	onMount(() => {
		let frame = 0;
		const update = (): void => {
			frame = 0;
			scrolled = window.scrollY > 8;
		};
		const onScroll = (): void => {
			if (frame) return;
			frame = requestAnimationFrame(update);
		};

		update();
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			window.removeEventListener('scroll', onScroll);
			if (frame) cancelAnimationFrame(frame);
		};
	});
</script>

<header class="header" data-layout={mode} data-scrolled={scrolled}>
	<div class="header-inner">
		{#if mode === 'mobile'}
			<button
				bind:this={trigger}
				class="icon-button"
				type="button"
				aria-label={i18n.t('MenuOpen')}
				aria-controls="app-drawer"
				aria-expanded={drawerOpen}
				onclick={onOpenDrawer}
			>
				<svg
					viewBox="0 0 24 24"
					width="22"
					height="22"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="M4 6h16M4 12h16M4 18h16" />
				</svg>
			</button>
		{/if}

		{#if showBrand}
			<a class="brand" href="#/home">
				<img class="brand-mark" src="logo.svg" alt="" width="32" height="32" />
				<span class="brand-name">{BRAND_NAME}</span>
				<span class="visually-hidden">{i18n.t('App.HomeLink')}</span>
			</a>
		{/if}

		{#if showNav && mode !== 'mobile'}
			<NavLinks {activePath} {activeParentId} items={navItems} />
		{/if}

		{#if mode !== 'mobile'}
			<!--
				Affordance de recherche visible : la barre n'est plus un rectangle
				vide en desktop/TV (la navigation vit dans la sidebar). Lien vers
				la route existante, aucune logique nouvelle.
			-->
			<a class="search-link" href="#/search">
				<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
					<circle cx="11" cy="11" r="7" />
					<path d="M20 20l-4-4" />
				</svg>
				<span class="search-label">{i18n.t('Search')}</span>
			</a>
		{/if}

		<div class="actions">
			<ThemeToggle />
			<UserArea store={connection} compact={mode === 'mobile'} />
		</div>
	</div>
</header>

<style>
	.header {
		position: sticky;
		top: 0;
		z-index: 30;
		/* Aucune gouttière propre : le contenu du bandeau doit tomber exactement
		   sur la colonne de contenu (sidebar comprise), comme les sections. */
		padding-top: calc(var(--safe-area-top) + var(--space-8));
		background: transparent;
		transition: padding var(--sf-dur-base) var(--sf-ease);
	}

	.header-inner {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		width: 100%;
		max-width: var(--content-max);
		min-height: var(--header-height);
		margin: 0 auto;
		padding-right: max(var(--content-gutter), var(--safe-area-right));
		padding-left: max(var(--content-gutter), var(--safe-area-left));
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-lg);
		/* Repli opaque : Chromium 87 (JMP) ne connaît ni color-mix ni le verre. */
		background: var(--color-bg);
		background: var(--sf-glass-bg-strong);
		box-shadow: var(--sf-shadow-soft);
		transition:
			background-color var(--sf-dur-base) var(--sf-ease),
			border-color var(--sf-dur-base) var(--sf-ease),
			box-shadow var(--sf-dur-base) var(--sf-ease);
	}

	@supports (backdrop-filter: blur(1px)) {
		.header-inner {
			background: var(--sf-glass-bg);
			backdrop-filter: blur(20px) saturate(140%);
		}
	}

	.header[data-scrolled='true'] .header-inner {
		border-color: var(--sf-glass-border);
		background: var(--sf-glass-bg-strong);
		box-shadow: var(--shadow-card);
	}

	@media (prefers-reduced-transparency: reduce) {
		.header-inner {
			background: var(--color-bg);
			backdrop-filter: none;
		}
	}

	/* Affordance de recherche : un lien qui a l'air d'un champ, pas un input caché. */
	.search-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
		max-width: 22rem;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--sf-glass-border);
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-text) 6%, transparent);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-decoration: none;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease),
			border-color var(--sf-dur-fast) var(--sf-ease),
			color var(--sf-dur-fast) var(--sf-ease);
	}

	.search-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.search-link svg {
		width: 18px;
		height: 18px;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
	}

	.search-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.icon-button {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		padding: 0;
		border: 1px solid var(--sf-glass-border);
		border-radius: 50%;
		background: color-mix(in srgb, var(--color-surface) 72%, transparent);
		color: var(--color-text);
		cursor: pointer;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease),
			border-color var(--sf-dur-fast) var(--sf-ease);
	}

	.icon-button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
		color: var(--color-text);
		text-decoration: none;
	}

	.brand-mark {
		display: block;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: var(--radius-sm);
		object-fit: contain;
	}

	.brand-name {
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		letter-spacing: -0.02em;
		white-space: nowrap;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin-left: auto;
		flex: none;
	}

	@media (min-width: 768px) {
		.header-inner {
			gap: var(--space-16);
		}

		.brand {
			gap: var(--space-12);
		}
	}

	@media (min-width: 1024px) {
		.actions {
			gap: var(--space-12);
		}
	}

	@media (min-width: 1920px) {
		.header-inner {
			min-height: var(--header-height-tv);
			gap: var(--space-24);
		}

		.brand-mark {
			width: var(--space-32);
			height: var(--space-32);
		}

		.brand-name {
			font-size: var(--font-size-24);
		}
	}
</style>
