<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { createJellyfinApiClient, type BaseItemDto, type JellyfinApiClient } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { formatRuntimeTicks } from '#lib/media-list/format.js';
	import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
	import RemoteControl from '#lib/remote/RemoteControl.svelte';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import { cardImage, imageUrl } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { queueItemLines, scrollBehavior, type QueuePageEngine } from './model.js';

	/**
	 * Page file de lecture (#47), route `#/queue`.
	 *
	 * Référence : `jellyfin-web@6d967b1`, `src/apps/legacy/controllers/playback/queue`
	 * + `src/components/remotecontrol/remotecontrol.js` (section `playlist`). La
	 * route y est `isFullscreen: true` et `isNowPlayingBarEnabled: false` : la page
	 * occupe l'écran et ne laisse pas la barre now-playing par-dessus.
	 *
	 * La page ne crée aucun média : elle pilote le moteur audio unique
	 * (`getAudioEngine()`), dont la file réactive fournit l'ordre, l'index courant
	 * et le statut de lecture. Elle accepte des identifiants seuls (file restaurée
	 * du stockage) et recharge alors les métadonnées manquantes en une requête.
	 */
	let {
		engine = undefined,
		client = undefined,
		userId = undefined
	}: {
		/** Session injectable en test ; le moteur global sinon. */
		engine?: QueuePageEngine;
		/** Client injectable en test ; résolu depuis la connexion sinon. */
		client?: JellyfinApiClient | null;
		userId?: string | null;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();
	const audio = untrack(() => engine ?? getAudioEngine());

	const resolvedUserId = untrack(() => userId ?? session.currentUser?.id ?? null);
	const resolvedClient = untrack<JellyfinApiClient | null>(() => {
		if (client !== undefined) return client;

		const storage = defaultStorage();
		if (!storage) return null;

		const credentials = readCredentials(storage);
		const server =
			(session.serverId
				? credentials.Servers.find((entry) => entry.Id === session.serverId)
				: undefined) ?? getLastUsedServer(credentials);
		const baseUrl = server ? getServerAddress(server) : undefined;

		if (!server?.AccessToken || !baseUrl) return null;

		return createJellyfinApiClient({
			baseUrl,
			accessToken: server.AccessToken,
			deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
		});
	});

	interface QueueRow {
		readonly itemId: string;
		readonly index: number;
		readonly item: BaseItemDto | null;
		readonly lines: string[];
		readonly current: boolean;
	}

	let loaded = $state<Record<string, BaseItemDto>>({});
	let hydrate = $state<'idle' | 'loading' | 'error'>('idle');
	let announcement = $state('');
	let dragIndex = $state<number | null>(null);
	let overIndex = $state<number | null>(null);
	let list = $state<HTMLOListElement | null>(null);
	let backButton = $state<HTMLButtonElement | null>(null);

	const rows = $derived(
		audio.queue.items.map((entry, index): QueueRow => {
			const item = entry.item ?? loaded[entry.itemId] ?? null;
			return {
				itemId: entry.itemId,
				index,
				item,
				lines: queueItemLines(item),
				current: index === audio.queue.index
			};
		})
	);
	const missingIds = $derived([
		...new Set(rows.filter((row) => row.item === null).map((row) => row.itemId))
	]);
	const loading = $derived(
		rows.length > 0 && missingIds.length === rows.length && hydrate !== 'error'
	);
	const failed = $derived(hydrate === 'error' && rows.every((row) => row.item === null));

	// Une seule requête pour tous les identifiants sans métadonnées ; les
	// éléments déjà porteurs d'un DTO (ajout à la file) ne sont jamais refetchés.
	$effect(() => {
		const ids = missingIds;
		if (!resolvedClient || ids.length === 0) {
			if (ids.length === 0) hydrate = 'idle';
			return;
		}

		let cancelled = false;
		hydrate = 'loading';
		void resolvedClient
			.getItems({ ids, userId: resolvedUserId ?? undefined, enableImages: true })
			.then((result) => {
				if (cancelled) return;
				const next = { ...loaded };
				for (const item of result.Items ?? []) {
					if (item.Id) next[item.Id] = item;
				}
				loaded = next;
				hydrate = 'idle';
			})
			.catch(() => {
				if (!cancelled) hydrate = 'error';
			});

		return () => {
			cancelled = true;
		};
	});

	// L'élément courant reste visible : la liste défile vers lui à chaque
	// changement de piste, sans jamais bloquer l'action.
	$effect(() => {
		const index = audio.queue.index;
		const count = rows.length;
		const element = list;
		if (index < 0 || count === 0 || !element) return;

		void tick().then(() => {
			const target = element.querySelector<HTMLElement>(
				`[data-testid="queue-item"][data-index="${index}"]`
			);
			target?.scrollIntoView?.({
				block: 'nearest',
				behavior: scrollBehavior(prefersReducedMotion())
			});
		});
	});

	/** Comportement de défilement vers l'élément courant, `prefers-reduced-motion`. */
	function prefersReducedMotion(): boolean {
		return (
			typeof window !== 'undefined' &&
			window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
		);
	}

	/*
	 * La référence déclare `#/queue` en `isFullscreen` + `isNowPlayingBarEnabled: false`
	 * (`src/apps/modern/routes/legacyRoutes/user.ts:47-54`) : la barre now-playing
	 * est absente de cette route.
	 *
	 * La règle est un `<style>` créé au montage et retiré au démontage, plutôt
	 * qu'un `<style>` de `<svelte:head>` : Svelte compile ce dernier en CSS de
	 * composant, injecté une fois dans `<head>` et jamais retiré — la barre
	 * resterait masquée après avoir quitté la file.
	 */
	onMount(() => {
		const style = document.createElement('style');
		style.dataset.queueFullscreen = 'true';
		style.textContent = '[data-testid="now-playing-bar"]{display:none !important;}';
		document.head.append(style);

		return () => style.remove();
	});

	function rowTitle(row: QueueRow): string {
		return row.lines[0] ?? row.item?.Name ?? row.itemId;
	}

	function rowImage(row: QueueRow): string | null {
		if (!row.item || !resolvedClient) return null;

		const image = cardImage(row.item, 'square');
		if (!image) return null;

		return imageUrl(resolvedClient.baseUrl, resolvedClient.accessToken, image, 'square');
	}

	function goBack(): void {
		if (typeof history !== 'undefined' && history.length > 1) history.back();
		else window.location.hash = '#/home';
	}

	function retryLoad(): void {
		// Une nouvelle référence vide relance l'effet de chargement.
		loaded = {};
		hydrate = 'idle';
	}

	function jump(index: number): void {
		if (index === audio.queue.index) {
			if (audio.status === 'playing') audio.pause();
			else audio.play();
			return;
		}

		if (!audio.queue.setIndex(index)) return;
		audio.play();
	}

	async function reorder(from: number, to: number, focus: 'up' | 'down' | null): Promise<void> {
		const source = rows[from];
		if (!source || to < 0 || to >= rows.length || from === to) return;

		const title = rowTitle(source);
		if (!audio.queue.move(from, to)) return;

		announcement = i18n.t('App.QueueMoved', [title, String(to + 1)]);
		await tick();

		if (!focus) return;
		// Le bouton utilisé devient inactif en bout de file (monter depuis la
		// première ligne, descendre depuis la dernière) : on garde alors le focus
		// dans la ligne déplacée, sur l'autre bouton ou sur l'action principale.
		const rowSelector = `[data-testid="queue-item"][data-index="${to}"]`;
		const target = list?.querySelector<HTMLButtonElement>(
			`${rowSelector} [data-testid="queue-move-${focus}"]`
		);
		const fallback = list?.querySelector<HTMLButtonElement>(
			`${rowSelector} [data-testid="queue-move-${focus === 'up' ? 'down' : 'up'}"]`
		);
		const main = list?.querySelector<HTMLButtonElement>(
			`${rowSelector} [data-testid="queue-item-main"]`
		);

		if (target && !target.disabled) target.focus();
		else if (fallback && !fallback.disabled) fallback.focus();
		else main?.focus();
	}

	async function remove(index: number): Promise<void> {
		const target = rows[index];
		if (!target) return;

		const title = rowTitle(target);
		const wasCurrent = index === audio.queue.index;
		const wasPlaying = audio.status === 'playing';
		if (!audio.queue.remove(index)) return;

		if (wasCurrent) {
			if (audio.queue.length === 0) audio.stop();
			else if (wasPlaying) audio.play();
		}

		announcement = i18n.t('App.QueueRemoved', [title]);
		await tick();

		const nextIndex = Math.min(index, audio.queue.length - 1);
		const button =
			nextIndex >= 0
				? list?.querySelector<HTMLButtonElement>(
						`[data-testid="queue-item"][data-index="${nextIndex}"] [data-testid="queue-remove"]`
					)
				: null;
		(button ?? backButton)?.focus();
	}

	function startDrag(event: DragEvent, index: number): void {
		dragIndex = index;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', String(index));
		}
	}

	function dragOver(event: DragEvent, index: number): void {
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		overIndex = index;
	}

	function drop(event: DragEvent, index: number): void {
		event.preventDefault();
		const from = dragIndex ?? Number(event.dataTransfer?.getData('text/plain'));
		dragIndex = null;
		overIndex = null;
		if (Number.isInteger(from)) void reorder(from, index, null);
	}

	function endDrag(): void {
		dragIndex = null;
		overIndex = null;
	}
