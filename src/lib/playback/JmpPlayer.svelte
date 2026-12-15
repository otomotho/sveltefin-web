<script lang="ts">
	import { onMount } from 'svelte';

	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import type { PlaybackDecision } from './decision.js';
	import { JmpMediaElement, type JmpBridge } from './jmp.js';
	import {
		attachPlaybackReporting,
		PlaybackReporter,
		type PlaybackReportingConfig
	} from './reporting.js';

	/**
	 * Lecteur Jellyfin Media Player : mpv dessine la vidéo derrière le webview,
	 * ce composant ne monte donc aucun `<video>`. Il charge le flux négocié dans
	 * mpv et expose la façade média à l'OSD et au reporting.
	 */
	let {
		decision,
		item,
		startPositionTicks = undefined,
		subtitleOffset = 0,
		autoplay = true,
		reporting = null,
		bridge,
		onPlaybackStart = undefined,
		onMediaElement = undefined
	}: {
		decision: PlaybackDecision;
		item: BaseItemDto;
		startPositionTicks?: number | null;
		/** Décalage des sous-titres (secondes), appliqué à mpv. */
		subtitleOffset?: number;
		autoplay?: boolean;
		reporting?: PlaybackReportingConfig | null;
		bridge: JmpBridge;
		onPlaybackStart?: () => void;
		onMediaElement?: (element: JmpMediaElement | null) => void;
	} = $props();

	const i18n = getI18nStore();

	type Status = 'loading' | 'ready' | 'error';
	let status = $state<Status>('loading');
	let media = $state<JmpMediaElement | null>(null);

	onMount(() => {
		let disposed = false;
		document.documentElement.classList.add('jmp-video');

		void bridge.player
			.then((player) => {
				if (disposed) return;
				if (!player) {
					status = 'error';
					return;
				}

				const element = new JmpMediaElement(player);
				element.addEventListener('loadedmetadata', () => {
					status = 'ready';
				});
				element.addEventListener('playing', () => {
					status = 'ready';
					onPlaybackStart?.();
				});
				element.addEventListener('ended', () => {
					status = 'ready';
				});
				element.addEventListener('error', () => {
					status = 'error';
				});

				media = element;
				onMediaElement?.(element);
				element.load({ decision, item, startPositionTicks, autoplay });
			})
			// Un pont incomplet ne doit pas laisser un écran noir muet : on affiche
			// l'état d'erreur de lecture.
			.catch(() => {
				if (!disposed) status = 'error';
			});

		return () => {
			disposed = true;
			onMediaElement?.(null);
			media?.stop();
			media = null;
			document.documentElement.classList.remove('jmp-video');
		};
	});

	// Changement de piste sans rechargement (même URL) : mpv bascule via ses
	// commandes, la décision de la page fait foi.
	$effect(() => {
		media?.updateTracks(decision);
	});

	$effect(() => {
		media?.setSubtitleDelay(subtitleOffset);
	});

	// Le reporting natif est branché sur la façade, comme sur un `<video>`.
	$effect(() => {
		const element = media;
		const config = reporting;
		if (!element || !config) return;

		const shared = config.reporter;
		const reporter = shared ?? new PlaybackReporter(config);

		return attachPlaybackReporting(element as unknown as HTMLMediaElement, reporter, {
			onEnded: config.onEnded,
			stopOnDetach: shared ? false : true
		});
	});
</script>

{#if status === 'error'}
	<ErrorState
		title={i18n.t('App.PlaybackErrorTitle')}
		message={i18n.t('App.PlaybackLoadError')}
	/>
{:else}
	<div class="jmp-player" data-testid="jmp-player" data-status={status}></div>
{/if}

<style>
	/* mpv est composé derrière le webview : la zone de la page doit être
	   transparente pour le laisser passer. Aucun fond ici, jamais. */
	.jmp-player {
		position: absolute;
		inset: 0;
	}
</style>
