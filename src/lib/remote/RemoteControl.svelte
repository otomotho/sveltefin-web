<script lang="ts">
	import { onDestroy, untrack } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { formatRuntimeTicks } from '#lib/media-list/format.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		REMOTE_FORWARD_SECONDS,
		REMOTE_REWIND_SECONDS,
		SEEK_STEPS,
		durationLabel,
		positionLabel,
		shiftedTicks,
		supportsCommand,
		ticksFromPermille
	} from './model.js';
	import { RemoteControlStore, type RemoteControlApi } from './store.svelte.js';

	/**
	 * Télécommande de session distante (issue 216), intégrée à `#/queue`.
	 *
	 * La référence (`jellyfin-web@4be956d`) place `RemoteControl` dans l'OSD
	 * now-playing de `#/queue` (`playback/queue/index.js`) et le branche sur
	 * `playbackManager` quand le lecteur courant n'est pas local. Chez nous
	 * `#/queue` reste le gestionnaire de file (issue 179) : la télécommande y est un
	 * panneau secondaire, replié par défaut, qui ne crée aucun média et ne fait
	 * que relayer des commandes au serveur.
	 *
	 * **L'état affiché est celui de `GET /Sessions`** : chaque commande est
	 * suivie d'un rechargement, aucune bascule optimiste n'est appliquée.
	 */
	let {
		client = undefined,
		ownDeviceId = null,
		store = undefined
	}: {
		/** Client injectable en test ; le client de la page sinon. */
		client?: RemoteControlApi | null;
		/** `DeviceId` de cet onglet : sa propre session n'est jamais proposée. */
		ownDeviceId?: string | null;
		/** Store injectable en test ; construit depuis `client` sinon. */
		store?: RemoteControlStore;
	} = $props();

	const i18n = getI18nStore();
	const remote = untrack(
		() => store ?? new RemoteControlStore({ client: client ?? null, ownDeviceId })
	);

	let expanded = $state(false);
	let announcement = $state('');
	let messageHeader = $state('');
	let messageText = $state('');
	let typedText = $state('');
	let seekPreview = $state<number | null>(null);

	const selected = $derived(remote.selected);
	const stateLabel = $derived(
		!selected || !selected.hasMedia
			? i18n.t('App.RemoteStateIdle')
			: selected.paused
				? i18n.t('App.RemoteStatePaused')
				: i18n.t('App.RemoteStatePlaying')
	);
	const shownPermille = $derived(seekPreview ?? selected?.progressPermille ?? 0);
	const shownPosition = $derived(
		seekPreview === null
			? positionLabel(selected)
			: formatRuntimeTicks(ticksFromPermille(selected, seekPreview))
	);
	const canMessage = $derived(supportsCommand(selected, 'DisplayMessage'));
	const canSendText = $derived(supportsCommand(selected, 'SendString'));

	onDestroy(() => remote.destroy());

	function toggle(): void {
		expanded = !expanded;
		if (expanded) remote.start();
		else remote.stop();
	}

	async function run(action: Promise<boolean>, sentKey: string | null = null): Promise<void> {
		const ok = await action;
		if (ok && sentKey) announcement = i18n.t(sentKey);
		else if (!ok && remote.actionError) announcement = i18n.t('App.RemoteCommandFailed');
	}

	function onTargetChange(event: Event): void {
		remote.select((event.currentTarget as HTMLSelectElement).value);
	}

	function onSeekInput(event: Event): void {
		seekPreview = Number((event.currentTarget as HTMLInputElement).value);
	}

	async function onSeekCommit(event: Event): Promise<void> {
		const permille = Number((event.currentTarget as HTMLInputElement).value);
		const ticks = ticksFromPermille(selected, permille);
		seekPreview = null;
		if (ticks !== null) await run(remote.seekTo(ticks));
	}

	async function onMessageSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const ok = await remote.sendMessage(messageHeader, messageText);
		if (ok) {
			messageHeader = '';
			messageText = '';
			announcement = i18n.t('MessageSent');
		} else if (remote.actionError) {
			announcement = i18n.t('App.RemoteCommandFailed');
		}
	}

	async function onTextSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const ok = await remote.sendText(typedText);
		if (ok) {
			typedText = '';
			announcement = i18n.t('TextSent');
		} else if (remote.actionError) {
			announcement = i18n.t('App.RemoteCommandFailed');
		}
	}
