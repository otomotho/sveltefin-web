<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { AuthenticationInfo, JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveKeysClient } from './client.js';
	import KeysDialog from './KeysDialog.svelte';
	import { formatKeyDate, keyIdentity } from './model.js';
	import { createKeysStore, type KeysFailure } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const store = untrack(() => createKeysStore({ client: resolveKeysClient(clientProp) }));

	let createOpen = $state(false);
	let createName = $state('');
	let createError = $state<string | null>(null);
	let pendingRevoke = $state<AuthenticationInfo | null>(null);
	let actionError = $state<string | null>(null);
	let copied = $state(false);
	let copyError = $state(false);

	const revealed = $derived(store.revealed);
	const canSubmit = $derived(!store.busy && createName.trim().length > 0);

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	function openCreate(): void {
		actionError = null;
		createError = null;
		createName = '';
		createOpen = true;
	}

	function closeCreate(): void {
		if (store.busy) return;
		createOpen = false;
		createName = '';
		createError = null;
	}

	function updateName(value: string): void {
		createName = value;
		if (createError) createError = null;
	}

	function failureMessage(reason: KeysFailure | undefined): string {
		return reason === 'missing' ? i18n.t('App.KeysMissingError') : i18n.t('App.KeysCreateError');
	}

	async function submitCreate(): Promise<void> {
		if (store.busy) return;

		const name = createName.trim();
		if (!name) {
			createError = i18n.t('App.KeysNameRequired');
			return;
		}

		const result = await store.create(name);
		createOpen = false;
		createName = '';

		if (result.ok) return;
		actionError = failureMessage(result.reason);
	}

	function askRevoke(entry: AuthenticationInfo): void {
		actionError = null;
		pendingRevoke = entry;
	}

	function cancelRevoke(): void {
		if (store.busy) return;
		pendingRevoke = null;
	}

	async function confirmRevoke(): Promise<void> {
		const entry = pendingRevoke;
		if (!entry) return;

		const result = await store.revoke(entry);
		pendingRevoke = null;
		if (!result.ok) actionError = i18n.t('App.KeysRevokeError');
	}

	function closeReveal(): void {
		store.clearRevealed();
		copied = false;
		copyError = false;
	}

	async function copySecret(): Promise<void> {
		const secret = revealed?.secret;
		if (!secret) return;

		try {
			await navigator.clipboard.writeText(secret);
			copied = true;
			copyError = false;
		} catch {
			copied = false;
			copyError = true;
		}
	}
</script>

