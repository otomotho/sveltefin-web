<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { NAV_ITEMS, isPathActive, type NavItem } from './nav.js';

	let {
		variant = 'header',
		activePath,
		activeParentId = null,
		items = NAV_ITEMS,
		onNavigate
	}: {
		variant?: 'header' | 'drawer';
		activePath: string;
		activeParentId?: string | null;
		items?: readonly NavItem[];
		onNavigate?: () => void;
	} = $props();

	const i18n = getI18nStore();
</script>

<nav class="nav" class:drawer={variant === 'drawer'} aria-label={i18n.t('App.MainNavigation')}>
	{#each items as item (item.id)}
		{@const active = isPathActive(item, activePath, activeParentId)}
		<a
			class="nav-link"
			class:active
			href={item.href}
			aria-current={active ? 'page' : undefined}
			onclick={() => onNavigate?.()}
		>
			{item.label ?? i18n.t(item.labelKey ?? '')}
		</a>
	{/each}
</nav>

<style>
	.nav {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		min-width: 0;
	}

	.nav-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease),
			border-color var(--sf-dur-fast) var(--sf-ease),
			color var(--sf-dur-fast) var(--sf-ease);
	}

	.nav-link:hover {
		background: color-mix(in srgb, var(--color-text) 6%, transparent);
		color: var(--color-text);
	}

	.nav-link.active {
		border-color: color-mix(in srgb, var(--color-accent) 32%, transparent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.nav.drawer {
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-4);
		padding: var(--space-16);
	}

	.nav.drawer .nav-link {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		font-size: var(--font-size-16);
	}

	/* Sidebar : pastille teintée + filet d'accent, pas un aplat plein. */
	.nav.drawer .nav-link.active {
		border-color: transparent;
		background: var(--color-accent-soft);
		box-shadow: inset 3px 0 0 var(--color-accent);
		color: var(--color-text);
		font-weight: var(--font-weight-semibold);
	}

	@media (min-width: 1920px) {
		.nav-link {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-20);
		}
	}
</style>
