<script lang="ts">
	import { NAV_ITEMS, isPathActive } from './nav.js';

	let {
		variant = 'header',
		activePath,
		onNavigate
	}: {
		variant?: 'header' | 'drawer';
		activePath: string;
		onNavigate?: () => void;
	} = $props();
</script>

<nav class="nav" class:drawer={variant === 'drawer'} aria-label="Navigation principale">
	{#each NAV_ITEMS as item (item.id)}
		{@const active = isPathActive(item, activePath)}
		<a
			class="nav-link"
			class:active
			href={item.href}
			aria-current={active ? 'page' : undefined}
			onclick={() => onNavigate?.()}
		>
			{item.label}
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
			background-color var(--transition-fast),
			border-color var(--transition-fast),
			color var(--transition-fast);
	}

	.nav-link:hover {
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.nav-link.active {
		border-color: var(--color-accent);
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

	@media (min-width: 1920px) {
		.nav-link {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-20);
		}
	}
</style>
