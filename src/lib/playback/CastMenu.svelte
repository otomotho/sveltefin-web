<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import {
		CAST_TICKS_PER_SECOND,
		type CastController,
		type CastErrorKind,
		type CastSnapshot
	} from './cast.js';
	import { formatPlaybackTime } from './osd.js';

	let {
		controller = null,
		open = false,
		title = null,
		seekBackSeconds = 10,
		seekForwardSeconds = 30,
		onClose = undefined,
		onConnect = undefined,
		onStop = undefined
	}: {
		controller?: CastController | null;
		open?: boolean;
		/** Titre du média en cours, affiché dans l'état « en lecture ». */
		title?: string | null;
		seekBackSeconds?: number;
		seekForwardSeconds?: number;
		onClose?: () => void;
		/** Appelé après une connexion réussie : la page charge le média courant. */
		onConnect?: () => void | Promise<void>;
		/** Appelé après l'arrêt : la page reprend en local à cette position. */
		onStop?: (positionTicks: number) => void | Promise<void>;
	} = $props();

	const i18n = getI18nStore();

	let snapshot = $state<CastSnapshot | null>(null);
	let busy = $state(false);

	$effect(() => {
		const current = controller;
		if (!current) {
			snapshot = null;
			return;
		}

		snapshot = current.snapshot;
		return current.subscribe((value) => {
			snapshot = value;
		});
	});

	// Ouverture explicite : seul point d'entrée du chargement du SDK Google.
	$effect(() => {
		if (open && controller) void controller.open();
	});

	const errorKind = $derived<CastErrorKind | null>(snapshot?.error?.kind ?? null);

	const errorLabel = $derived(
		errorKind === 'sdk-blocked'
			? i18n.t('App.CastSdkBlocked')
			: errorKind === 'sdk-offline'
				? i18n.t('App.CastSdkOffline')
				: errorKind === 'sdk-unavailable'
					? i18n.t('App.CastSdkUnavailable')
					: errorKind === 'connect-failed'
						? i18n.t('App.CastConnectFailed')
						: errorKind === 'session-lost'
							? i18n.t('App.CastSessionLost')
							: errorKind === 'playback-error'
								? i18n.t('App.CastPlaybackError')
								: errorKind === 'connection-error'
									? i18n.t('App.CastConnectionError')
									: errorKind
										? i18n.t('App.ErrorGeneric')
										: ''
	);

	const positionLabel = $derived(
		formatPlaybackTime((snapshot?.positionTicks ?? 0) / CAST_TICKS_PER_SECOND)
	);

	const durationLabel = $derived(
		snapshot?.durationTicks == null
			? null
			: formatPlaybackTime(snapshot.durationTicks / CAST_TICKS_PER_SECOND)
	);

	const connectionLabel = $derived(
		snapshot?.connection === 'connected' && snapshot.deviceName
			? i18n.t('App.CastConnectedTo', [snapshot.deviceName])
			: ''
	);

	const mediaLabel = $derived(
		snapshot?.media === 'playing'
			? i18n.t('App.CastPlayingOn', [snapshot.deviceName ?? i18n.t('App.CastDeviceGoogleCast')])
			: snapshot?.media === 'paused'
				? i18n.t('App.CastPausedOn', [snapshot.deviceName ?? i18n.t('App.CastDeviceGoogleCast')])
				: snapshot?.media === 'buffering'
					? i18n.t('App.CastBuffering')
					: ''
	);

	async function connectToDevice(): Promise<void> {
		const current = controller;
		if (!current || busy) return;

		busy = true;
		try {
			await current.connect();
			if (current.snapshot.connection === 'connected') await onConnect?.();
		} finally {
			busy = false;
		}
	}

	async function stopCasting(): Promise<void> {
		const current = controller;
		if (!current || busy) return;

		busy = true;
		try {
			// La référence envoie `Stop` au receiver avant de fermer l'app.
			current.stop();
			const position = await current.disconnect();
			await onStop?.(position);
		} finally {
			busy = false;
		}
	}

	function togglePlay(): void {
		if (!controller || !snapshot) return;
		if (snapshot.media === 'playing') controller.pause();
		else controller.play();
	}

	function seekBy(deltaSeconds: number): void {
		if (!controller || !snapshot) return;
		const position = snapshot.positionTicks + deltaSeconds * CAST_TICKS_PER_SECOND;
		controller.seek(Math.max(0, position));
	}
