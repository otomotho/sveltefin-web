<script lang="ts">
	/**
	 * « Ajouter à une playlist » : sélection d'une playlist modifiable, puis un
	 * seul `POST /Playlists/{id}/Items?ids=…` pour tout le lot.
	 *
	 * La liste ne montre que les playlists où l'utilisateur a `CanEdit`, comme
	 * `populatePlaylists` de la référence.
	 */
	import { tick } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';
	import Empty from '#lib/ui/states/Empty.svelte';

	let {
		open,
		itemIds,
		client,
		userId,
		onClose,
		onAdded = undefined,
		onCreateNew = undefined
	}: {
		open: boolean;
		itemIds: readonly string[];
		client: JellyfinApiClient | null;
		userId: string | null;
		onClose: () => void;
		onAdded?: (playlistId: string) => void;
		/** Bascule vers la création avec les mêmes items (option `OptionNew`). */
		onCreateNew?: () => void;
	} = $props();

	const i18n = getI18nStore();

	let panel = $state<HTMLDivElement | null>(null);
	let playlists = $state.raw<BaseItemDto[]>([]);
	let status = $state<'idle' | 'loading' | 'ready' | 'error'>('idle');
	let selected = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let requestId = 0;

	const titleId = 'add-to-playlist-title';

	$effect(() => {
		if (!open) return;

		selected = '';
		error = null;
		busy = false;
		void load();

		const body = document.body;
		const previousOverflow = body.style.overflow;
		body.style.overflow = 'hidden';
		void tick().then(() => {
			if (!open) return;
			(getFocusableElements(panel)[0] ?? panel)?.focus();
		});

		return () => {
			body.style.overflow = previousOverflow;
		};
	});

	async function load(): Promise<void> {
		if (!client || !userId) {
			status = 'error';
			return;
		}

		const current = ++requestId;
		status = 'loading';
		try {
			const result = await client.getPlaylists({
				userId,
				sortBy: ['SortName'],
				enableUserData: false
			});
			const candidates = result.Items ?? [];
			const permissions = await Promise.all(
				candidates.map(async (playlist) => {
					if (!playlist.Id) return false;
					try {
						const user = await client.getPlaylistUser(playlist.Id, userId);
						return user.CanEdit === true;
					} catch {
						return false;
					}
				})
			);
			if (current !== requestId) return;
			playlists = candidates.filter((_, index) => permissions[index] === true);
			status = 'ready';
		} catch {
			if (current !== requestId) return;
			playlists = [];
			status = 'error';
		}
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (!busy) onClose();
			return;
		}

		trapTabKey(panel, event);
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (busy) return;
		if (!client || !selected) {
			error = i18n.t('App.PlaylistChooseRequired');
			return;
		}

		busy = true;
		error = null;
		try {
			// Un seul appel pour toute la sélection : jamais une requête par item.
			await client.addToPlaylist(selected, itemIds, { userId: userId ?? undefined });
			onAdded?.(selected);
		} catch {
			error = i18n.t('PlaylistError.AddFailed');
			busy = false;
		}
	}
</script>

{#if open}
	<div class="dialog-layer" data-overlay>
		<button
			class="scrim"
			type="button"
			tabindex="-1"
			aria-label={i18n.t('ButtonClose')}
			onclick={() => {
				if (!busy) onClose();
			}}
		></button>

		<div
			bind:this={panel}
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			tabindex="-1"
			data-testid="add-to-playlist-dialog"
			onkeydown={handleKeydown}
		>
			<h2 id={titleId}>{i18n.t('HeaderAddToPlaylist')}</h2>

			<p class="count" data-testid="add-to-playlist-count">
				{i18n.t('App.PlaylistItemsCount', [String(itemIds.length)])}
			</p>

			{#if status === 'loading' || status === 'idle'}
				<p class="hint" role="status">{i18n.t('App.Loading')}</p>
			{:else if status === 'error'}
				<p class="error" role="alert">{i18n.t('PlaylistError.AddFailed')}</p>
			{:else if playlists.length === 0}
				<div class="empty-block">
					<Empty title={i18n.t('App.PlaylistNoneEditable')} headingLevel={3} />
				</div>
			{:else}
				<form onsubmit={submit}>
					<label class="field">
						<span class="field-label">{i18n.t('LabelPlaylist')}</span>
						<select
							class="select"
							value={selected}
							onchange={(event) => (selected = event.currentTarget.value)}
							disabled={busy}
							data-testid="add-to-playlist-select"
						>
							<option value="">{i18n.t('App.PlaylistChoose')}</option>
							{#each playlists as playlist (playlist.Id)}
								<option value={playlist.Id}>{playlist.Name}</option>
							{/each}
						</select>
					</label>

					{#if error}
						<p class="error" role="alert" data-testid="add-to-playlist-error">{error}</p>
					{/if}

					<div class="actions">
						<button
							class="button"
							type="button"
							disabled={busy}
							onclick={() => {
								if (!busy) onClose();
							}}
						>
							{i18n.t('ButtonCancel')}
						</button>
						<button
							class="button primary"
							type="submit"
							disabled={busy}
							data-testid="add-to-playlist-submit"
						>
							{i18n.t('AddToPlaylist')}
						</button>
					</div>
				</form>
			{/if}

			{#if onCreateNew}
				<button
					class="link-button"
					type="button"
					disabled={busy}
					data-testid="add-to-playlist-new"
					onclick={onCreateNew}
				>
					{i18n.t('NewPlaylist')}
				</button>
			{/if}
		</div>
	</div>
{/if}

<style>
	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
	}

	.scrim {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
	}

	.dialog {
		position: relative;
		width: min(440px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow-y: auto;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-card);
	}

	h2 {
		margin: 0 0 var(--space-8);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.count,
	.hint {
		margin: 0 0 var(--space-16);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin-bottom: var(--space-16);
	}

	.field-label {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-16);
	}

	.select:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.error {
		margin: 0 0 var(--space-16);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-8);
	}

	.button {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button.primary:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:focus-visible,
	.link-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.button:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	.empty-block {
		margin-bottom: var(--space-16);
	}

	.link-button {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-12);
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-accent-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		text-decoration: underline;
		cursor: pointer;
	}

	@media (min-width: 1920px) {
		.select,
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
