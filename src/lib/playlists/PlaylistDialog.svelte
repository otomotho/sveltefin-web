<script lang="ts">
	/**
	 * Dialogue de création / édition d'une playlist, aligné sur
	 * `components/playlisteditor/playlisteditor.ts` de la référence : le nom est
	 * requis, `PlaylistPublic` pilote `IsPublic`, et les items déjà sélectionnés
	 * partent avec la création en un seul appel.
	 */
	import { tick } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		mode,
		playlistId = undefined,
		initialName = '',
		initialPublic = false,
		itemIds = [],
		client,
		userId,
		onClose,
		onSaved
	}: {
		open: boolean;
		mode: 'create' | 'edit';
		playlistId?: string;
		initialName?: string;
		initialPublic?: boolean;
		/** Items à joindre à la création ; un seul lot pour tout le groupe. */
		itemIds?: readonly string[];
		client: JellyfinApiClient | null;
		userId: string | null;
		onClose: () => void;
		/** `playlistId` est l'id créé (création) ou existant (édition). */
		onSaved: (playlistId?: string, values?: { name: string; isPublic: boolean }) => void;
	} = $props();

	const i18n = getI18nStore();

	let panel = $state<HTMLDivElement | null>(null);
	let name = $state('');
	let isPublic = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const titleId = 'playlist-editor-title';
	const title = $derived(
		mode === 'edit' ? i18n.t('HeaderEditPlaylist') : i18n.t('HeaderNewPlaylist')
	);

	$effect(() => {
		if (!open) return;

		name = initialName;
		isPublic = initialPublic;
		error = null;
		busy = false;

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

		const trimmed = name.trim();
		if (!trimmed) {
			error = i18n.t('App.PlaylistNameRequired');
			return;
		}
		if (!client || !userId) {
			error = i18n.t('PlaylistError.CreateFailed');
			return;
		}

		busy = true;
		error = null;
		try {
			if (mode === 'edit' && playlistId) {
				await client.updatePlaylist(playlistId, { name: trimmed, isPublic });
				onSaved(playlistId, { name: trimmed, isPublic });
			} else {
				const created = await client.createPlaylist({
					name: trimmed,
					itemIds,
					userId,
					isPublic
				});
				onSaved(created.Id, { name: trimmed, isPublic });
			}
		} catch {
			error = i18n.t(mode === 'edit' ? 'PlaylistError.UpdateFailed' : 'PlaylistError.CreateFailed');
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
			data-testid="playlist-editor-dialog"
			onkeydown={handleKeydown}
		>
			<h2 id={titleId}>{title}</h2>

			<form onsubmit={submit}>
				<label class="field">
					<span class="field-label">{i18n.t('LabelName')}</span>
					<input
						class="input"
						type="text"
						name="playlist-name"
						bind:value={name}
						required
						disabled={busy}
						data-testid="playlist-name"
					/>
				</label>

				<label class="check">
					<input type="checkbox" bind:checked={isPublic} disabled={busy} />
					<span>{i18n.t('PlaylistPublic')}</span>
				</label>
				<p class="hint">{i18n.t('PlaylistPublicDescription')}</p>

				{#if error}
					<p class="error" role="alert" data-testid="playlist-editor-error">{error}</p>
				{/if}

				{#if itemIds.length > 0 && mode === 'create'}
					<p class="hint" data-testid="playlist-editor-item-count">
						{i18n.t('App.PlaylistItemsCount', [String(itemIds.length)])}
					</p>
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
					<button class="button primary" type="submit" disabled={busy} data-testid="playlist-save">
						{mode === 'edit' ? i18n.t('Save') : i18n.t('Add')}
					</button>
				</div>
			</form>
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
		margin: 0 0 var(--space-16);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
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

	.input {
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

	.input:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.check {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.check input {
		width: var(--space-20);
		height: var(--space-20);
		accent-color: var(--color-accent);
	}

	.hint {
		margin: 0 0 var(--space-16);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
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

	.button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.button:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	@media (min-width: 1920px) {
		.input,
		.check,
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