</script>

{#if open}
	<div class="cast-backdrop">
		<div
			class="cast-panel"
			role="dialog"
			aria-modal="true"
			aria-labelledby="cast-menu-title"
			data-testid="cast-menu"
		>
			<header class="panel-header">
				<h2 id="cast-menu-title" class="panel-title">{i18n.t('App.CastTitle')}</h2>
				<button
					type="button"
					class="close-button"
					data-testid="cast-close"
					aria-label={i18n.t('App.CastClose')}
					onclick={() => onClose?.()}
				>
					{i18n.t('App.Close')}
				</button>
			</header>

			{#if errorKind}
				<p class="error" data-testid="cast-error" data-kind={errorKind} role="alert">
					{errorLabel}
					{#if errorKind.startsWith('sdk-')}
						<span class="fallback">{i18n.t('App.CastLocalFallback')}</span>
					{/if}
				</p>
			{/if}

			{#if !controller}
				<p class="empty" data-testid="cast-no-controller">
					{i18n.t('App.CastSdkUnavailable')}
				</p>
				<p class="help">{i18n.t('App.CastLocalFallback')}</p>
			{:else if snapshot === null || snapshot.sdk === 'loading'}
				<p class="searching" data-testid="cast-searching">
					<span class="spinner" aria-hidden="true"></span>
					{i18n.t('App.CastSearching')}
				</p>
			{:else if snapshot.sdk === 'unavailable'}
				{#if !errorKind}
					<p class="help">{i18n.t('App.CastSdkUnavailable')}</p>
				{/if}
			{:else if snapshot.connection === 'connecting'}
				<p class="searching" data-testid="cast-connecting">
					<span class="spinner" aria-hidden="true"></span>
					{i18n.t('App.CastConnecting')}
				</p>
			{:else if snapshot.connection === 'connected'}
				<div class="session" data-testid="cast-session">
					<p class="status" data-testid="cast-device-name">
						{connectionLabel}
					</p>

					{#if snapshot.media === 'none'}
						<p class="help" data-testid="cast-ready">{i18n.t('App.CastReady')}</p>
					{:else if snapshot.media === 'loading'}
						<p class="searching" data-testid="cast-loading">
							<span class="spinner" aria-hidden="true"></span>
							{i18n.t('App.CastLoading')}
						</p>
					{:else}
						<div class="now-playing" data-testid="cast-now-playing">
							{#if title}
								<p class="media-title">{title}</p>
							{/if}
							<p class="media-state" data-testid="cast-media-state">{mediaLabel}</p>
							<p class="progress">
								<span class="position" data-testid="cast-position">{positionLabel}</span>
								{#if durationLabel}
									<span class="separator" aria-hidden="true">/</span>
									<span class="duration" data-testid="cast-duration">{durationLabel}</span>
								{/if}
							</p>
						</div>

						{#if snapshot.media === 'ended'}
							<p class="help" data-testid="cast-ended">{i18n.t('App.CastEnded')}</p>
						{/if}

						<div class="controls">
							<button
								type="button"
								class="control-button transport"
								data-testid={snapshot.media === 'playing' ? 'cast-pause' : 'cast-play'}
								aria-label={snapshot.media === 'playing'
									? i18n.t('App.CastPause')
									: i18n.t('App.CastPlay')}
								onclick={togglePlay}
							>
								{#if snapshot.media === 'playing'}
									<svg viewBox="0 0 24 24" aria-hidden="true"
										><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg
									>
								{:else}
									<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
								{/if}
							</button>

							<button
								type="button"
								class="control-button seek"
								data-testid="cast-rewind"
								aria-label={i18n.t('App.CastSeekBack', [seekBackSeconds])}
								onclick={() => seekBy(-seekBackSeconds)}
							>
								−{seekBackSeconds}
							</button>

							<button
								type="button"
								class="control-button seek"
								data-testid="cast-forward"
								aria-label={i18n.t('App.CastSeekForward', [seekForwardSeconds])}
								onclick={() => seekBy(seekForwardSeconds)}
							>
								+{seekForwardSeconds}
							</button>
						</div>
					{/if}

					<button
						type="button"
						class="stop-button"
						data-testid="cast-stop"
						disabled={busy}
						onclick={() => void stopCasting()}
					>
						{i18n.t('App.CastStop')}
					</button>
				</div>
			{:else if snapshot.receiverAvailable}
				<button
					type="button"
					class="device"
					data-testid="cast-device"
					disabled={busy}
					onclick={() => void connectToDevice()}
				>
					<span class="device-icon" aria-hidden="true">
						<svg viewBox="0 0 24 24">
							<path d="M2 8.5V6a2 2 0 012-2h16a2 2 0 012 2v12a2 2 0 01-2 2h-6" />
							<path d="M2 12.5a7.5 7.5 0 017.5 7.5M2 16.5a3.5 3.5 0 013.5 3.5" />
						</svg>
					</span>
					<span class="device-text">
						<span class="device-name">{i18n.t('App.CastDeviceGoogleCast')}</span>
						<span class="device-state">{i18n.t('App.CastAvailable')}</span>
					</span>
				</button>
				<p class="help">{i18n.t('App.CastChooseHelp')}</p>
			{:else}
				<div class="empty" data-testid="cast-no-devices">
					<p class="empty-title">{i18n.t('App.CastNoDevices')}</p>
					<p class="help">{i18n.t('App.CastNoDevicesHelp')}</p>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.cast-backdrop {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
		padding-bottom: calc(var(--space-16) + var(--safe-area-bottom));
		background: var(--color-scrim);
	}

	.cast-panel {
		width: min(26rem, 100%);
		max-height: min(80vh, 40rem);
		overflow-y: auto;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		color: var(--color-text);
		box-shadow: var(--shadow-card);
	}

	.panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		margin-bottom: var(--space-12);
	}

	.panel-title {
		margin: 0;
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
	}

	.close-button {
		min-height: var(--control-min);
		padding: var(--space-4) var(--space-8);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		font: inherit;
		cursor: pointer;
	}

	.close-button:hover {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.close-button:focus-visible,
	.device:focus-visible,
	.control-button:focus-visible,
	.stop-button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.error {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0 0 var(--space-12);
		padding: var(--space-8) var(--space-12);
		border-left: 3px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.fallback,
	.help {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.help {
		margin: var(--space-8) 0 0;
	}

	.searching {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin: 0;
		color: var(--color-text-muted);
	}

	.spinner {
		width: var(--space-16);
		height: var(--space-16);
		border: 2px solid var(--color-border);
		border-top-color: var(--color-accent);
		border-radius: 50%;
		animation: cast-spin 0.9s linear infinite;
	}

	@keyframes cast-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spinner {
			animation: none;
		}
	}

	.device {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		width: 100%;
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.device:hover {
		border-color: var(--color-accent);
	}

	.device:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.device-icon svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.device-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.device-name {
		font-weight: var(--font-weight-medium);
	}

	.device-state {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.session {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.status {
		margin: 0;
		font-weight: var(--font-weight-medium);
	}

	.now-playing {
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.media-title {
		margin: 0;
		font-weight: var(--font-weight-bold);
	}

	.media-state,
	.progress {
		margin: var(--space-4) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.progress {
		display: flex;
		gap: var(--space-4);
	}

	.controls {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.control-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--control-min);
		height: var(--control-min);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}

	.control-button.transport svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: currentColor;
		stroke: none;
	}

	.control-button.seek {
		font-variant-numeric: tabular-nums;
	}

	.stop-button {
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-danger);
		font: inherit;
		cursor: pointer;
	}

	.stop-button:hover {
		background: var(--color-surface);
	}

	.empty-title {
		margin: 0;
		font-weight: var(--font-weight-medium);
	}

	.empty .help {
		margin-top: var(--space-4);
	}

	@media (max-width: 639px) {
		.cast-backdrop {
			align-items: end;
			padding: 0;
		}

		.cast-panel {
			width: 100%;
			max-height: 85vh;
			border-radius: var(--radius-md) var(--radius-md) 0 0;
			border-bottom: 0;
			padding-bottom: calc(var(--space-16) + var(--safe-area-bottom));
		}
	}
</style>
