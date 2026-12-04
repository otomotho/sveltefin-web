<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, VirtualFolderInfo } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveActiveClient } from './active-client.js';
	import LibraryEditorDialog from './LibraryEditorDialog.svelte';
	import { COLLECTION_TYPES, collectionTypeLabelKey } from './collection-types.js';
	import { createLibrariesStore, type LibraryDraftErrors } from './store.svelte.js';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const store = untrack(() => createLibrariesStore({ client: resolveActiveClient(client) }));

	let showAdd = $state(false);
	let draftName = $state('');
	let draftType = $state('');
	let draftPath = $state('');
	let fieldErrors = $state<LibraryDraftErrors>({});

	let renaming = $state<string | null>(null);
	let renameValue = $state('');

	let confirmingDelete = $state<string | null>(null);
	let editing = $state<VirtualFolderInfo | null>(null);

	onMount(() => {
		void store.load();
	});

	function toggleAdd(): void {
		showAdd = !showAdd;
		fieldErrors = {};
	}

	function resetDraft(): void {
		draftName = '';
		draftType = '';
		draftPath = '';
		fieldErrors = {};
		showAdd = false;
	}

	async function submitAdd(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const result = await store.add({
			name: draftName,
			collectionType: draftType,
			path: draftPath
		});

		if (result.ok) {
			resetDraft();
			return;
		}

		fieldErrors = result.fieldErrors;
	}

	function startRename(item: VirtualFolderInfo): void {
		renaming = item.Name ?? '';
		renameValue = item.Name ?? '';
		confirmingDelete = null;
	}

	function cancelRename(): void {
		renaming = null;
		renameValue = '';
	}

	async function submitRename(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (renaming === null) return;

		const ok = await store.rename(renaming, renameValue);
		if (ok) cancelRename();
	}

	function startEdit(item: VirtualFolderInfo): void {
		editing = item;
		renaming = null;
		confirmingDelete = null;
	}

	function askDelete(item: VirtualFolderInfo): void {
		confirmingDelete = item.Name ?? null;
		renaming = null;
	}

	async function confirmDelete(name: string): Promise<void> {
		const ok = await store.remove(name);
		if (ok) confirmingDelete = null;
	}

	function typeLabel(collectionType: string | null | undefined): string {
		return i18n.t(collectionTypeLabelKey(collectionType));
	}
</script>

