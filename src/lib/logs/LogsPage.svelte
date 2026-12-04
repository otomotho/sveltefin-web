<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, LogFile } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveLogsClient } from './client.js';
	import {
		createLogsStore,
		DEFAULT_LOG_SORT,
		nextLogSort,
		sortLogFiles,
		type LogSort,
		type LogSortKey
	} from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const store = untrack(() => {
		const resolvedClient = clientProp !== undefined ? clientProp : resolveLogsClient();
		return createLogsStore({ client: resolvedClient });
	});

	let sort = $state<LogSort>(DEFAULT_LOG_SORT);
	const rows = $derived(sortLogFiles(store.items, sort));

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	function toggleSort(key: LogSortKey): void {
		sort = nextLogSort(sort, key);
	}

	function isSorted(key: LogSortKey): boolean {
		return sort.key === key;
	}

	function ariaSort(key: LogSortKey): 'ascending' | 'descending' | 'none' {
		if (!isSorted(key)) return 'none';
		return sort.direction === 'asc' ? 'ascending' : 'descending';
	}

	function formatModified(value: LogFile['DateModified']): string {
		if (!value) return '';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return '';
		return i18n.formatDate(date, { dateStyle: 'medium', timeStyle: 'short' });
	}

	function formatSize(value: LogFile['Size']): string {
		return value == null ? '' : i18n.formatSize(value);
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="cards" cards={3} label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState error={store.error} headingLevel={2} onRetry={() => store.load()} />
	{:else if store.status === 'empty'}
		<Empty
			title={i18n.t('App.AdminLogsEmptyTitle')}
			description={i18n.t('App.AdminLogsEmptyHelp')}
			headingLevel={2}
		/>
	{:else}
		<section class="logs" data-testid="logs-page">
			<!-- Table sémantique (#74) : rôles ARIA complets sur la grille CSS.
			     Une `table` native imposerait de réécrire la disposition mobile ;
			     les rôles ci-dessous exposent la même structure aux lecteurs
			     d'écran et à la règle d'alignement de la porte visuelle. -->
			<div class="log-table" role="table">
				<div class="log-head" role="row">
					{#each [
						{ key: 'name' as const, label: 'App.AdminLogName' },
						{ key: 'size' as const, label: 'App.AdminLogSize' },
						{ key: 'modified' as const, label: 'App.AdminLogModified' }
					] as column (column.key)}
						<div class="head-cell" role="columnheader" aria-sort={ariaSort(column.key)}>
							<button
								type="button"
								class="sort"
								class:active={isSorted(column.key)}
								onclick={() => toggleSort(column.key)}
							>
								{i18n.t(column.label)}
								{#if isSorted(column.key)}
									<span class="arrow" aria-hidden="true"
										>{sort.direction === 'asc' ? '↑' : '↓'}</span
									>
								{/if}
							</button>
						</div>
					{/each}
				</div>

				<div class="log-list" role="rowgroup">
					{#each rows as log (log.Name)}
						{@const modified = formatModified(log.DateModified)}
						<div class="log-row" role="row" data-testid="log-row">
							<div class="log-name-cell" role="cell">
								<a class="log-link" href={`#/dashboard/logs/${encodeURIComponent(log.Name)}`}>
									<span class="log-name" data-testid="log-name">{log.Name}</span>
								</a>
							</div>
							<div class="log-size-cell" role="cell">
								<span class="log-size">{formatSize(log.Size)}</span>
							</div>
							<div class="log-date-cell" role="cell">
								{#if modified}
									<time class="log-date" datetime={log.DateModified}>{modified}</time>
								{:else}
									<span class="log-date"></span>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		</section>
	{/if}
</DashboardShell>

<style>
	.logs {
		display: flex;
		flex-direction: column;
	}

	/* Bordure portée par le conteneur, pas par l'en-tête : aucune amorce de
	   bordure ne peut dépasser avant la première colonne. */
	.log-table {
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	/* En-tête et lignes partagent la même grille : les colonnes restent
	   alignées sans dépendre d'une `table` native (la disposition mobile à
	   deux lignes reste celle de la référence). */
	.log-head,
	.log-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 8rem 14rem;
		gap: var(--space-16);
		align-items: center;
	}

	.log-head {
		padding: 0 var(--space-16);
		border-bottom: 1px solid var(--color-border);
	}

	.head-cell {
		display: flex;
		min-width: 0;
	}

	/* Les colonnes de valeurs sont alignées à droite : leur en-tête aussi. */
	.head-cell:nth-child(2),
	.head-cell:nth-child(3) {
		justify-content: flex-end;
	}

	.sort {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		min-height: var(--control-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-align: left;
		cursor: pointer;
	}

	.head-cell:nth-child(2) .sort,
	.head-cell:nth-child(3) .sort {
		justify-content: flex-end;
		text-align: end;
	}

	.sort.active {
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
	}

	.sort:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.arrow {
		font-variant-numeric: tabular-nums;
	}

	.log-list {
		margin: 0;
	}

	.log-row {
		position: relative;
		min-height: calc(var(--control-min) + var(--space-16));
		padding: var(--space-12) var(--space-16);
	}

	.log-row + .log-row {
		border-top: 1px solid var(--color-border);
	}

	.log-row:hover {
		background: var(--color-surface-raised);
	}

	/* Le lien reste le seul point d'entrée clavier, mais son pseudo-élément
	   rend toute la ligne cliquable, comme la référence. */
	.log-link {
		display: inline-block;
		color: var(--color-text);
		text-decoration: none;
	}

	.log-link::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.log-link:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
		border-radius: var(--radius-sm);
	}

	.log-name-cell,
	.log-size-cell,
	.log-date-cell {
		min-width: 0;
	}

	.log-name {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		overflow-wrap: anywhere;
	}

	.log-size,
	.log-date {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.log-size-cell,
	.log-date-cell {
		text-align: right;
	}

	@media (max-width: 639px) {
		.log-row {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: var(--space-4) var(--space-12);
		}

		.log-head {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 0 var(--space-12);
			padding: 0 var(--space-16);
		}

		.head-cell:nth-child(1) {
			grid-column: 1 / -1;
		}

		.head-cell:nth-child(2) {
			grid-column: 1;
			grid-row: 2;
			justify-content: flex-start;
		}

		.head-cell:nth-child(3) {
			grid-column: 2;
			grid-row: 2;
			justify-content: flex-end;
		}

		.head-cell:nth-child(2) .sort {
			justify-content: flex-start;
			text-align: left;
		}

		.log-name-cell {
			grid-column: 1 / -1;
		}

		.log-size-cell,
		.log-date-cell {
			text-align: left;
		}

		.log-date-cell {
			text-align: right;
		}
	}
</style>