</script>

<section class="queue-page" data-testid="queue-page" data-fullscreen="true">
	<div class="queue-inner">
		<header class="queue-header">
			<button
				bind:this={backButton}
				type="button"
				class="icon-button"
				data-testid="queue-back"
				aria-label={i18n.t('ButtonBack')}
				title={i18n.t('ButtonBack')}
				onclick={goBack}
			>
				<span aria-hidden="true">←</span>
			</button>
			<div class="queue-heading">
				<h1>{i18n.t('App.QueueTitle')}</h1>
				{#if rows.length > 0}
					<p class="queue-count" data-testid="queue-count">
						{i18n.plural('App.QueueCount', rows.length)}
					</p>
				{/if}
			</div>
		</header>

		<!--
			Télécommande de session distante (issue 216) : panneau secondaire replié par
			défaut. La page garde sa fonction première (la file) et n'émet aucune
			requête `/Sessions` tant que l'utilisateur ne l'ouvre pas. Décision
			d'emplacement : ADR-0015.
		-->
		<RemoteControl client={resolvedClient} ownDeviceId={session.deviceId} />

		<p class="visually-hidden" role="status" aria-live="polite" data-testid="queue-announcer">
			{announcement}
		</p>

		{#if loading && rows.length > 0}
			<div class="state-block">
				<Loading rows={4} />
			</div>
		{:else if failed}
			<div class="state-block">
				<ErrorState
					message={i18n.t('App.QueueLoadError')}
					retryLabel={i18n.t('Retry')}
					onRetry={retryLoad}
				/>
			</div>
		{:else if rows.length === 0}
			<div class="state-block" data-testid="queue-empty">
				<Empty
					title={i18n.t('App.QueueEmptyTitle')}
					description={i18n.t('App.QueueEmptyHelp')}
				/>
			</div>
		{:else}
			{#if rows.length > 1}
				<p id="queue-reorder-hint" class="queue-hint">{i18n.t('App.PlaylistReorderHint')}</p>
			{/if}

			<ol
				bind:this={list}
				class="queue-list"
				data-testid="queue-list"
				aria-describedby={rows.length > 1 ? 'queue-reorder-hint' : undefined}
			>
				{#each rows as row (row.itemId + ':' + row.index)}
					{@const image = rowImage(row)}
					{@const title = rowTitle(row)}
					<li
						class="queue-row"
						class:current={row.current}
						class:dragging={dragIndex === row.index}
						class:drop-target={overIndex === row.index && dragIndex !== row.index}
						data-testid="queue-item"
						data-index={row.index}
						data-current={row.current ? 'true' : 'false'}
						aria-current={row.current ? 'true' : undefined}
						draggable={rows.length > 1 ? 'true' : 'false'}
						ondragstart={(event) => startDrag(event, row.index)}
						ondragover={(event) => dragOver(event, row.index)}
						ondrop={(event) => drop(event, row.index)}
						ondragend={endDrag}
					>
						<span class="queue-drag" aria-hidden="true">⠿</span>
						<span class="queue-thumb" aria-hidden="true">
							{#if image}
								<img src={image} alt="" width="56" height="56" loading="lazy" />
							{:else}
								<span class="queue-thumb-fallback">
									{row.item?.MediaType === 'Audio' ? '♪' : '▶'}
								</span>
							{/if}
						</span>
						<span class="queue-body">
							<button
								type="button"
								class="queue-main"
								data-testid="queue-item-main"
								onclick={() => jump(row.index)}
							>
								<!-- Action annoncée sans masquer le contenu visible : le nom
								     accessible doit contenir le texte affiché (#74). -->
								<span class="visually-hidden">
									{row.current && audio.status === 'playing'
										? i18n.t('ButtonPause')
										: `${i18n.t('Play')} :`}
								</span>
								<span class="queue-title">{title}</span>
								{#if row.lines[1] || row.item?.RunTimeTicks}
									<span class="queue-meta-line">
										{#if row.lines[1]}
											<span class="queue-meta">{row.lines[1]}</span>
										{/if}
										{#if row.item?.RunTimeTicks}
											<span class="queue-duration">
												{formatRuntimeTicks(row.item.RunTimeTicks)}
											</span>
										{/if}
									</span>
								{/if}
								{#if row.current}
									<span class="queue-current" data-testid="queue-current">
										{i18n.t('App.QueueCurrent')}
									</span>
								{/if}
							</button>
						</span>
						<span class="queue-controls">
							<button
								type="button"
								class="row-control"
								data-testid="queue-move-up"
								aria-label={`${i18n.t('App.PlaylistMoveUp')} : ${title}`}
								title={i18n.t('App.PlaylistMoveUp')}
								disabled={row.index === 0}
								onclick={() => void reorder(row.index, row.index - 1, 'up')}
							>
								<span aria-hidden="true">↑</span>
							</button>
							<button
								type="button"
								class="row-control"
								data-testid="queue-move-down"
								aria-label={`${i18n.t('App.PlaylistMoveDown')} : ${title}`}
								title={i18n.t('App.PlaylistMoveDown')}
								disabled={row.index === rows.length - 1}
								onclick={() => void reorder(row.index, row.index + 1, 'down')}
							>
								<span aria-hidden="true">↓</span>
							</button>
							<button
								type="button"
								class="row-control remove"
								data-testid="queue-remove"
								aria-label={`${i18n.t('App.QueueRemove')} : ${title}`}
								title={i18n.t('App.QueueRemove')}
								onclick={() => void remove(row.index)}
							>
								<span aria-hidden="true">✕</span>
							</button>
						</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</section>

<style>
	.queue-page {
		display: flex;
		flex-direction: column;
		width: 100%;
		min-height: calc(100dvh - var(--app-header-offset, var(--header-height)));
		padding: var(--space-16);
		box-sizing: border-box;
	}

	@media (min-width: 768px) {
		.queue-page {
			padding: var(--space-24);
		}
	}

	@media (min-width: 1440px) {
		.queue-page {
			padding: var(--space-32);
		}
	}

	.queue-inner {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
	}

	.queue-header {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
	}

	.queue-heading {
		min-width: 0;
	}

	.queue-heading h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.queue-count {
		margin: var(--space-4) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.queue-hint {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.icon-button,
	.row-control {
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
		cursor: pointer;
	}

	.icon-button:hover,
	.row-control:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	.icon-button:focus-visible,
	.row-control:focus-visible,
	.queue-main:focus-visible {
		outline: 3px solid var(--color-focus);
		outline-offset: 2px;
	}

	.row-control:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.queue-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.queue-row {
		display: grid;
		grid-template-columns: 56px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-12);
		padding: var(--space-8);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.queue-row[draggable='true'] {
		cursor: grab;
	}

	.queue-row.current {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		box-shadow: inset 3px 0 0 var(--color-accent);
	}

	.queue-row.dragging {
		opacity: 0.5;
	}

	.queue-row.drop-target {
		outline: 2px dashed var(--color-accent);
		outline-offset: -2px;
	}

	.queue-drag {
		display: none;
		color: var(--color-text-muted);
	}

	@media (min-width: 768px) {
		.queue-row {
			grid-template-columns: 16px 56px minmax(0, 1fr) auto;
		}

		.queue-drag {
			display: inline;
		}
	}

	.queue-thumb {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 56px;
		height: 56px;
		overflow: hidden;
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-text-muted);
	}

	.queue-thumb img {
		display: block;
		width: 56px;
		height: 56px;
		object-fit: cover;
	}

	.queue-thumb-fallback {
		font-size: var(--font-size-20);
		line-height: 1;
	}

	.queue-body {
		min-width: 0;
	}

	.queue-main {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-4);
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.queue-title {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.queue-meta-line {
		display: flex;
		align-items: baseline;
		gap: var(--space-8);
		max-width: 100%;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.queue-meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.queue-duration {
		flex: 0 0 auto;
		font-variant-numeric: tabular-nums;
	}

	.queue-current {
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.queue-controls {
		display: flex;
		gap: var(--space-4);
	}

	.row-control.remove:hover:not(:disabled) {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.state-block {
		padding: var(--space-32) 0;
	}
</style>
