<script lang="ts">
	import { onMount } from 'svelte';

	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { LayoutMode } from './detect.js';
	import NavLinks from './NavLinks.svelte';
	import ThemeToggle from './ThemeToggle.svelte';
	import UserArea from './UserArea.svelte';

	// Nom de marque : invariant, jamais traduit (ce n'est pas de la copie d'interface).
	const BRAND_MARK = 'S';
	const BRAND_NAME = 'Sveltefin';

	let {
		mode,
		activePath,
		connection,
		drawerOpen,
		onOpenDrawer,
		trigger = $bindable(null)
	}: {
		mode: LayoutMode;
		activePath: string;
		connection: ConnectionStore;
		drawerOpen: boolean;
		onOpenDrawer: () => void;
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

		<a class="brand" href="#/home">
			<span class="brand-mark" aria-hidden="true">{BRAND_MARK}</span>
			<span class="brand-name">{BRAND_NAME}</span>
			<span class="visually-hidden">{i18n.t('App.HomeLink')}</span>
		</a>

		{#if mode !== 'mobile'}
			<NavLinks {activePath} />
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
		padding: calc(var(--safe-area-top) + var(--space-8)) max(var(--space-8), var(--safe-area-right))
			0 max(var(--space-8), var(--safe-area-left));
		background: transparent;
		transition: padding var(--sf-dur-base) var(--sf-ease-out);
	}

	.header-inner {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		width: 100%;
		max-width: calc(var(--content-max) - var(--space-16));
		min-height: var(--header-height);
		margin: 0 auto;
		padding-right: max(var(--space-12), var(--safe-area-right));
		padding-left: max(var(--space-12), var(--safe-area-left));
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-pill);
		background: var(--sf-glass-bg-strong);
		box-shadow: 0 10px 32px color-mix(in srgb, var(--sf-aurora-ink) 18%, transparent);
		transition:
			background-color var(--sf-dur-base) var(--sf-ease-out),
			border-color var(--sf-dur-base) var(--sf-ease-out),
			box-shadow var(--sf-dur-base) var(--sf-ease-out);
	}

	@supports (backdrop-filter: blur(1px)) {
		.header-inner {
			background: var(--sf-glass-bg);
			backdrop-filter: blur(var(--sf-glass-blur)) saturate(150%);
		}
	}

	.header[data-scrolled='true'] .header-inner {
		border-color: var(--sf-glass-highlight);
		background: var(--sf-glass-bg-strong);
		box-shadow: var(--sf-shadow-soft);
	}

	@media (prefers-reduced-transparency: reduce) {
		.header-inner {
			background: var(--color-bg);
			backdrop-filter: none;
		}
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
		background: color-mix(in srgb, var(--color-surface) 74%, transparent);
		color: var(--color-text);
		cursor: pointer;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring);
	}

	.icon-button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
		transform: translateY(-1px);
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
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: var(--sf-radius-sm);
		background: var(--sf-aurora-gradient);
		box-shadow: 0 6px 18px color-mix(in srgb, var(--sf-aurora-violet) 38%, transparent);
		color: var(--sf-aurora-ink);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: 1;
		transition: transform var(--sf-dur-base) var(--sf-ease-spring);
	}

	.brand:hover .brand-mark {
		transform: rotate(-4deg) scale(1.04);
	}

	.brand-name {
		font-family: var(--sf-font-display);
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
			font-size: var(--font-size-20);
		}

		.brand-name {
			font-size: var(--font-size-24);
		}
	}
</style>
