<script lang="ts">
	import { untrack } from 'svelte';

	import type { BaseItemDto } from '#lib/api/index.js';
	import { createJellyfinApiClient, type JellyfinApiClient } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { imageUrl } from '#lib/ui/media-card/image.js';
	import { getAudioEngine } from './audio-engine.svelte.js';
	import { formatPlaybackTime } from './osd.js';
	import {
		nowPlayingCover,
		nowPlayingTextLines,
		percentFromTicks,
		shouldRestartTrack
	} from './now-playing.js';

	/**
	 * Barre now-playing globale (#49), montée par `AppShell` hors écrans
	 * autonomes (lecteur vidéo). Elle ne crée aucun média : tous les contrôles
	 * passent par le moteur audio unique, dont les runes alimentent l'affichage.
	 *
	 * Référence : `jellyfin-web@6d967b1`, `src/components/nowPlayingBar/` —
	 * mêmes lignes de texte (`getItemTextLines`), même règle de « précédent »
	 * (retour au début au-delà de 5 s), même progression seekable.
	 */
	let { mode = 'desktop' }: { mode?: 'mobile' | 'desktop' | 'tv' } = $props();

	const engine = getAudioEngine();
	const i18n = getI18nStore();
	const session = getSessionStore();

	const client: JellyfinApiClient | null = untrack(() => {
		const storage = defaultStorage();
		const credentials = storage ? readCredentials(storage) : null;
		const server =
			(credentials && session.serverId
				? credentials.Servers.find((entry) => entry.Id === session.serverId)
				: undefined) ?? (credentials ? getLastUsedServer(credentials) : undefined);
		const baseUrl = server ? getServerAddress(server) : undefined;

		if (!server?.AccessToken || !baseUrl) return null;
		return createJellyfinApiClient({
			baseUrl,
			accessToken: server.AccessToken,
			deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
		});
	});
	const userId = session.currentUser?.id ?? null;

	/** Métadonnées absentes de la file (déclencheur ID seul) : une requête. */
	let fetched = $state<BaseItemDto | null>(null);
	let lastFetchId: string | null = null;

	const currentItemId = $derived(engine.queue.currentItemId);
	const inlineItem = $derived(engine.queue.current?.item ?? null);
	const item = $derived(
		fetched && fetched.Id === currentItemId ? fetched : inlineItem
	);

	$effect(() => {
		const id = currentItemId;
		if (!id || id === lastFetchId || !client) return;

		// Même relecture que la référence (`getItem` à chaque piste) : les DTO de
		// la file peuvent être partiels (pas de `AlbumPrimaryImageTag`, par ex.).
		lastFetchId = id;
		let cancelled = false;
		void client
			.getItem(id, { userId: userId ?? undefined })
			.then((loaded) => {
				if (!cancelled) fetched = loaded;
			})
			.catch(() => {
				// Sans métadonnées la barre garde l'identifiant comme titre.
			});

		return () => {
			cancelled = true;
		};
	});

	let expanded = $state(false);
	const compact = $derived(mode === 'mobile');

	const textLines = $derived(nowPlayingTextLines(item));
	const title = $derived(textLines?.[0] ?? item?.Name ?? currentItemId ?? '');
	const secondary = $derived(textLines?.[1] ?? null);

	const durationTicks = $derived(engine.durationTicks || item?.RunTimeTicks || 0);
	const percent = $derived(percentFromTicks(engine.positionTicks, durationTicks));
	const positionLabel = $derived(formatPlaybackTime(engine.positionTicks / 10_000_000));
	const durationLabel = $derived(
		durationTicks > 0 ? formatPlaybackTime(durationTicks / 10_000_000) : '--:--'
	);
	const canSeek = $derived(durationTicks > 0);
	const paused = $derived(engine.status !== 'playing');
	const playLabel = $derived(paused ? i18n.t('Play') : i18n.t('App.Pause'));
	const muteLabel = $derived(engine.muted ? i18n.t('Unmute') : i18n.t('Mute'));
	const cover = $derived(item ? nowPlayingCover(item) : null);
	const coverUrl = $derived(
		cover && client?.baseUrl ? imageUrl(client.baseUrl, client.accessToken, cover, 'square') : null
	);

	function togglePlay(): void {
		if (engine.status === 'playing') engine.pause();
		else engine.play();
	}

	function playPrevious(): void {
		if (shouldRestartTrack(engine.positionTicks, engine.queue.index)) engine.seek(0);
		else engine.previous();
	}

	function onSeekInput(event: Event): void {
		engine.seekPercent(Number((event.currentTarget as HTMLInputElement).value));
	}

	/** Hauteur réelle publiée au shell : le padding vaut la barre, pas une constante. */
	let root = $state<HTMLElement | null>(null);

	$effect(() => {
		const element = root;
		if (!element || typeof ResizeObserver === 'undefined') return;

		const publish = (): void => {
			const height = Math.ceil(element.getBoundingClientRect().height);
			document.documentElement.style.setProperty('--now-playing-bar-height', `${height}px`);
		};

		publish();
		const observer = new ResizeObserver(publish);
		observer.observe(element);

		return () => {
			observer.disconnect();
			document.documentElement.style.removeProperty('--now-playing-bar-height');
		};
	});