</script>

<section class="remote" data-testid="remote-control" data-expanded={expanded ? 'true' : 'false'}>
	<button
		type="button"
		class="remote-toggle"
		data-testid="remote-toggle"
		aria-expanded={expanded}
		aria-controls="remote-panel"
		onclick={toggle}
	>
		<span class="remote-toggle-icon" aria-hidden="true">⌘</span>
		<span class="remote-toggle-text">
			<span class="remote-toggle-title">{i18n.t('App.RemoteTitle')}</span>
			<span class="remote-toggle-hint">{i18n.t('App.RemoteToggleHint')}</span>
		</span>
		<span class="remote-toggle-chevron" aria-hidden="true">{expanded ? '▴' : '▾'}</span>
	</button>

	<p class="visually-hidden" role="status" aria-live="polite" data-testid="remote-announcer">
		{announcement}
	</p>

	{#if expanded}
		<div id="remote-panel" class="remote-panel">
			{#if remote.status === 'loading' && remote.targets.length === 0}
				<Loading rows={2} />
			{:else if remote.status === 'error' && remote.targets.length === 0}
				<ErrorState
					headingLevel={3}
					message={i18n.t('App.RemoteLoadError')}
					retryLabel={i18n.t('Retry')}
					onRetry={() => void remote.refresh()}
				/>
			{:else if !selected}
				<p class="remote-empty" data-testid="remote-empty">{i18n.t('App.RemoteNoSession')}</p>
			{:else}
				<div class="remote-target">
					{#if remote.targets.length > 1}
						<label class="remote-label" for="remote-target">
							{i18n.t('App.RemoteTargetLabel')}
						</label>
						<select
							id="remote-target"
							class="remote-select"
							data-testid="remote-target-select"
							value={selected.id}
							onchange={onTargetChange}
						>
							{#each remote.targets as target (target.id)}
								<option value={target.id}>{target.label}</option>
							{/each}
						</select>
					{:else}
						<p class="remote-label">{i18n.t('App.RemoteTargetLabel')}</p>
						<p class="remote-target-name" data-testid="remote-target-name">{selected.label}</p>
					{/if}
				</div>

				<div class="remote-now" data-testid="remote-now">
					<p class="remote-state" data-testid="remote-state" data-paused={selected.paused}>
						{stateLabel}
					</p>
					<p class="remote-media" data-testid="remote-media-title">
						{selected.hasMedia ? selected.mediaTitle : i18n.t('App.RemoteNothingPlaying')}
					</p>
					{#if selected.mediaSubtitle}
						<p class="remote-subtitle">{selected.mediaSubtitle}</p>
					{/if}

					<div class="remote-timeline">
						<span class="remote-time">{shownPosition || '--:--'}</span>
						<input
							type="range"
							class="remote-seek"
							data-testid="remote-seek"
							min="0"
							max={SEEK_STEPS}
							step="1"
							value={shownPermille}
							disabled={!selected.canSeek}
							aria-label={i18n.t('App.RemoteSeek')}
							oninput={onSeekInput}
							onchange={(event) => void onSeekCommit(event)}
						/>
						<span class="remote-time">{durationLabel(selected) || '--:--'}</span>
					</div>
				</div>

				<div class="remote-transport" role="group" aria-label={i18n.t('App.RemoteTransport')}>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-previous"
						title={i18n.t('ButtonPreviousTrack')}
						aria-label={i18n.t('ButtonPreviousTrack')}
						disabled={!selected.hasMedia || remote.busy}
						onclick={() => void run(remote.previousTrack())}
					>
						<span aria-hidden="true">⏮</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-rewind"
						title={i18n.t('Rewind')}
						aria-label={`${i18n.t('Rewind')} ${REMOTE_REWIND_SECONDS}`}
						disabled={!selected.canSeek || remote.busy}
						onclick={() => {
							const ticks = shiftedTicks(selected, -REMOTE_REWIND_SECONDS);
							if (ticks !== null) void run(remote.seekTo(ticks));
						}}
					>
						<span aria-hidden="true">↺</span>
					</button>
					<button
						type="button"
						class="remote-button primary"
						data-testid="remote-playpause"
						title={selected.paused ? i18n.t('Play') : i18n.t('ButtonPause')}
						aria-label={selected.paused ? i18n.t('Play') : i18n.t('ButtonPause')}
						disabled={!selected.hasMedia || remote.busy}
						onclick={() => void run(remote.togglePlayPause())}
					>
						<span aria-hidden="true">{selected.paused ? '▶' : '⏸'}</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-forward"
						title={i18n.t('FastForward')}
						aria-label={`${i18n.t('FastForward')} ${REMOTE_FORWARD_SECONDS}`}
						disabled={!selected.canSeek || remote.busy}
						onclick={() => {
							const ticks = shiftedTicks(selected, REMOTE_FORWARD_SECONDS);
							if (ticks !== null) void run(remote.seekTo(ticks));
						}}
					>
						<span aria-hidden="true">↻</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-next"
						title={i18n.t('ButtonNextTrack')}
						aria-label={i18n.t('ButtonNextTrack')}
						disabled={!selected.hasMedia || remote.busy}
						onclick={() => void run(remote.nextTrack())}
					>
						<span aria-hidden="true">⏭</span>
					</button>
					<button
						type="button"
						class="remote-button danger"
						data-testid="remote-stop"
						title={i18n.t('ButtonStop')}
						aria-label={i18n.t('ButtonStop')}
						disabled={!selected.hasMedia || remote.busy}
						onclick={() => void run(remote.stopPlayback())}
					>
						<span aria-hidden="true">⏹</span>
					</button>
				</div>

				<div
					class="remote-nav"
					role="group"
					aria-label={i18n.t('HeaderNavigation')}
					data-testid="remote-nav"
				>
					<span></span>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-up"
						title={i18n.t('Up')}
						aria-label={i18n.t('Up')}
						disabled={!supportsCommand(selected, 'MoveUp') || remote.busy}
						onclick={() => void run(remote.navigate('MoveUp'))}
					>
						<span aria-hidden="true">↑</span>
					</button>
					<span></span>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-left"
						title={i18n.t('ButtonArrowLeft')}
						aria-label={i18n.t('ButtonArrowLeft')}
						disabled={!supportsCommand(selected, 'MoveLeft') || remote.busy}
						onclick={() => void run(remote.navigate('MoveLeft'))}
					>
						<span aria-hidden="true">←</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-select"
						title={i18n.t('ButtonOk')}
						aria-label={i18n.t('ButtonOk')}
						disabled={!supportsCommand(selected, 'Select') || remote.busy}
						onclick={() => void run(remote.navigate('Select'))}
					>
						<span aria-hidden="true">✓</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-right"
						title={i18n.t('ButtonArrowRight')}
						aria-label={i18n.t('ButtonArrowRight')}
						disabled={!supportsCommand(selected, 'MoveRight') || remote.busy}
						onclick={() => void run(remote.navigate('MoveRight'))}
					>
						<span aria-hidden="true">→</span>
					</button>
					<span></span>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-back"
						title={i18n.t('ButtonBack')}
						aria-label={i18n.t('ButtonBack')}
						disabled={!supportsCommand(selected, 'Back') || remote.busy}
						onclick={() => void run(remote.navigate('Back'))}
					>
						<span aria-hidden="true">↩</span>
					</button>
					<button
						type="button"
						class="remote-button"
						data-testid="remote-nav-down"
						title={i18n.t('Down')}
						aria-label={i18n.t('Down')}
						disabled={!supportsCommand(selected, 'MoveDown') || remote.busy}
						onclick={() => void run(remote.navigate('MoveDown'))}
					>
						<span aria-hidden="true">↓</span>
					</button>
					<span></span>
				</div>

				{#if canMessage}
					<form class="remote-form" data-testid="remote-message-form" onsubmit={onMessageSubmit}>
						<h3 class="remote-form-title">{i18n.t('HeaderSendMessage')}</h3>
						<label class="remote-label" for="remote-message-header">
							{i18n.t('LabelMessageTitle')}
						</label>
						<input
							id="remote-message-header"
							class="remote-input"
							data-testid="remote-message-header"
							type="text"
							bind:value={messageHeader}
							autocomplete="off"
						/>
						<label class="remote-label" for="remote-message-text">
							{i18n.t('LabelMessageText')}
						</label>
						<input
							id="remote-message-text"
							class="remote-input"
							data-testid="remote-message-text"
							type="text"
							bind:value={messageText}
							autocomplete="off"
						/>
						<button
							type="submit"
							class="remote-submit"
							data-testid="remote-message-send"
							disabled={remote.busy}
						>
							{i18n.t('ButtonSend')}
						</button>
					</form>
				{/if}

				{#if canSendText}
					<form class="remote-form" data-testid="remote-text-form" onsubmit={onTextSubmit}>
						<h3 class="remote-form-title">{i18n.t('HeaderTypeText')}</h3>
						<label class="remote-label" for="remote-text">{i18n.t('HeaderTypeText')}</label>
						<input
							id="remote-text"
							class="remote-input"
							data-testid="remote-text"
							type="text"
							bind:value={typedText}
							autocomplete="off"
						/>
						<button
							type="submit"
							class="remote-submit"
							data-testid="remote-text-send"
							disabled={remote.busy}
						>
							{i18n.t('ButtonSend')}
						</button>
					</form>
				{/if}
			{/if}
		</div>
	{/if}
</section>

<style>
	.remote {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.remote-toggle {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		width: 100%;
		min-height: var(--control-min);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.remote-toggle:focus-visible,
	.remote-button:focus-visible,
	.remote-submit:focus-visible,
	.remote-select:focus-visible,
	.remote-input:focus-visible,
	.remote-seek:focus-visible {
		outline: 3px solid var(--color-focus);
		outline-offset: 2px;
	}

	.remote-toggle-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-20);
	}

	.remote-toggle-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.remote-toggle-title {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.remote-toggle-hint {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.remote-toggle-chevron {
		color: var(--color-text-muted);
	}

	.remote-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
	}

	.remote-target {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.remote-label {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.02em;
		text-transform: uppercase;
	}

	.remote-target-name {
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.remote-select,
	.remote-input {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		box-sizing: border-box;
	}

	.remote-now {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding: var(--space-12);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
	}

	.remote-state {
		margin: 0;
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.remote-state[data-paused='true'] {
		color: var(--color-warning, var(--color-text-muted));
	}

	.remote-media {
		margin: 0;
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
	}

	.remote-subtitle {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.remote-timeline {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin-top: var(--space-8);
	}

	.remote-time {
		flex: 0 0 auto;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.remote-seek {
		flex: 1;
		min-width: 0;
		min-height: var(--control-min);
		accent-color: var(--color-accent);
	}

	.remote-transport {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--space-8);
	}

	.remote-nav {
		display: grid;
		grid-template-columns: repeat(3, var(--control-min));
		justify-content: center;
		gap: var(--space-8);
	}

	.remote-nav > span {
		min-height: 1px;
	}

	.remote-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--control-min);
		min-height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-20);
		cursor: pointer;
	}

	.remote-button:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	.remote-button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.remote-button.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.remote-button:disabled,
	.remote-submit:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.remote-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.remote-form-title {
		margin: 0;
		font-size: var(--font-size-16);
	}

	.remote-submit {
		align-self: flex-start;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font: inherit;
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.remote-empty {
		margin: 0;
		color: var(--color-text-muted);
	}

	@media (min-width: 768px) {
		.remote {
			padding: var(--space-16);
		}

		.remote-transport {
			justify-content: flex-start;
		}

		.remote-nav {
			justify-content: flex-start;
		}

		.remote-form {
			max-width: 32rem;
		}
	}
</style>