<div class="libraries" data-testid="libraries-panel">
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="cards" cards={4} />
	{:else if store.status === 'error'}
		<ErrorState
			title={i18n.t('HeaderLibraries')}
			message={i18n.t('LibrariesLoadError')}
			onRetry={() => store.load()}
		/>
	{:else}
		<div class="toolbar">
			<button class="button primary" type="button" onclick={toggleAdd} aria-expanded={showAdd}>
				{i18n.t('ButtonAddMediaLibrary')}
			</button>
		</div>

		{#if store.actionError}
			<p class="action-error" role="alert">{i18n.t('App.LibrariesActionError')}</p>
		{/if}

		{#if showAdd}
			<form class="add-form" onsubmit={(event) => void submitAdd(event)}>
				<div class="field">
					<label for="library-name">{i18n.t('App.LibrariesName')}</label>
					<input
						id="library-name"
						name="name"
						type="text"
						value={draftName}
						oninput={(event) => (draftName = event.currentTarget.value)}
						aria-invalid={fieldErrors.name ? 'true' : undefined}
						disabled={store.busy}
					/>
					{#if fieldErrors.name}
						<p class="field-error">{i18n.t('LibraryNameInvalid')}</p>
					{/if}
				</div>

				<div class="field">
					<label for="library-type">{i18n.t('App.LibrariesType')}</label>
					<select
						id="library-type"
						name="collectionType"
						value={draftType}
						onchange={(event) => (draftType = event.currentTarget.value)}
						disabled={store.busy}
					>
						{#each COLLECTION_TYPES as type (type.value)}
							<option value={type.value}>{i18n.t(type.labelKey)}</option>
						{/each}
					</select>
				</div>

				<div class="field">
					<label for="library-path">{i18n.t('App.LibrariesPath')}</label>
					<input
						id="library-path"
						name="path"
						type="text"
						value={draftPath}
						oninput={(event) => (draftPath = event.currentTarget.value)}
						aria-invalid={fieldErrors.path ? 'true' : undefined}
						disabled={store.busy}
					/>
					{#if fieldErrors.path}
						<p class="field-error">{i18n.t('PleaseAddAtLeastOneFolder')}</p>
					{/if}
				</div>

				<div class="form-actions">
					<button class="button primary" type="submit" disabled={store.busy}>
						{i18n.t('App.LibrariesAdd')}
					</button>
					<button class="button" type="button" onclick={resetDraft} disabled={store.busy}>
						{i18n.t('ButtonCancel')}
					</button>
				</div>
			</form>
		{/if}

		{#if store.items.length === 0}
			<Empty
				title={i18n.t('App.LibrariesEmptyTitle')}
				description={i18n.t('App.LibrariesEmptyHelp')}
			/>
		{:else}
			<ul class="cards">
				{#each store.items as item (item.ItemId ?? item.Name)}
					{@const name = item.Name ?? ''}
					<li>
						<article class="card" aria-label={name}>
							<div class="card-heading">
								<h3>{name}</h3>
								<p class="card-type">{typeLabel(item.CollectionType)}</p>
							</div>

							{#if item.Locations && item.Locations.length > 0}
								<ul class="paths">
									{#each item.Locations as location (location)}
										<li><code>{location}</code></li>
									{/each}
								</ul>
							{/if}

							{#if renaming === name}
								<form class="rename-form" onsubmit={(event) => void submitRename(event)}>
									<label for="rename-{item.ItemId ?? 'library'}">{i18n.t('LabelNewName')}</label>
									<input
										id="rename-{item.ItemId ?? 'library'}"
										name="newName"
										type="text"
										value={renameValue}
										oninput={(event) => (renameValue = event.currentTarget.value)}
										disabled={store.busy}
									/>
									<div class="form-actions">
										<button class="button primary" type="submit" disabled={store.busy}>
											{i18n.t('App.LibrariesRenameSubmit')}
										</button>
										<button class="button" type="button" onclick={cancelRename} disabled={store.busy}>
											{i18n.t('ButtonCancel')}
										</button>
									</div>
								</form>
							{:else if confirmingDelete === name}
								<div class="confirm">
									<p>{i18n.t('MessageAreYouSureYouWishToRemoveMediaFolder')}</p>
									{#if item.Locations && item.Locations.length > 0}
										<p>{i18n.t('MessageTheFollowingLocationWillBeRemovedFromLibrary')}</p>
										<ul class="paths">
											{#each item.Locations as location (location)}
												<li><code>{location}</code></li>
											{/each}
										</ul>
									{/if}
									<div class="form-actions">
										<button
											class="button danger"
											type="button"
											onclick={() => void confirmDelete(name)}
											disabled={store.busy}
										>
											{i18n.t('App.LibrariesConfirmDelete')}
										</button>
										<button
											class="button"
											type="button"
											onclick={() => (confirmingDelete = null)}
											disabled={store.busy}
										>
											{i18n.t('ButtonCancel')}
										</button>
									</div>
								</div>
							{/if}

							<div class="actions">
								<button
									class="button"
									type="button"
									onclick={() => startEdit(item)}
									disabled={store.busy}
								>
									{i18n.t('ManageLibrary')}
								</button>
								<button
									class="button"
									type="button"
									aria-label={i18n.t('App.LibrariesRename', [name])}
									onclick={() => startRename(item)}
									disabled={store.busy}
								>
									{i18n.t('ButtonRename')}
								</button>
								<button
									class="button"
									type="button"
									onclick={() => void store.scan(item.ItemId)}
									disabled={store.busy || !item.ItemId}
								>
									{i18n.t('ScanLibrary')}
								</button>
								<button
									class="button danger"
									type="button"
									aria-label={i18n.t('App.LibrariesDelete', [name])}
									onclick={() => askDelete(item)}
									disabled={store.busy}
								>
									{i18n.t('ButtonRemove')}
								</button>
							</div>
						</article>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>

{#if editing}
	<LibraryEditorDialog
		library={editing}
		{client}
		onClose={() => (editing = null)}
		onChanged={() => void store.load()}
	/>
{/if}

<style>
	.libraries {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		min-width: 0;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
	}

	.button {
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

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.primary:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.danger {
		border-color: var(--color-danger, var(--color-border));
		color: var(--color-danger-text, var(--color-text));
	}

	.action-error,
	.field-error {
		margin: 0;
		color: var(--color-danger-text, var(--color-accent-text));
		font-size: var(--font-size-14);
	}

	.action-error {
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.add-form,
	.rename-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.field,
	.rename-form {
		min-width: 0;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	input,
	select {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	input:focus-visible,
	select:focus-visible,
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.form-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
	}

	.cards {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		height: 100%;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.card-heading {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	h3 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
		overflow-wrap: anywhere;
	}

	.card-type {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.paths {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	code {
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: auto;
	}

	.confirm {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		padding-top: var(--space-12);
		border-top: 1px solid var(--color-border);
	}

	.confirm p {
		margin: 0;
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1024px) {
		.cards {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (min-width: 1920px) {
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