</script>

<section
	bind:this={root}
	class="now-playing"
	class:compact
	class:expanded
	data-overlay="true"
	data-testid="now-playing-bar"
	data-mode={mode}
	aria-label={i18n.t('App.NowPlayingBar')}
>
	<div class="progress" dir="ltr">
		<div class="track" aria-hidden="true">
			<div class="played" style={`width:${percent}%`}></div>
		</div>
		<input
			class="progress-slider"
			type="range"
			min="0"
			max="100"
			step="0.1"
			value={percent}
			disabled={!canSeek}
			data-testid="now-playing-progress"
			aria-label={i18n.t('App.PlaybackPosition')}
			aria-valuetext={`${positionLabel} / ${durationLabel}`}
			onchange={onSeekInput}
		/>
	</div>

	<div class="bar">
		<div class="info" data-testid="now-playing-info">
			{#if coverUrl}
				<img
					class="cover"
					src={coverUrl}
					alt=""
					width="48"
					height="48"
					data-testid="now-playing-cover"
				/>
			{:else}
				<span class="cover placeholder" aria-hidden="true" data-testid="now-playing-cover"></span>
			{/if}
			<span class="texts">
				<span class="title" data-testid="now-playing-title" title={title}>{title}</span>
				{#if secondary}
					<span class="secondary" data-testid="now-playing-secondary" title={secondary}>
						{secondary}
					</span>
				{/if}
			</span>
		</div>

		<div class="times" aria-hidden="true">
			<span class="time" data-testid="now-playing-position">{positionLabel}</span>
			<span class="time">/</span>
			<span class="time" data-testid="now-playing-duration">{durationLabel}</span>
		</div>

		<div class="transport">
			<button
				type="button"
				class="icon-button secondary-control"
				data-testid="now-playing-previous"
				aria-label={i18n.t('ButtonPreviousTrack')}
				title={i18n.t('ButtonPreviousTrack')}
				onclick={playPrevious}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"
					><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg
				>
			</button>

			<button
				type="button"
				class="icon-button"
				data-testid="now-playing-playpause"
				aria-label={playLabel}
				title={playLabel}
				onclick={togglePlay}
			>
				{#if paused}
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
				{:else}
					<svg viewBox="0 0 24 24" aria-hidden="true"
						><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg
					>
				{/if}
			</button>

			<button
				type="button"
				class="icon-button secondary-control"
				data-testid="now-playing-next"
				aria-label={i18n.t('ButtonNextTrack')}
				title={i18n.t('ButtonNextTrack')}
				onclick={() => engine.next()}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"
					><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg
				>
			</button>
		</div>

		<div class="volume-controls">
			<button
				type="button"
				class="icon-button"
				data-testid="now-playing-mute"
				aria-label={muteLabel}
				title={muteLabel}
				aria-pressed={engine.muted}
				onclick={() => engine.toggleMute()}
			>
				{#if engine.muted || engine.volume === 0}
					<svg viewBox="0 0 24 24" aria-hidden="true"
						><path d="M4 9v6h4l5 4V5L8 9zM16 9l5 6M21 9l-5 6" /></svg
					>
				{:else}
					<svg viewBox="0 0 24 24" aria-hidden="true"
						><path d="M4 9v6h4l5 4V5L8 9zM16 8a5 5 0 010 8" /></svg
					>
				{/if}
			</button>
			<input
				class="volume-slider"
				type="range"
				min="0"
				max="100"
				step="1"
				value={Math.round(engine.volume * 100)}
				data-testid="now-playing-volume"
				aria-label={i18n.t('App.Volume')}
				oninput={(event) =>
					engine.setVolume(Number((event.currentTarget as HTMLInputElement).value) / 100)}
			/>
		</div>

		{#if compact}
			<button
				type="button"
				class="icon-button expand"
				data-testid="now-playing-expand"
				aria-label={expanded ? i18n.t('App.NowPlayingCollapse') : i18n.t('App.NowPlayingExpand')}
				title={expanded ? i18n.t('App.NowPlayingCollapse') : i18n.t('App.NowPlayingExpand')}
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					{#if expanded}
						<path d="M6 15l6-6 6 6" />
					{:else}
						<path d="M6 9l6 6 6-6" />
					{/if}
				</svg>
			</button>
		{/if}
	</div>
</section>

<style>
	.now-playing {
		position: fixed;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 40;
		display: flex;
		flex-direction: column;
		/* Surface unie du thème, comme la barre de la référence : aucune image
		   de fond, aucun flou, donc un rendu identique en thème clair. */
		background-color: var(--color-surface-raised);
		background-image: none;
		backdrop-filter: none;
		border-top: 1px solid var(--color-border);
		color: var(--color-text);
		padding-bottom: var(--safe-area-bottom);
	}

	.progress {
		position: relative;
		height: var(--space-12);
		margin: 0 var(--space-16);
		display: flex;
		align-items: center;
	}

	.track {
		position: absolute;
		right: 0;
		left: 0;
		height: var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		overflow: hidden;
	}

	.played {
		height: 100%;
		background: var(--color-accent);
	}

	.progress-slider {
		position: relative;
		width: 100%;
		height: var(--control-min);
		margin: 0;
		padding: 0;
		appearance: none;
		-webkit-appearance: none;
		background: transparent;
		cursor: pointer;
	}

	.progress-slider:disabled {
		cursor: default;
	}

	/* Piste et curseur invisibles : le rendu vient de `.track` et `.played`.
	   Au clavier, le curseur réapparaît pour rendre le focus perceptible. */
	.progress-slider::-webkit-slider-runnable-track {
		height: 100%;
		background: transparent;
	}

	.progress-slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: var(--space-12);
		height: var(--space-12);
		border: 0;
		border-radius: 50%;
		background: transparent;
	}

	.progress-slider::-moz-range-track {
		height: 100%;
		background: transparent;
	}

	.progress-slider::-moz-range-thumb {
		width: var(--space-12);
		height: var(--space-12);
		border: 0;
		background: transparent;
	}

	.progress-slider:focus-visible::-webkit-slider-thumb,
	.progress-slider:focus-visible::-moz-range-thumb {
		background: var(--color-accent);
	}

	.progress-slider:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: -2px;
	}

	.bar {
		display: flex;
		align-items: center;
		gap: var(--space-16);
		min-height: var(--space-64);
		padding: 0 var(--space-16);
		padding-bottom: var(--space-8);
	}

	.info {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-width: 0;
		flex: 1 1 40%;
	}

	.cover {
		flex: none;
		/* 48 px en desktop (~4,2 em de la barre de référence), 40 en mobile
		   compact, 64 en TV. */
		width: 48px;
		height: 48px;
		border-radius: var(--radius-sm);
		object-fit: cover;
		background: var(--color-surface);
	}

	.cover.placeholder {
		display: block;
	}

	.texts {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.title,
	.secondary {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.secondary {
		font-size: var(--font-size-12);
		color: var(--color-text-muted);
	}

	.times {
		display: flex;
		gap: var(--space-4);
		flex: none;
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		color: var(--color-text-muted);
	}

	.transport,
	.volume-controls {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		flex: none;
	}

	.volume-controls {
		flex: 1 1 auto;
		justify-content: flex-end;
	}

	.volume-slider {
		width: 96px;
		min-height: var(--control-min);
		accent-color: var(--color-accent);
	}

	.icon-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--color-text);
		cursor: pointer;
	}

	.icon-button svg {
		width: var(--space-24);
		height: var(--space-24);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.icon-button[data-testid='now-playing-playpause'] svg,
	.icon-button[data-testid='now-playing-previous'] svg,
	.icon-button[data-testid='now-playing-next'] svg {
		fill: currentColor;
		stroke: none;
	}

	.icon-button:hover {
		background: var(--color-accent-soft);
	}

	.icon-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	/* ---- Mobile : compacte (pochette + titre + play), expandable ---- */
	@media (max-width: 767px) {
		.progress {
			margin-inline: var(--space-8);
		}

		.cover {
			width: 40px;
			height: 40px;
		}

		.now-playing.compact .bar {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
			grid-template-areas: 'info transport expand';
			align-items: center;
			gap: var(--space-4) var(--space-8);
			padding: 0 var(--space-8) var(--space-8);
		}

		.now-playing.compact .times,
		.now-playing.compact .volume-controls,
		.now-playing.compact .secondary-control {
			display: none;
		}

		.now-playing.compact .info {
			grid-area: info;
		}

		.now-playing.compact .transport {
			grid-area: transport;
		}

		.now-playing.compact .expand {
			grid-area: expand;
		}

		.now-playing.compact.expanded .bar {
			grid-template-columns: auto minmax(0, 1fr) auto;
			grid-template-areas:
				'info info expand'
				'transport volume volume';
		}

		.now-playing.compact.expanded .secondary-control {
			display: inline-flex;
		}

		.now-playing.compact.expanded .volume-controls {
			display: flex;
			grid-area: volume;
			justify-content: flex-start;
		}

		.now-playing.compact.expanded .volume-slider {
			flex: 1;
			width: auto;
		}
	}

	/* ---- Grand écran / TV : cibles et typographie agrandies ---- */
	@media (min-width: 1920px) {
		.bar {
			min-height: var(--space-64);
			gap: var(--space-24);
			padding-inline: var(--space-32);
		}

		.title {
			font-size: var(--font-size-16);
		}

		.secondary,
		.times {
			font-size: var(--font-size-14);
		}

		.icon-button {
			width: var(--control-tv);
			height: var(--control-tv);
		}

		.icon-button svg {
			width: var(--space-32);
			height: var(--space-32);
		}

		.cover {
			width: 64px;
			height: 64px;
		}

		.volume-slider {
			width: 160px;
		}
	}
</style>
