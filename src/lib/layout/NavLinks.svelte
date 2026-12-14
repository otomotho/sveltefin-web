<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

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

	const i18n = getI18nStore();
</script>

<nav class="nav" class:drawer={variant === 'drawer'} aria-label={i18n.t('App.MainNavigation')}>
	{#each NAV_ITEMS as item (item.id)}
		{@const active = isPathActive(item, activePath)}
		<a
			class="nav-link"
			class:active
			href={item.href}
			aria-current={active ? 'page' : undefined}
			onclick={() => onNavigate?.()}
		>
			{i18n.t(item.labelKey)}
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
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid transparent;
		border-radius: var(--sf-radius-pill);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring);
	}

	.nav-link:hover {
		border-color: var(--sf-glass-border);
		background: color-mix(in srgb, var(--color-text) 8%, transparent);
		color: var(--color-text);
		transform: translateY(-1px);
	}

	.nav-link.active {
		border-color: color-mix(in srgb, var(--sf-aurora-violet) 45%, var(--color-accent));
		background: linear-gradient(
			120deg,
			color-mix(in srgb, var(--sf-aurora-coral) 16%, transparent),
			color-mix(in srgb, var(--sf-aurora-violet) 20%, transparent)
		);
		box-shadow: 0 8px 24px color-mix(in srgb, var(--sf-aurora-violet) 20%, transparent);
		color: var(--color-text);
	}

	.nav-link.active::after {
		position: absolute;
		right: var(--space-12);
		bottom: 4px;
		left: var(--space-12);
		height: 2px;
		border-radius: var(--sf-radius-pill);
		background: var(--sf-aurora-gradient);
		content: '';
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

	.nav.drawer .nav-link.active::after {
		top: 50%;
		right: auto;
		bottom: auto;
		left: 0;
		width: 3px;
		height: 60%;
		transform: translateY(-50%);
	}

	@media (min-width: 1920px) {
		.nav-link {
			min-height: var(--control-tv);
			padding: 0 var(--space-16);
			font-size: var(--font-size-20);
		}
	}
</style>
