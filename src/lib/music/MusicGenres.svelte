<script lang="ts">
	import { onMount } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import MediaCard from '#lib/ui/media-card/MediaCard.svelte';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';

	import { GENRES_PAGE_SIZE, buildGenreAlbumsRequest, buildGenresRequest } from './model.js';

	let {
		client,
		userId,
		parentId = undefined,
		baseUrl = '',
		accessToken = undefined
	}: {
		client: JellyfinApiClient | null;
		userId: string | null;
		parentId?: string | null;
		baseUrl?: string;
		accessToken?: string;
	} = $props();

	const i18n = getI18nStore();
	const genreSkeletons = [0, 1, 2, 3];
	type GenresStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

	interface GenreSection {
		readonly genre: BaseItemDto;
		readonly status: 'loading' | 'ready' | 'error';
		readonly items: readonly BaseItemDto[];
		readonly error: unknown;
	}

	let status = $state.raw<GenresStatus>('idle');
	let error = $state.raw<unknown>(null);
	let genres = $state.raw<BaseItemDto[]>([]);
	let sections = $state.raw<GenreSection[]>([]);
	let loadingMore = $state(false);
	let pageError = $state.raw<unknown>(null);
	let hasMore = $state(false);
	let generation = 0;

	function patchSection(id: string | undefined, patch: Partial<GenreSection>): void {
		sections = sections.map((section) =>
			section.genre.Id === id ? { ...section, ...patch } : section
		);
	}

	async function loadAlbums(section: GenreSection): Promise<void> {
		const api = client;
		const id = userId;
		const genreId = section.genre.Id;
		if (!api || !id || !genreId) return;

		try {
			const result = await api.getItems(buildGenreAlbumsRequest(id, genreId, parentId));
			patchSection(genreId, { status: 'ready', items: result.Items ?? [], error: null });
		} catch (caught) {
			patchSection(genreId, { status: 'error', items: [], error: caught });
		}
	}

	async function load(first: boolean): Promise<void> {
		const api = client;
		const id = userId;
		if (!api || !id) {
			status = 'error';
			error = null;
			return;
		}

		const current = ++generation;
		const startIndex = first ? 0 : genres.length;
		if (first) {
			status = 'loading';
			error = null;
			pageError = null;
			genres = [];
			sections = [];
		} else {
			loadingMore = true;
		}

		try {
			const result = await api.getGenres(buildGenresRequest(id, startIndex, parentId));
			if (current !== generation) return;

			const items = result.Items ?? [];
			const nextGenres = first ? items : [...genres, ...items];
			const existing = new Set(sections.map((section) => section.genre.Id));

			genres = nextGenres;
			sections = [
				...sections,
				...items
					.filter((genre) => !existing.has(genre.Id))
					.map((genre) => ({
						genre,
						status: 'loading' as const,
						items: [] as BaseItemDto[],
						error: null
					}))
			];
			hasMore = items.length === GENRES_PAGE_SIZE;
			status = nextGenres.length === 0 ? 'empty' : 'ready';
			pageError = null;

			for (const section of sections) {
				if (section.status === 'loading') void loadAlbums(section);
			}
		} catch (caught) {
			if (current !== generation) return;
			if (first) {
				status = 'error';
				error = caught;
			} else {
				pageError = caught;
			}
		} finally {
			if (current === generation) loadingMore = false;
		}
	}

	onMount(() => {
		void load(true);
	});
</script>

<div class="genres" data-testid="music-genres">
	{#if status === 'idle' || status === 'loading'}
		<div class="visually-hidden"><span>{i18n.t('App.Loading')}</span></div>
		{#each genreSkeletons as index (index)}
			<section class="genre skeleton-genre" aria-hidden="true">
				<span class="skeleton-title"></span>
				<ul class="row">
					{#each genreSkeletons as card (card)}
						<li><MediaCard skeleton shape="square" /></li>
					{/each}
				</ul>
			</section>
		{/each}
	{:else if status === 'error'}
		<ErrorState error={error} headingLevel={2} onRetry={() => load(true)} />
	{:else if status === 'empty'}
		<Empty title={i18n.t('MessageNoGenresAvailable')} headingLevel={2} />
	{:else}
		{#each sections as section (section.genre.Id)}
			{#if section.status !== 'ready' || section.items.length > 0}
				<section class="genre" data-testid="music-genre">
					<h2 class="genre-title">{section.genre.Name}</h2>

					{#if section.status === 'error'}
						<ErrorState
							error={section.error}
							headingLevel={3}
							onRetry={() => loadAlbums(section)}
						/>
					{:else if section.status === 'loading'}
						<ul class="row" aria-hidden="true">
							{#each genreSkeletons as card (card)}
								<li><MediaCard skeleton shape="square" /></li>
							{/each}
						</ul>
					{:else}
						<ul class="row">
							{#each section.items as item, index (item.Id ?? index)}
								<li class="row-item">
									<MediaCard {item} {baseUrl} {accessToken} shape="square" />
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/if}
		{/each}

		{#if pageError}
			<div class="page-error" data-testid="music-genres-page-error">
				<ErrorState error={pageError} headingLevel={3} onRetry={() => load(false)} />
			</div>
		{:else if hasMore}
			<div class="more">
				<button
					class="more-button"
					type="button"
					disabled={loadingMore}
					onclick={() => void load(false)}
				>
					{i18n.t('ButtonMore')}
				</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.genres {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
	}

	.genre {
		min-width: 0;
	}

	.genre-title {
		margin: 0 0 var(--space-12);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 140px;
		gap: var(--space-16);
		overflow-x: auto;
		margin: 0;
		padding: 0 0 var(--space-8);
		list-style: none;
		scrollbar-width: thin;
	}

	.row-item {
		min-width: 0;
	}

	.skeleton-title {
		display: block;
		width: calc(var(--space-64) * 2);
		height: calc(var(--font-size-20) * 1.2);
		margin-bottom: var(--space-12);
		border-radius: var(--radius-sm);
		background: var(--color-border);
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.more {
		display: flex;
		justify-content: center;
		margin-top: var(--space-24);
	}

	.more-button {
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.more-button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.more-button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.page-error {
		margin-top: var(--space-16);
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 640px) {
		.row {
			grid-auto-columns: 160px;
		}
	}

	@media (min-width: 1920px) {
		.row {
			grid-auto-columns: 200px;
		}

		.genre-title {
			font-size: var(--font-size-24);
		}
	}
</style>