<DashboardShell {resolution}>
	<div class="keys" data-testid="keys-page" data-route-id={resolution.route.id}>
		<p class="help">{i18n.t('HeaderApiKeysHelp')}</p>

		{#if actionError}
			<p class="alert" role="alert">{actionError}</p>
		{/if}

		<div class="toolbar">
			<button class="primary create" type="button" disabled={store.busy} onclick={openCreate}>
				<svg
					viewBox="0 0 24 24"
					width="20"
					height="20"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="M12 5v14M5 12h14" />
				</svg>
				{i18n.t('HeaderNewApiKey')}
			</button>
		</div>

		{#if store.status === 'idle' || store.status === 'loading'}
			<Loading variant="text" rows={5} label={i18n.t('App.Loading')} />
		{:else if store.status === 'error'}
			<ErrorState
				headingLevel={2}
				title={i18n.t('HeaderApiKeys')}
				message={i18n.t('ApiKeysLoadError')}
				onRetry={() => store.load()}
			/>
		{:else if store.status === 'empty'}
			<Empty
				title={i18n.t('App.KeysEmptyTitle')}
				description={i18n.t('App.KeysEmptyHelp')}
				headingLevel={2}
			/>
		{:else}
			<div class="table-wrap">
				<table aria-busy={store.busy}>
					<caption class="visually-hidden">{i18n.t('HeaderApiKeys')}</caption>
					<thead>
						<tr>
							<th scope="col" class="col-key">{i18n.t('HeaderApiKey')}</th>
							<th scope="col" class="col-app">{i18n.t('HeaderApp')}</th>
							<th scope="col" class="col-date">{i18n.t('HeaderDateIssued')}</th>
							<th scope="col" class="col-actions">
								<span class="visually-hidden">{i18n.t('App.KeysActions')}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{#each store.keys as entry, index (keyIdentity(entry, index))}
							{@const created = formatKeyDate(entry.DateCreated, i18n.locale)}
							<tr data-testid="key-row">
								<td class="col-key" data-label={i18n.t('HeaderApiKey')}>
									<span class="masked" aria-hidden="true">••••••••••••</span>
									<span class="visually-hidden">{i18n.t('App.KeysSecretMasked')}</span>
								</td>
								<td class="col-app" data-label={i18n.t('HeaderApp')}>
									{entry.AppName ?? '—'}
								</td>
								<td class="col-date" data-label={i18n.t('HeaderDateIssued')}>
									{#if created}
										<time datetime={entry.DateCreated}>{created}</time>
									{:else}
										—
									{/if}
								</td>
								<td class="col-actions" data-label={i18n.t('App.KeysActions')}>
									<button
										class="revoke"
										type="button"
										disabled={store.busy}
										aria-label={i18n.t('App.KeysRevokeFor', [entry.AppName ?? ''])}
										title={i18n.t('ButtonRevoke')}
										onclick={() => askRevoke(entry)}
									>
										<svg
											viewBox="0 0 24 24"
											width="20"
											height="20"
											fill="none"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											aria-hidden="true"
											focusable="false"
										>
											<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
										</svg>
									</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</DashboardShell>

<KeysDialog
	open={createOpen}
	title={i18n.t('HeaderNewApiKey')}
	busy={store.busy}
	onClose={closeCreate}
>
	<form
		id="keys-create-form"
		onsubmit={(event) => {
			event.preventDefault();
			void submitCreate();
		}}
	>
		<label class="field">
			<span class="field-label">{i18n.t('LabelAppName')}</span>
			<input
				class="field-input"
				type="text"
				name="app"
				autocomplete="off"
				value={createName}
				oninput={(event) => updateName(event.currentTarget.value)}
				aria-describedby="keys-name-help"
				aria-required="true"
				aria-invalid={createError ? 'true' : undefined}
			/>
		</label>
		<p id="keys-name-help" class="help-text">{i18n.t('LabelAppNameExample')}</p>
		{#if createError}
			<p class="field-error" role="alert">{createError}</p>
		{/if}
	</form>

	{#snippet actions()}
		<button class="secondary" type="button" disabled={store.busy} onclick={closeCreate}>
			{i18n.t('ButtonCancel')}
		</button>
		<button class="primary" type="button" disabled={!canSubmit} onclick={submitCreate}>
			{i18n.t('Create')}
		</button>
	{/snippet}
</KeysDialog>

<KeysDialog
	open={revealed !== null}
	title={i18n.t('App.KeysSecretTitle')}
	busy={store.busy}
	onClose={closeReveal}
>
	{#if revealed}
		<p class="dialog-text">{i18n.t('App.KeysSecretOnce')}</p>
		<code class="secret" data-testid="keys-secret" aria-label={i18n.t('App.KeysSecretLabel')}>
			{revealed.secret}
		</code>
		<p class="secret-app">{revealed.appName}</p>
		{#if copyError}
			<p class="field-error" role="alert">{i18n.t('App.KeysCopyError')}</p>
		{/if}
	{/if}

	{#snippet actions()}
		<button class="secondary" type="button" onclick={closeReveal}>
			{i18n.t('ButtonClose')}
		</button>
		<button class="primary" type="button" onclick={copySecret}>
			{copied ? i18n.t('App.KeysCopied') : i18n.t('App.KeysCopy')}
		</button>
	{/snippet}
</KeysDialog>

<KeysDialog
	open={pendingRevoke !== null}
	title={i18n.t('HeaderConfirmRevokeApiKey')}
	busy={store.busy}
	onClose={cancelRevoke}
>
	<p class="dialog-text">{i18n.t('MessageConfirmRevokeApiKey')}</p>
	{#if pendingRevoke?.AppName}
		<p class="secret-app">{pendingRevoke.AppName}</p>
	{/if}

	{#snippet actions()}
		<button class="secondary" type="button" disabled={store.busy} onclick={cancelRevoke}>
			{i18n.t('ButtonCancel')}
		</button>
		<button class="primary danger" type="button" disabled={store.busy} onclick={confirmRevoke}>
			{i18n.t('Delete')}
		</button>
	{/snippet}
</KeysDialog>

<style>
	.keys {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 100%;
		min-width: 0;
	}

	.help {
		max-width: 75ch;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.alert {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-danger);
		font-size: var(--font-size-14);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12);
	}

	button,
	.field-input {
		font: inherit;
	}

	.toolbar button,
	.primary,
	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.primary.danger {
		border-color: var(--color-danger);
		background: var(--color-danger);
		color: var(--color-on-accent);
	}

	.secondary {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.toolbar button:hover:not(:disabled),
	.primary:hover:not(:disabled),
	.secondary:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	button:focus-visible,
	.field-input:focus-visible,
	.revoke:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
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
		min-width: 720px;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--font-size-14);
	}

	th,
	td {
		padding: var(--space-12);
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

	.col-key {
		width: 260px;
	}

	.col-date {
		width: 220px;
	}

	.col-actions {
		width: 64px;
		text-align: end;
	}

	.masked {
		letter-spacing: 0.12em;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-muted);
	}

	td.col-app,
	td.col-date {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.revoke {
		display: inline-grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--color-danger);
		cursor: pointer;
	}

	.revoke:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.revoke:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.field-label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.field-input {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	.field-input[aria-invalid='true'] {
		border-color: var(--color-danger);
	}

	.help-text,
	.field-error {
		margin: var(--space-8) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		line-height: var(--line-height-body);
	}

	.field-error {
		color: var(--color-danger);
	}

	.dialog-text {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.secret {
		display: block;
		width: 100%;
		box-sizing: border-box;
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: var(--font-size-14);
		line-height: 1.6;
		letter-spacing: 0.02em;
		overflow-wrap: anywhere;
		user-select: all;
		cursor: text;
	}

	.secret-app {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (max-width: 639px) {
		/* Même bascule que le journal d'activité : cartes empilées, aucun
		   débordement horizontal et libellés conservés par `data-label`. */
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
			/* Le libellé prend sa largeur utile (« DATE DE PUBLICATION ») sans
			   empiéter sur la valeur : une largeur fixe débordait à 390 px. */
			grid-template-columns: auto minmax(0, 1fr);
			gap: var(--space-8);
			padding: 0;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
		}

		td.col-key,
		td.col-app,
		td.col-date,
		td.col-actions {
			width: auto;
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

		.toolbar button {
			width: 100%;
		}
	}
</style>
