<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence */
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { DeviceInfoDto, JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import ConfirmDialog from '#lib/dashboard/plugins/ConfirmDialog.svelte';
	import UserAvatar from '#lib/dashboard/users/UserAvatar.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveDevicesClient } from './client.js';
	import {
		DEVICES_PAGE_SIZE,
		EMPTY_DEVICE_FILTERS,
		deviceApp,
		deviceDisplayName,
		deviceRowKey,
		filterDevices,
		formatDeviceDate,
		isCurrentDevice,
		pageOf,
		pageRange,
		type DeviceFilters
	} from './model.js';
	import { createDevicesStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		currentDeviceId: currentDeviceIdProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		currentDeviceId?: string | null;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	const resolvedClient = untrack(() =>
		clientProp !== undefined ? clientProp : resolveDevicesClient()
	);
	const store = untrack(() => {
		const currentDeviceId =
			currentDeviceIdProp !== undefined ? currentDeviceIdProp : session.deviceId;
		return createDevicesStore({ client: resolvedClient, currentDeviceId });
	});

	let filters = $state<DeviceFilters>({ ...EMPTY_DEVICE_FILTERS });
	let showFilters = $state(false);
	let pageIndex = $state(0);
	let editingId = $state<string | null>(null);
	let editValue = $state('');
	let editInput = $state<HTMLInputElement | null>(null);
	let pendingDelete = $state<DeviceInfoDto | null>(null);
	let deleteAllOpen = $state(false);

	const filtered = $derived(filterDevices(store.devices, filters));
	const maxPage = $derived(Math.max(0, Math.ceil(filtered.length / DEVICES_PAGE_SIZE) - 1));
	const safePageIndex = $derived(Math.min(pageIndex, maxPage));
	const visible = $derived(pageOf(filtered, safePageIndex));
	const range = $derived(pageRange(safePageIndex * DEVICES_PAGE_SIZE, visible.length, filtered.length));

	$effect(() => {
		if (editingId && editInput) editInput.focus();
	});

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	function applyFilters(event: SubmitEvent): void {
		event.preventDefault();
		pageIndex = 0;
	}

	function resetFilters(): void {
		filters = { ...EMPTY_DEVICE_FILTERS };
		pageIndex = 0;
	}

	function updateFilter<Key extends keyof DeviceFilters>(
		key: Key,
		value: DeviceFilters[Key]
	): void {
		filters = { ...filters, [key]: value };
	}

	function startEdit(device: DeviceInfoDto): void {
		editingId = device.Id ?? null;
		editValue = deviceDisplayName(device);
	}

	function cancelEdit(): void {
		editingId = null;
		editValue = '';
	}

	async function saveEdit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const id = editingId;
		if (!id) return;
		await store.rename(id, editValue);
		cancelEdit();
	}

	function askDelete(device: DeviceInfoDto): void {
		if (device.Id) pendingDelete = device;
	}

	async function confirmDelete(): Promise<void> {
		const id = pendingDelete?.Id;
		if (!id) return;
		await store.remove([id]);
		pendingDelete = null;
	}

	async function confirmDeleteAll(): Promise<void> {
		await store.removeAll();
		deleteAllOpen = false;
	}

	function goToPage(delta: number): void {
		const next = safePageIndex + delta;
		if (next < 0 || next > maxPage) return;
		pageIndex = next;
	}

	function userProfileHref(device: DeviceInfoDto): string {
		return `#/dashboard/users/${device.LastUserId}/profile`;
	}

	/** Utilisateur complet si `getUsers` le connaît, sinon le minimum DTO. */
	function avatarUser(device: DeviceInfoDto): UserDto {
		const known = device.LastUserId ? store.usersById[device.LastUserId] : undefined;
		return known ?? { Id: device.LastUserId ?? undefined, Name: device.LastUserName };
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="text" rows={6} label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState
			title={i18n.t('HeaderDevices')}
			message={i18n.t('DevicesLoadError')}
			headingLevel={2}
			onRetry={() => store.load()}
		/>
	{:else}
		<div class="devices" data-testid="devices-page">
			{#if store.mutationError}
				<p class="banner" role="alert">
					{store.mutationError === 'update'
						? i18n.t('App.DevicesUpdateError')
						: i18n.t('App.DevicesDeleteError')}
				</p>
			{/if}

			<div class="toolbar">
				<button
					class="delete-all"
					type="button"
					disabled={store.devices.length === 0 || store.busy || store.deleting}
					onclick={() => (deleteAllOpen = true)}
				>
					<svg
						viewBox="0 0 24 24"
						width="18"
						height="18"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
						focusable="false"
					>
						<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
					</svg>
					{i18n.t('DeleteAll')}
				</button>

				<button
					class="filter-toggle"
					type="button"
					aria-expanded={showFilters}
					aria-controls="devices-filters"
					onclick={() => (showFilters = !showFilters)}
				>
					{i18n.t('Filter')}
				</button>
			</div>

			{#if showFilters}
				<form
					id="devices-filters"
					class="filters"
					aria-label={i18n.t('App.DevicesFilters')}
					onsubmit={applyFilters}
				>
					<div class="field">
						<label for="devices-filter-name">{i18n.t('LabelDevice')}</label>
						<input
							id="devices-filter-name"
							name="name"
							type="text"
							value={filters.name}
							oninput={(event) => updateFilter('name', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="devices-filter-app">{i18n.t('LabelAppName')}</label>
						<input
							id="devices-filter-app"
							name="app"
							type="text"
							value={filters.app}
							oninput={(event) => updateFilter('app', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="devices-filter-user">{i18n.t('LabelUser')}</label>
						<select
							id="devices-filter-user"
							name="user"
							value={filters.user}
							onchange={(event) => updateFilter('user', event.currentTarget.value)}
						>
							<option value="">{i18n.t('App.DevicesAllUsers')}</option>
							{#each store.userNames as name (name)}
								<option value={name}>{name}</option>
							{/each}
						</select>
					</div>

					<div class="field">
						<label for="devices-filter-from">{i18n.t('App.DevicesFrom')}</label>
						<input
							id="devices-filter-from"
							name="from"
							type="datetime-local"
							value={filters.from}
							oninput={(event) => updateFilter('from', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="devices-filter-to">{i18n.t('App.DevicesTo')}</label>
						<input
							id="devices-filter-to"
							name="to"
							type="datetime-local"
							value={filters.to}
							oninput={(event) => updateFilter('to', event.currentTarget.value)}
						/>
					</div>

					<div class="form-actions">
						<button class="primary" type="submit">{i18n.t('App.DevicesApply')}</button>
						<button type="button" onclick={resetFilters}>{i18n.t('Reset')}</button>
					</div>
				</form>
			{/if}

			{#if store.status === 'empty'}
				<Empty
					title={i18n.t('App.DevicesEmptyTitle')}
					description={i18n.t('App.DevicesEmptyHelp')}
					headingLevel={2}
				/>
			{:else if filtered.length === 0}
				<Empty
					title={i18n.t('App.DevicesNoMatchTitle')}
					description={i18n.t('App.DevicesNoMatchHelp')}
					headingLevel={2}
				/>
			{:else}
				<div class="table-wrap">
					<table aria-busy={store.busy}>
						<caption class="visually-hidden">{i18n.t('HeaderDevices')}</caption>
						<thead>
							<tr>
								<th scope="col" class="col-date">{i18n.t('LastActive')}</th>
								<th scope="col" class="col-name">{i18n.t('LabelDevice')}</th>
								<th scope="col" class="col-app">{i18n.t('LabelAppName')}</th>
								<th scope="col" class="col-user">{i18n.t('LabelUser')}</th>
								<th scope="col" class="col-actions">
									<span class="visually-hidden">{i18n.t('App.DevicesActions')}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{#each visible as device, index (deviceRowKey(device, index))}
								{@const name = deviceDisplayName(device)}
								{@const user =
									device.LastUserId ? store.usersById[device.LastUserId] : undefined}
								{@const current = isCurrentDevice(device, store.currentDeviceId)}
								<tr data-testid="device-row">
									<td class="col-date" data-label={i18n.t('LastActive')}>
										{#if device.DateLastActivity}
											<time datetime={device.DateLastActivity}>
												{formatDeviceDate(device.DateLastActivity, i18n.locale)}
											</time>
										{:else}
											<span class="muted">—</span>
										{/if}
									</td>
									<td class="col-name" data-label={i18n.t('LabelDevice')}>
										{#if editingId === device.Id}
											<form class="name-edit" onsubmit={saveEdit}>
												<input
													bind:this={editInput}
													type="text"
													aria-label={i18n.t('LabelDevice')}
													value={editValue}
													oninput={(event) => (editValue = event.currentTarget.value)}
												/>
												<button
													class="icon-button confirm"
													type="submit"
													aria-label={i18n.t('App.DevicesSaveName')}
													title={i18n.t('App.DevicesSaveName')}
													disabled={store.savingId === device.Id}
												>
													<svg
														viewBox="0 0 24 24"
														width="18"
														height="18"
														fill="none"
														stroke="currentColor"
														stroke-width="2"
														stroke-linecap="round"
														stroke-linejoin="round"
														aria-hidden="true"
														focusable="false"
													>
														<path d="m5 13 4 4L19 7" />
													</svg>
												</button>
												<button
													class="icon-button"
													type="button"
													aria-label={i18n.t('App.DevicesCancelEdit')}
													title={i18n.t('App.DevicesCancelEdit')}
													onclick={cancelEdit}
												>
													<svg
														viewBox="0 0 24 24"
														width="18"
														height="18"
														fill="none"
														stroke="currentColor"
														stroke-width="2"
														stroke-linecap="round"
														aria-hidden="true"
														focusable="false"
													>
														<path d="M6 6l12 12M18 6 6 18" />
													</svg>
												</button>
											</form>
										{:else}
											<span class="device-name">
												{#if device.Capabilities?.IconUrl}
													<img
														class="device-icon"
														src={device.Capabilities.IconUrl}
														alt=""
														width="20"
														height="20"
													/>
												{/if}
												{name || '—'}
											</span>
										{/if}
									</td>
									<td class="col-app" data-label={i18n.t('LabelAppName')}>
										{deviceApp(device) || '—'}
									</td>
									<td class="col-user" data-label={i18n.t('LabelUser')}>
										{#if device.LastUserName}
											{#if device.LastUserId && user}
												<a
													class="user"
													href={userProfileHref(device)}
													aria-label={i18n.t('App.DevicesUserProfile', [device.LastUserName])}
												>
													<UserAvatar user={avatarUser(device)} client={resolvedClient} size={28} />
													<span class="user-name">{device.LastUserName}</span>
												</a>
											{:else}
												<span class="user">
													<UserAvatar user={avatarUser(device)} client={resolvedClient} size={28} />
													<span class="user-name">{device.LastUserName}</span>
												</span>
											{/if}
										{:else}
											<span class="muted">—</span>
										{/if}
									</td>
									<td class="col-actions" data-label={i18n.t('App.DevicesActions')}>
										<div class="row-actions">
											<button
												class="icon-button"
												type="button"
												aria-label={i18n.t('App.DevicesEditFor', [name])}
												title={i18n.t('Edit')}
												disabled={store.savingId === device.Id || store.deleting}
												onclick={() => startEdit(device)}
											>
												<svg
													viewBox="0 0 24 24"
													width="18"
													height="18"
													fill="none"
													stroke="currentColor"
													stroke-width="1.8"
													stroke-linecap="round"
													stroke-linejoin="round"
													aria-hidden="true"
													focusable="false"
												>
													<path d="M4 20h4l10-10-4-4L4 16v4z" />
													<path d="m13.5 6.5 4 4" />
												</svg>
											</button>
											{#if current}
												<button
													class="icon-button danger"
													type="button"
													disabled
													aria-label={i18n.t('App.DevicesDeleteCurrent')}
													title={i18n.t('App.DevicesDeleteCurrent')}
												>
													<svg
														viewBox="0 0 24 24"
														width="18"
														height="18"
														fill="none"
														stroke="currentColor"
														stroke-width="1.8"
														stroke-linecap="round"
														stroke-linejoin="round"
														aria-hidden="true"
														focusable="false"
													>
														<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
													</svg>
												</button>
											{:else}
												<button
													class="icon-button danger"
													type="button"
													aria-label={i18n.t('App.DevicesDeleteFor', [name])}
													title={i18n.t('Delete')}
													disabled={store.deleting}
													onclick={() => askDelete(device)}
												>
													<svg
														viewBox="0 0 24 24"
														width="18"
														height="18"
														fill="none"
														stroke="currentColor"
														stroke-width="1.8"
														stroke-linecap="round"
														stroke-linejoin="round"
														aria-hidden="true"
														focusable="false"
													>
														<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
													</svg>
												</button>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<footer class="pagination">
					<p>{i18n.t('App.DevicesPageRange', [range.start, range.end, filtered.length])}</p>
					<div class="pager">
						{#if safePageIndex > 0}
							<button type="button" onclick={() => goToPage(-1)}>
								{i18n.t('Previous')}
							</button>
						{/if}
						{#if safePageIndex < maxPage}
							<button type="button" onclick={() => goToPage(1)}>
								{i18n.t('Next')}
							</button>
						{/if}
					</div>
				</footer>
			{/if}
		</div>
	{/if}

	<ConfirmDialog
		open={pendingDelete !== null}
		title={i18n.t('HeaderDeleteDevice')}
		message={i18n.t('DeleteDeviceConfirmation')}
		confirmLabel={i18n.t('Delete')}
		danger
		busy={store.deleting}
		onConfirm={confirmDelete}
		onCancel={() => (pendingDelete = null)}
	/>

	<ConfirmDialog
		open={deleteAllOpen}
		title={i18n.t('HeaderDeleteDevices')}
		message={i18n.t('DeleteDevicesConfirmation')}
		confirmLabel={i18n.t('Delete')}
		danger
		busy={store.deleting}
		onConfirm={confirmDeleteAll}
		onCancel={() => (deleteAllOpen = false)}
	/>
</DashboardShell>

<style>
	.devices {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 100%;
		min-width: 0;
	}

	.banner {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-danger);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.delete-all,
	.filter-toggle,
	.pagination button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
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

	.delete-all {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.delete-all:hover:not(:disabled),
	.filter-toggle:hover,
	.pagination button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.delete-all:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.delete-all:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.delete-all:focus-visible,
	.filter-toggle:focus-visible,
	.filters button:focus-visible,
	.filters input:focus-visible,
	.filters select:focus-visible,
	.pagination button:focus-visible,
	.icon-button:focus-visible,
	.name-edit input:focus-visible,
	.user:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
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
		min-width: 0;
		border-collapse: collapse;
		table-layout: auto;
		font-size: var(--font-size-14);
	}

	th,
	td {
		padding: var(--space-8) var(--space-12);
		text-align: start;
		vertical-align: middle;
	}

	thead th {
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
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

	.col-name {
		width: 205px;
	}

	.col-app {
		width: 150px;
	}

	.col-user {
		width: 105px;
	}

	.col-actions {
		width: 120px;
		text-align: end;
	}

	td.col-date,
	td.col-user {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	td.col-name,
	td.col-app {
		overflow-wrap: anywhere;
	}

	.device-name {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
		font-weight: var(--font-weight-medium);
	}

	.device-name,
	.device-name > * {
		overflow-wrap: anywhere;
	}

	.device-icon {
		flex: none;
		width: 20px;
		height: 20px;
		object-fit: contain;
	}

	.name-edit {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4);
		min-width: 0;
	}

	.name-edit input {
		flex: 1;
		min-width: 0;
		min-height: var(--control-min);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.icon-button {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		cursor: pointer;
	}

	.icon-button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.icon-button.danger {
		color: var(--color-danger);
	}

	.icon-button.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-danger);
	}

	.icon-button.confirm {
		color: var(--color-accent-text);
	}

	.icon-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.row-actions {
		display: flex;
		gap: var(--space-8);
		justify-content: flex-end;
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

	.user-name {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.muted {
		color: var(--color-text-muted);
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
		.filter-toggle {
			flex: 1;
		}

		/* Table en cartes : à 390 px, cinq colonnes ne tiennent pas sans couper
		   le nom et l'application. Les libellés restent portés par `data-label`. */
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
			grid-template-columns: 112px minmax(0, 1fr);
			gap: var(--space-8);
			padding: 0;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
		}

		td.col-date,
		td.col-name,
		td.col-app,
		td.col-user,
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
	}
</style>
