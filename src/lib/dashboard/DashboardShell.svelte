<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence (#54) */
	import { onMount, tick, type Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { LayoutObserver } from '#lib/layout/layout.svelte.js';
	import type { MatchedResolution } from '#lib/router/match.js';

	import DashboardDrawer from './DashboardDrawer.svelte';
	import DashboardNav from './DashboardNav.svelte';
	import {
		dashboardBreadcrumb,
		dashboardTabs,
		dashboardTitleKey,
		isDashboardNavLinkActive
	} from './navigation.js';

	let {
		resolution,
		title = undefined,
		leading = undefined,
		children
	}: {
		resolution: MatchedResolution;
		/** Titre dynamique (ex. nom de l'utilisateur édité) ; sinon celui de la route. */
		title?: string | undefined;
		/** Visuel facultatif rendu devant le titre (avatar de la fiche utilisateur). */
		leading?: Snippet | undefined;
		children: Snippet;
	} = $props();

	const i18n = getI18nStore();
	const observer = new LayoutObserver();
	const mode = $derived(observer.mode);
	const activePath = $derived(resolution.path);
	const crumbs = $derived(dashboardBreadcrumb(resolution));
	const tabs = $derived(dashboardTabs(resolution));

	let drawerOpen = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);

	onMount(() => observer.start());

	function openDrawer(): void {
		drawerOpen = true;
	}

	async function closeDrawer(): Promise<void> {
		if (!drawerOpen) return;
		drawerOpen = false;
		await tick();
		trigger?.focus();
	}
</script>

<div class="dashboard" data-mode={mode} data-testid="dashboard-frame">
	<header class="dashboard-header">
		{#if mode === 'mobile'}
			<button
				bind:this={trigger}
				class="icon-button"
				type="button"
				aria-label={i18n.t('App.AdminMenuOpen')}
				aria-controls="dashboard-drawer"
				aria-expanded={drawerOpen}
				onclick={openDrawer}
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

		{#if leading}
			<div class="leading">{@render leading()}</div>
		{/if}

		<div class="heading">
			<nav class="breadcrumb" aria-label={i18n.t('App.AdminBreadcrumb')}>
				<ol>
					{#each crumbs as crumb, index (crumb.labelKey)}
						{@const current = index === crumbs.length - 1}
						<li>
							{#if crumb.href && !current}
								<a href={crumb.href}>{i18n.t(crumb.labelKey)}</a>
							{:else}
								<span aria-current={current ? 'page' : undefined}>
									{i18n.t(crumb.labelKey)}
								</span>
							{/if}
							{#if !current}
								<span class="separator" aria-hidden="true">›</span>
							{/if}
						</li>
					{/each}
				</ol>
			</nav>
			<h1>{title ?? i18n.t(dashboardTitleKey(resolution))}</h1>
		</div>

		<a
			class="exit-link"
			href="#/home"
			aria-label={i18n.t('App.AdminExit')}
			title={i18n.t('App.AdminExit')}
		>
			<span class="exit-icon" aria-hidden="true">←</span>
			<span class="exit-label">{i18n.t('App.AdminExit')}</span>
		</a>
	</header>

	{#if tabs.length > 0}
		<nav class="tabs" aria-label={i18n.t('App.AdminSubNavigation')}>
			<ul>
				{#each tabs as tab (tab.id)}
					{@const active = isDashboardNavLinkActive(tab, activePath)}
					<li>
						<a href={tab.href} aria-current={active ? 'page' : undefined} class:active>
							{i18n.t(tab.labelKey)}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{/if}

	<div class="body" data-mode={mode}>
		{#if mode !== 'mobile'}
			<aside class="sidebar">
				<DashboardNav {activePath} />
			</aside>
		{/if}

		<div class="content">
			{@render children()}
		</div>
	</div>

	{#if mode === 'mobile'}
		<DashboardDrawer open={drawerOpen} {activePath} onClose={closeDrawer} />
	{/if}
</div>

<style>
	.dashboard {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) var(--space-32);
		box-sizing: border-box;
	}

	.dashboard-header {
		display: flex;
		align-items: flex-start;
		gap: var(--space-16);
		padding-bottom: var(--space-16);
		border-bottom: 1px solid var(--color-border);
	}

	.leading {
		display: flex;
		flex: none;
		align-items: center;
	}

	.heading {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.breadcrumb ol {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.breadcrumb li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.breadcrumb a {
		color: var(--color-text-muted);
		text-decoration: none;
	}

	.breadcrumb a:hover {
		color: var(--color-text);
		text-decoration: underline;
	}

	.breadcrumb [aria-current='page'] {
		color: var(--color-text);
		font-weight: var(--font-weight-medium);
	}

	.separator {
		color: var(--color-text-muted);
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.icon-button {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		cursor: pointer;
	}

	.icon-button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.exit-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		white-space: nowrap;
	}

	.exit-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.tabs {
		margin-top: var(--space-12);
		overflow-x: auto;
	}

	.tabs ul {
		display: flex;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tabs a {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		white-space: nowrap;
	}

	.tabs a:hover {
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.tabs a.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.body {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-32);
		margin-top: var(--space-24);
		min-width: 0;
	}

	.sidebar {
		min-width: 0;
	}

	.content {
		min-width: 0;
	}

	@media (max-width: 639px) {
		.exit-link {
			justify-content: center;
			width: var(--control-min);
			padding: 0;
		}

		.exit-label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			white-space: nowrap;
			clip-path: inset(50%);
		}
	}

	@media (min-width: 640px) {
		.dashboard {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-32);
		}
	}

	@media (min-width: 768px) {
		.body[data-mode='desktop'],
		.body[data-mode='tv'] {
			grid-template-columns: 240px minmax(0, 1fr);
		}
	}

	@media (min-width: 1024px) {
		.dashboard {
			padding: var(--space-32) var(--space-32) var(--space-48);
		}
	}

	@media (min-width: 1920px) {
		.dashboard {
			padding-top: var(--space-48);
		}

		h1 {
			font-size: var(--font-size-40);
		}

		.exit-link,
		.tabs a {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}

		.body[data-mode='tv'] {
			grid-template-columns: 280px minmax(0, 1fr);
		}
	}
</style>
