<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence */
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { ActivityLogEntry, JellyfinApiClient, LogLevel } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveActivityClient } from './client.js';
	import {
		ACTIVITY_LOG_LEVELS,
		ACTIVITY_PAGE_SIZE,
		activityViewHref,
		buildLogEntriesQuery,
		expandedOverview,
		formatActivityDate,
		logLevelKey,
		logLevelTone,
		overviewText,
		pageRange,
		parseActivityView,
		userInitial,
		type ActivityFilters,
		type ActivitySort,
		type ActivitySortId
	} from './model.js';
	import { createActivityStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();

	const store = untrack(() => {
		const resolvedClient = clientProp !== undefined ? clientProp : resolveActivityClient();
		return createActivityStore({ client: resolvedClient });
	});

	const initialView = untrack(() => parseActivityView(resolution.rawQuery.get('useractivity')));

	let view = $state(initialView);
	let pageIndex = $state(0);
	let sort = $state<ActivitySort>({ id: 'date', descending: true });
	let filters = $state<ActivityFilters>({
		name: '',
		type: '',
		overview: '',
		username: '',
		severity: '',
		minDate: '',
		maxDate: ''
	});
	let showFilters = $state(false);
	let expanded = $state<number | null>(null);

	const range = $derived(pageRange(pageIndex * ACTIVITY_PAGE_SIZE, store.entries.length, store.total));
	const hasNext = $derived((pageIndex + 1) * ACTIVITY_PAGE_SIZE < store.total);

	onMount(() => {
		void reload();
	});

	onDestroy(() => store.destroy());

	function reload(silent = false): Promise<void> {
		return store.load(buildLogEntriesQuery({ view, pageIndex, sort, filters }), { silent });
	}

	function changeSort(id: ActivitySortId): void {
		sort =
			sort.id === id
				? { id, descending: !sort.descending }
				: { id, descending: id === 'date' };
		pageIndex = 0;
		void reload(true);
	}

	function ariaSort(id: ActivitySortId): 'ascending' | 'descending' | 'none' {
		if (sort.id !== id) return 'none';
		return sort.descending ? 'descending' : 'ascending';
	}

	function updateFilter<Key extends keyof ActivityFilters>(
		key: Key,
		value: ActivityFilters[Key]
	): void {
		filters = { ...filters, [key]: value };
	}

	function applyFilters(event: SubmitEvent): void {
		event.preventDefault();
		pageIndex = 0;
		void reload(true);
	}

	function resetFilters(): void {
		filters = {
			name: '',
			type: '',
			overview: '',
			username: '',
			severity: '',
			minDate: '',
			maxDate: ''
		};
		pageIndex = 0;
		void reload(true);
	}

	function goToPage(delta: number): void {
		const next = pageIndex + delta;
		if (next < 0 || next * ACTIVITY_PAGE_SIZE >= store.total) return;
		pageIndex = next;
		void reload(true);
	}

	function toggleOverview(entry: ActivityLogEntry, index: number): void {
		const key = entry.Id ?? index;
		expanded = expanded === key ? null : key;
	}

	function userFor(entry: ActivityLogEntry) {
		return entry.UserId ? store.usersById[entry.UserId] : undefined;
	}

	function overviewId(entry: ActivityLogEntry, index: number): string {
		return `activity-overview-${entry.Id ?? index}`;
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="text" rows={6} label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState
			title={i18n.t('HeaderActivity')}
			message={i18n.t('App.ActivityLoadError')}
			headingLevel={2}
			onRetry={() => reload()}
		/>
	{:else}
		<div class="activity" data-testid="activity-page">
			<div class="toolbar">
				<nav class="views" aria-label={i18n.t('App.ActivityViewLabel')}>
					{#each [
						{ id: 'all' as const, labelKey: 'All' },
						{ id: 'user' as const, labelKey: 'LabelUser' },
						{ id: 'system' as const, labelKey: 'LabelSystem' }
					] as entry (entry.id)}
						<a
							href={activityViewHref(entry.id)}
							aria-current={view === entry.id ? 'page' : undefined}
							class:active={view === entry.id}
						>
							{i18n.t(entry.labelKey)}
						</a>
					{/each}
				</nav>

				<button
					class="filter-toggle"
					type="button"
					aria-expanded={showFilters}
					aria-controls="activity-filters"
					onclick={() => (showFilters = !showFilters)}
				>
					{i18n.t('Filter')}
				</button>
			</div>

			{#if showFilters}
				<form
					id="activity-filters"
					class="filters"
					aria-label={i18n.t('App.ActivityFilters')}
					onsubmit={applyFilters}
				>
					<div class="field">
						<label for="activity-filter-name">{i18n.t('LabelName')}</label>
						<input
							id="activity-filter-name"
							name="name"
							type="text"
							value={filters.name}
							oninput={(event) => updateFilter('name', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="activity-filter-type">{i18n.t('LabelType')}</label>
						<input
							id="activity-filter-type"
							name="type"
							type="text"
							value={filters.type}
							oninput={(event) => updateFilter('type', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="activity-filter-overview">{i18n.t('LabelOverview')}</label>
						<input
							id="activity-filter-overview"
							name="overview"
							type="text"
							value={filters.overview}
							oninput={(event) => updateFilter('overview', event.currentTarget.value)}
						/>
					</div>

					{#if view !== 'system'}
						<div class="field">
							<label for="activity-filter-user">{i18n.t('LabelUser')}</label>
							<select
								id="activity-filter-user"
								name="username"
								value={filters.username}
								onchange={(event) => updateFilter('username', event.currentTarget.value)}
							>
								<option value="">{i18n.t('App.ActivityAllUsers')}</option>
								{#each store.userNames as name (name)}
									<option value={name}>{name}</option>
								{/each}
							</select>
						</div>
					{/if}

					<div class="field">
						<label for="activity-filter-level">{i18n.t('LabelLevel')}</label>
						<select
							id="activity-filter-level"
							name="severity"
							value={filters.severity}
							onchange={(event) =>
								updateFilter('severity', event.currentTarget.value as LogLevel | '')}
						>
							<option value="">{i18n.t('App.ActivityAllLevels')}</option>
							{#each ACTIVITY_LOG_LEVELS as level (level)}
								<option value={level}>{i18n.t(logLevelKey(level))}</option>
							{/each}
						</select>
					</div>

					<div class="field">
						<label for="activity-filter-from">{i18n.t('App.ActivityFrom')}</label>
						<input
							id="activity-filter-from"
							name="minDate"
							type="date"
							value={filters.minDate}
							oninput={(event) => updateFilter('minDate', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="activity-filter-to">{i18n.t('App.ActivityTo')}</label>
						<input
							id="activity-filter-to"
							name="maxDate"
							type="date"
							value={filters.maxDate}
							oninput={(event) => updateFilter('maxDate', event.currentTarget.value)}
						/>
					</div>

					<div class="form-actions">
						<button class="primary" type="submit">{i18n.t('App.ActivityApply')}</button>
						<button type="button" onclick={resetFilters}>{i18n.t('Reset')}</button>
					</div>
				</form>
			{/if}

			{#if store.status === 'empty'}
				<Empty
					title={i18n.t('App.ActivityEmptyTitle')}
					description={i18n.t('App.ActivityEmptyHelp')}
					headingLevel={2}
				/>
			{:else}
				<div class="table-wrap">
					<table aria-busy={store.busy}>
						<caption class="visually-hidden">{i18n.t('HeaderActivity')}</caption>
						<thead>
							<tr>
								<th scope="col" class="col-date" aria-sort={ariaSort('date')}>
									<button type="button" onclick={() => changeSort('date')}>
										{i18n.t('LabelTime')}
									</button>
								</th>
								<th scope="col" class="col-level" aria-sort={ariaSort('severity')}>
									<button type="button" onclick={() => changeSort('severity')}>
										{i18n.t('LabelLevel')}
									</button>
								</th>
								{#if view !== 'system'}
									<th scope="col" class="col-user">{i18n.t('LabelUser')}</th>
								{/if}
								<th scope="col" class="col-name" aria-sort={ariaSort('name')}>
									<button type="button" onclick={() => changeSort('name')}>
										{i18n.t('LabelName')}
									</button>
								</th>
								<th scope="col" class="col-type" aria-sort={ariaSort('type')}>
									<button type="button" onclick={() => changeSort('type')}>
										{i18n.t('LabelType')}
									</button>
								</th>
								<th scope="col" class="col-actions">
									<span class="visually-hidden">{i18n.t('App.ActivityActions')}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{#each store.entries as entry, index (entry.Id ?? index)}
								{@const user = userFor(entry)}
								{@const overview = overviewText(entry)}
								{@const full = expandedOverview(entry)}
								{@const key = entry.Id ?? index}
								<tr data-testid="activity-row">
									<td class="col-date" data-label={i18n.t('LabelTime')}>
										<time datetime={entry.Date}>
											{formatActivityDate(entry.Date, i18n.locale)}
										</time>
									</td>
									<td class="col-level" data-label={i18n.t('LabelLevel')}>
										<span class="chip" data-tone={logLevelTone(entry.Severity)}>
											{i18n.t(logLevelKey(entry.Severity))}
										</span>
									</td>
									{#if view !== 'system'}
										<td class="col-user" data-label={i18n.t('LabelUser')}>
											{#if user?.Id && user.Name}
												<a
													class="user"
													href={`#/dashboard/users/${user.Id}/profile`}
													aria-label={i18n.t('App.ActivityUserProfile', [user.Name])}
												>
													<span class="avatar" aria-hidden="true">
														{userInitial(user.Name)}
													</span>
													<span class="user-name">{user.Name}</span>
												</a>
											{:else}
												<span class="muted">—</span>
											{/if}
										</td>
									{/if}
									<td class="col-name" data-label={i18n.t('LabelName')}>
										<div class="cell-content">
											<span class="entry-name">{entry.Name ?? ''}</span>
											{#if overview}
												<span class="entry-overview">{overview}</span>
											{/if}
											{#if full}
												<button
													type="button"
													class="expand"
													aria-expanded={expanded === key}
													aria-controls={overviewId(entry, index)}
													onclick={() => toggleOverview(entry, index)}
												>
													{expanded === key
														? i18n.t('App.ActivityCollapseOverview')
														: i18n.t('App.ActivityExpandOverview')}
												</button>
												{#if expanded === key}
													<p id={overviewId(entry, index)} class="overview-full">{full}</p>
												{/if}
											{/if}
										</div>
									</td>
									<td class="col-type" data-label={i18n.t('LabelType')}>{entry.Type ?? '—'}</td>
									<td class="col-actions" data-label={i18n.t('App.ActivityActions')}>
										{#if entry.ItemId}
											<a
												class="details-link"
												href={`#/details?id=${entry.ItemId}`}
												aria-label={i18n.t('App.ActivityDetailsFor', [entry.Name ?? ''])}
												title={i18n.t('LabelMediaDetails')}
											>
												<svg
													viewBox="0 0 24 24"
													width="20"
													height="20"
													fill="none"
													stroke="currentColor"
													stroke-width="1.6"
													aria-hidden="true"
													focusable="false"
												>
													<rect x="3" y="5" width="18" height="14" rx="2" />
													<path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" />
												</svg>
											</a>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<footer class="pagination">
					<p>{i18n.t('App.ActivityPageRange', [range.start, range.end, store.total])}</p>
					<div class="pager">
						{#if pageIndex > 0}
							<button type="button" onclick={() => goToPage(-1)}>
								{i18n.t('Previous')}
							</button>
						{/if}
						{#if hasNext}
							<button type="button" onclick={() => goToPage(1)}>
								{i18n.t('Next')}
							</button>
						{/if}
					</div>
				</footer>
			{/if}
		</div>
	{/if}
</DashboardShell>

<style>
	.activity {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 100%;
		min-width: 0;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.views {
		display: inline-flex;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}

	.views a {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
	}

	.views a + a {
		border-left: 1px solid var(--color-border);
	}

	.views a:hover {
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.views a.active {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.views a:focus-visible,
	.filter-toggle:focus-visible,
	.filters button:focus-visible,
	.filters input:focus-visible,
	.filters select:focus-visible,
	thead button:focus-visible,
	.pagination button:focus-visible,
	.expand:focus-visible,
	.details-link:focus-visible,
	.user:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.filter-toggle,
	.pagination button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.filter-toggle:hover,
	.pagination button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.filters {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: var(--space-12);
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.field label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.field input,
	.field select {
		min-height: var(--control-min);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.form-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-8);
	}

	.form-actions button {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.form-actions button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.form-actions button.primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.table-wrap {
		position: relative;
		width: 100%;
		max-width: 100%;
		min-width: 0;
		overflow-x: auto;
		box-sizing: border-box;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	table {
		width: 100%;
		min-width: 760px;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--font-size-14);
	}

	th,
	td {
		padding: var(--space-8) var(--space-12);
		text-align: start;
		vertical-align: top;
	}

	thead th {
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	thead button {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		cursor: pointer;
	}

	thead button:hover {
		color: var(--color-text);
		text-decoration: underline;
	}

	tbody tr {
		border-bottom: 1px solid var(--color-border);
	}

	tbody tr:last-child {
		border-bottom: 0;
	}

	tbody tr:hover {
		background: var(--color-surface-raised);
	}

	.col-date {
		width: 150px;
	}

	.col-level {
		width: 140px;
	}

	.col-user {
		width: 110px;
	}

	.col-type {
		width: 130px;
	}

	.col-actions {
		width: 48px;
		text-align: center;
	}

	.cell-content {
		min-width: 0;
	}

	td.col-date,
	td.col-level,
	td.col-user,
	td.col-type {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		padding: var(--space-4) var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.chip[data-tone='info'] {
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.chip[data-tone='warning'] {
		background: var(--color-warning-soft);
		color: var(--color-warning);
	}

	.chip[data-tone='error'] {
		background: var(--color-danger-soft);
		color: var(--color-danger);
	}

	.muted {
		color: var(--color-text-muted);
	}

	.user {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		color: var(--color-text);
		text-decoration: none;
	}

	.user:hover .user-name {
		text-decoration: underline;
	}

	.avatar {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.user-name {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.entry-name {
		display: block;
		color: var(--color-text);
		font-weight: var(--font-weight-medium);
		overflow-wrap: anywhere;
	}

	.entry-overview {
		display: block;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.expand {
		margin-top: var(--space-4);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		text-decoration: underline;
		cursor: pointer;
	}

	.overview-full {
		margin: var(--space-8) 0 0;
		padding: var(--space-8);
		border-left: 2px solid var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-12);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.details-link {
		display: inline-grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		border-radius: var(--radius-sm);
		color: var(--color-text);
	}

	.details-link:hover {
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.pagination p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.pager {
		display: flex;
		gap: var(--space-8);
	}

	@media (max-width: 639px) {
		.views {
			width: 100%;
		}

		.views a {
			flex: 1;
			justify-content: center;
			padding: 0 var(--space-8);
		}

		.filter-toggle {
			width: 100%;
		}

		/* Table en cartes : à 390 px, six colonnes ne tiennent pas sans couper le
		   nom et le synopsis. Les libellés restent portés par `data-label`. */
		.table-wrap {
			overflow: visible;
			border: 0;
			background: none;
		}

		table {
			display: block;
			min-width: 0;
		}

		thead {
			display: none;
		}

		tbody {
			display: block;
		}

		tbody tr,
		tbody tr:last-child {
			display: flex;
			flex-direction: column;
			gap: var(--space-4);
			margin-bottom: var(--space-12);
			padding: var(--space-16);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
		}

		tbody tr:hover {
			background: var(--color-surface);
		}

		td {
			display: grid;
			grid-template-columns: 96px minmax(0, 1fr);
			gap: var(--space-8);
			padding: 0;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
		}

		td.col-date,
		td.col-level,
		td.col-user,
		td.col-type,
		td.col-actions {
			width: auto;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
		}

		td::before {
			content: attr(data-label);
			color: var(--color-text-muted);
			font-size: var(--font-size-12);
			font-weight: var(--font-weight-bold);
			letter-spacing: 0.04em;
			text-transform: uppercase;
		}

		td.col-actions {
			display: flex;
			justify-content: flex-end;
			padding-top: var(--space-8);
		}

		td.col-actions::before {
			content: none;
		}

		.overview-full {
			margin-top: var(--space-8);
		}
	}
</style>
