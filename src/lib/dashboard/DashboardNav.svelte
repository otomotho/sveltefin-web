<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence (#54) */
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import {
		DASHBOARD_NAV_SECTIONS,
		isDashboardNavGroupActive,
		isDashboardNavLinkActive,
		isNavigationGroup
	} from './navigation.js';
	import { isGroupExpanded, setGroupExpanded } from './nav-state.svelte.js';

	let {
		activePath,
		onNavigate
	}: {
		activePath: string;
		onNavigate?: () => void;
	} = $props();

	const i18n = getI18nStore();
	const groups = DASHBOARD_NAV_SECTIONS.flatMap((section) => section.entries).filter(
		isNavigationGroup
	);

	// Comme `ServerDrawerSection` : une section contenant la route courante est
	// ouverte d'office. Le composant peut être remonté à chaque navigation ; cet
	// effet rouvre alors la section, même après un repli manuel hors de propos.
	$effect(() => {
		for (const group of groups) {
			if (isDashboardNavGroupActive(group, activePath)) setGroupExpanded(group.id, true);
		}
	});

	function toggleGroup(id: string): void {
		setGroupExpanded(id, !isGroupExpanded(id));
	}
</script>

<nav class="dashboard-nav" aria-label={i18n.t('App.AdminNavigation')}>
	{#each DASHBOARD_NAV_SECTIONS as section (section.id)}
		<section class="section" aria-labelledby={`admin-section-${section.id}`}>
			<h2 class="section-title" id={`admin-section-${section.id}`}>{i18n.t(section.labelKey)}</h2>
			<ul class="entries">
				{#each section.entries as entry (entry.id)}
					{#if isNavigationGroup(entry)}
						{@const groupActive = isDashboardNavGroupActive(entry, activePath)}
						{@const expanded = isGroupExpanded(entry.id)}
						<li class="group">
							<button
								class="nav-link group-toggle"
								class:active={groupActive}
								type="button"
								aria-expanded={expanded}
								aria-controls={`admin-group-${entry.id}`}
								onclick={() => toggleGroup(entry.id)}
							>
								<span>{i18n.t(entry.labelKey)}</span>
								<svg
									class="chevron"
									class:expanded
									data-testid={`group-chevron-${entry.id}`}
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
									<path d="M6 9l6 6 6-6" />
								</svg>
							</button>
							{#if expanded}
								<ul class="children" id={`admin-group-${entry.id}`}>
									{#each entry.children as child (child.id)}
										{@const childActive = isDashboardNavLinkActive(child, activePath)}
										<li>
											<a
												class="nav-link child"
												class:active={childActive}
												href={child.href}
												aria-current={childActive ? 'page' : undefined}
												onclick={() => onNavigate?.()}
											>
												{i18n.t(child.labelKey)}
											</a>
										</li>
									{/each}
								</ul>
							{/if}
						</li>
					{:else}
						{@const active = isDashboardNavLinkActive(entry, activePath)}
						<li>
							<a
								class="nav-link"
								class:active
								href={entry.href}
								aria-current={active ? 'page' : undefined}
								onclick={() => onNavigate?.()}
							>
								{i18n.t(entry.labelKey)}
							</a>
						</li>
					{/if}
				{/each}
			</ul>
		</section>
	{/each}
</nav>

<style>
	.dashboard-nav {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.section {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.section-title {
		margin: 0;
		padding: 0 var(--space-12);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		line-height: var(--line-height-tight);
		text-transform: uppercase;
	}

	.entries,
	.children {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.children {
		margin-top: var(--space-4);
		padding-left: var(--space-12);
		border-left: 1px solid var(--color-border);
	}

	.nav-link {
		display: flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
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

	.group-toggle {
		width: 100%;
		justify-content: space-between;
		background: transparent;
		font-family: inherit;
		text-align: left;
		cursor: pointer;
	}

	.chevron {
		flex: none;
		transition: transform var(--transition-fast);
	}

	.chevron.expanded {
		transform: rotate(180deg);
	}

	.nav-link.child {
		min-height: var(--control-min);
		font-size: var(--font-size-14);
	}

	@media (min-width: 1920px) {
		.section-title {
			font-size: var(--font-size-14);
		}

		.nav-link,
		.nav-link.child {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
