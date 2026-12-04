<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		BaseItemDto,
		DisplayPreferencesDto,
		JellyfinApiClient,
		SpecialViewOptionDto,
		UserConfiguration,
		UserDto
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { detectLayoutMode } from '#lib/layout/detect.js';
	import {
		createPrefsStore,
		homeSectionPref,
		landingPref,
		prefs,
		type HomeSectionType
	} from '#lib/prefs/index.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import CheckboxField from './CheckboxField.svelte';
	import { resolvePreferencesClient } from './client.js';
	import SelectField from './SelectField.svelte';
	import {
		HOME_SECTION_COUNT,
		HOME_SECTION_OPTIONS,
		LANDING_OPTIONS,
		LANDING_TYPES,
		defaultHomeSection,
		landingIdForView,
		mergeCustomPrefs,
		mergeUserConfiguration
	} from './model.js';
	import './preferences.css';

	interface LibraryView {
		readonly id: string;
		readonly name: string;
		readonly collectionType: string;
		readonly type: string;
		readonly includeMyMedia: boolean;
		readonly includeLatest: boolean;
	}

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolvePreferencesClient(clientProp));
	let userId = untrack(() => {
		const query = resolution.query.userId;
		return typeof query === 'string' && query.length > 0
			? query
			: (getSessionStore().currentUser?.id ?? '');
	});
	const store = untrack(() =>
		createPrefsStore({ storage: defaultStorage(), userId: userId || null })
	);

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);
	let user = $state.raw<UserDto | null>(null);
	let displayPrefs = $state.raw<DisplayPreferencesDto | null>(null);
	let views = $state.raw<readonly LibraryView[]>([]);
	let groups = $state.raw<readonly SpecialViewOptionDto[]>([]);
	let isTv = $state(false);

	let draft = $state({
		sections: Array.from({ length: HOME_SECTION_COUNT }, () => '') as string[],
		tvhome: 'horizontal',
		hidePlayed: false,
		order: [] as string[],
		myMedia: {} as Record<string, boolean>,
		latest: {} as Record<string, boolean>,
		landing: {} as Record<string, string>,
		grouped: {} as Record<string, boolean>
	});

	function defaultStorage(): Storage | null {
		try {
			return typeof localStorage === 'undefined' ? null : localStorage;
		} catch {
			return null;
		}
	}

	function sectionOptionsFor(index: number) {
		const fallback = HOME_SECTION_OPTIONS.find(
			(option) => option.value === defaultHomeSection(index)
		);
		return [
			{ value: '', label: fallback ? i18n.t(fallback.labelKey) : i18n.t('None') },
			...HOME_SECTION_OPTIONS.map((option) => ({
				value: option.value,
				label: i18n.t(option.labelKey)
			}))
		];
	}
	const tvHomeOptions = $derived([
		{ value: 'horizontal', label: i18n.t('Horizontal') },
		{ value: 'vertical', label: i18n.t('Vertical') }
	]);
	const orderedViews = $derived(
		draft.order
			.map((id) => views.find((view) => view.id === id))
			.filter((view): view is LibraryView => view !== undefined)
	);

	function landingOptionsFor(collectionType: string) {
		return (LANDING_OPTIONS[collectionType] ?? []).map((option) => ({
			value: option.isDefault ? '' : option.value,
			label: i18n.t(option.labelKey)
		}));
	}

	function viewLabel(view: LibraryView): string {
		return view.name;
	}

	function move(index: number, direction: -1 | 1): void {
		const target = index + direction;
		if (target < 0 || target >= draft.order.length) return;

		const next = [...draft.order];
		const [moved] = next.splice(index, 1);
		if (moved === undefined) return;
		next.splice(target, 0, moved);
		draft.order = next;
	}

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		saved = false;
		saveError = false;

		try {
			if (!userId) {
				const current = await client.getCurrentUser();
				userId = current.Id ?? '';
				if (userId) store.setUser(userId);
			}

			const [loadedUser, loadedDisplay, result, grouping] = await Promise.all([
				client.getUser(userId),
				client.getDisplayPreferences(userId),
				client.getViews({ userId, includeHidden: true }),
				client.getGroupingOptions(userId)
			]);

			user = loadedUser;
			displayPrefs = loadedDisplay;
			groups = grouping;
			store.hydrateCustomPrefs(loadedDisplay.CustomPrefs ?? {});
			store.hydrateUserConfiguration(loadedUser.Configuration ?? {});

			const configuration = loadedUser.Configuration ?? {};
			const myMediaExcludes = new Set(configuration.MyMediaExcludes ?? []);
			const latestExcludes = new Set(configuration.LatestItemsExcludes ?? []);
			const groupedFolders = new Set(configuration.GroupedFolders ?? []);

			views = (result.Items ?? []).map((item) => toView(item, myMediaExcludes, latestExcludes));
			draft = {
				sections: Array.from({ length: HOME_SECTION_COUNT }, (_, index) => {
					const value = store.get(homeSectionPref(index));
					return value === defaultHomeSection(index) ? '' : value;
				}),
				tvhome: store.get(prefs.tvhome) ?? 'horizontal',
				hidePlayed: configuration.HidePlayedInLatest === true,
				order: views.map((view) => view.id),
				myMedia: Object.fromEntries(views.map((view) => [view.id, view.includeMyMedia])),
				latest: Object.fromEntries(views.map((view) => [view.id, view.includeLatest])),
				landing: Object.fromEntries(
					views
						.filter((view) => LANDING_TYPES.includes(view.collectionType))
						.map((view) => {
							const landingId = landingIdForView(view.collectionType, view.id);
							return [view.id, store.get(landingPref(landingId)) ?? ''];
						})
				),
				grouped: Object.fromEntries((grouping ?? []).map((group) => [group.Id ?? '', groupedFolders.has(group.Id ?? '')]))
			};

			isTv =
				typeof window !== 'undefined' &&
				detectLayoutMode(window.innerWidth, navigator.userAgent) === 'tv';
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	function toView(item: BaseItemDto, myMediaExcludes: Set<string>, latestExcludes: Set<string>): LibraryView {
		const id = item.Id ?? '';
		const type = item.Type ?? '';
		const collectionType =
			type === 'CollectionFolder' && item.CollectionType == null
				? 'mixed'
				: (item.CollectionType ?? '');

		return {
			id,
			name: item.Name ?? '',
			type,
			collectionType,
			includeMyMedia: !myMediaExcludes.has(id),
			includeLatest: !latestExcludes.has(id)
		};
	}

	async function save(): Promise<void> {
		if (!client || !userId || !user || saving) return;

		saving = true;
		saved = false;
		saveError = false;

		const myMediaExcludes = views
			.filter((view) => !draft.myMedia[view.id])
			.map((view) => view.id);
		const latestExcludes = views
			.filter((view) => !draft.latest[view.id])
			.map((view) => view.id);
		const groupedFolders = (groups ?? [])
			.map((group) => group.Id ?? '')
			.filter((id) => id.length > 0 && draft.grouped[id]);

		const configuration = mergeUserConfiguration(user.Configuration, {
			HidePlayedInLatest: draft.hidePlayed,
			OrderedViews: draft.order,
			MyMediaExcludes: myMediaExcludes,
			LatestItemsExcludes: latestExcludes,
			GroupedFolders: groupedFolders
		});

		const currentCustom = displayPrefs?.CustomPrefs ?? {};
		const changes: Record<string, string> = {};
		for (let index = 0; index < HOME_SECTION_COUNT; index += 1) {
			const key = `homesection${index}`;
			const value = draft.sections[index] ?? '';
			if ((currentCustom[key] ?? '') !== value) changes[key] = value;
		}
		if ((currentCustom.tvhome ?? '') !== draft.tvhome) changes.tvhome = draft.tvhome;
		for (const view of views) {
			if (!LANDING_TYPES.includes(view.collectionType)) continue;

			const landingId = landingIdForView(view.collectionType, view.id);
			const key = `landing-${landingId}`;
			const value = draft.landing[view.id] ?? '';
			if ((currentCustom[key] ?? '') !== value) changes[key] = value;
		}
		const custom = mergeCustomPrefs(currentCustom, changes);

		try {
			const requests: Promise<unknown>[] = [
				client.updateUserConfiguration(userId, configuration)
			];
			if (custom.changed && displayPrefs) {
				requests.push(
					client.updateDisplayPreferences(userId, { ...displayPrefs, CustomPrefs: custom.next })
				);
			}

			for (let index = 0; index < HOME_SECTION_COUNT; index += 1) {
				store.set(homeSectionPref(index), draft.sections[index] ?? '');
			}
			store.set(prefs.tvhome, draft.tvhome);
			for (const view of views) {
				if (!LANDING_TYPES.includes(view.collectionType)) continue;
				const landingId = landingIdForView(view.collectionType, view.id);
				store.set(landingPref(landingId), draft.landing[view.id] || null);
			}

			await Promise.all(requests);
			user = { ...user, Configuration: configuration };
			displayPrefs = displayPrefs
				? { ...displayPrefs, CustomPrefs: custom.next }
				: displayPrefs;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		void load();
	});
</script>

<div class="preferences-page" data-testid="home-preferences-page">
	<h1 class="pref-title">{i18n.t('Home')}</h1>

	{#if status === 'loading'}
		<Loading variant="detail" rows={6} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('Home')}
			message={i18n.t('App.PreferencesLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		{#if saved}<p class="pref-notice" role="status">{i18n.t('SettingsSaved')}</p>{/if}
		{#if saveError}<p class="pref-error" role="alert">{i18n.t('App.PreferencesSaveError')}</p>{/if}

		<form
			class="pref-form"
			onsubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('Home')}</h2>
				{#if isTv}
					<SelectField
						id="pref-tv-home"
						label={i18n.t('LabelTVHomeScreen')}
						value={draft.tvhome}
						options={tvHomeOptions}
						help={i18n.t('LabelPleaseRestart')}
						onChange={(value) => (draft.tvhome = value)}
					/>
				{/if}
				<CheckboxField
					id="pref-hide-played"
					label={i18n.t('HideWatchedContentFromLatestMedia')}
					checked={draft.hidePlayed}
					onChange={(checked) => (draft.hidePlayed = checked)}
				/>
				{#each Array.from({ length: HOME_SECTION_COUNT }, (_, index) => index) as index (index)}
					<SelectField
						id={`pref-home-section-${index + 1}`}
						label={i18n.t('LabelHomeScreenSectionValue', [index + 1])}
						value={draft.sections[index] ?? ''}
						options={sectionOptionsFor(index)}
						onChange={(value) => (draft.sections[index] = value as HomeSectionType | '')}
					/>
				{/each}
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderLibraryOrder')}</h2>
				<ol class="pref-order-list">
					{#each orderedViews as view, index (view.id)}
						<li class="pref-order-item">
							<span class="pref-order-name">{viewLabel(view)}</span>
							<button
								class="pref-order-button"
								type="button"
								aria-label={i18n.t('App.PreferencesOrderUp', [viewLabel(view)])}
								disabled={index === 0}
								onclick={() => move(index, -1)}
							>
								<span aria-hidden="true">↑</span>
							</button>
							<button
								class="pref-order-button"
								type="button"
								aria-label={i18n.t('App.PreferencesOrderDown', [viewLabel(view)])}
								disabled={index === orderedViews.length - 1}
								onclick={() => move(index, 1)}
							>
								<span aria-hidden="true">↓</span>
							</button>
						</li>
					{/each}
				</ol>
			</section>

			{#each orderedViews as view (view.id)}
				<section class="pref-section">
					<h2 class="pref-section-title">{viewLabel(view)}</h2>
					{#if view.type === 'Channel' || ['boxsets', 'playlists'].includes(view.collectionType)}
						<CheckboxField
							id={`pref-my-media-${view.id}`}
							label={i18n.t('DisplayInMyMedia')}
							checked={draft.myMedia[view.id] === true}
							onChange={(checked) => (draft.myMedia[view.id] = checked)}
						/>
					{/if}
					{#if !['playlists', 'livetv', 'boxsets', 'channels'].includes(view.collectionType)}
						<CheckboxField
							id={`pref-latest-${view.id}`}
							label={i18n.t('DisplayInOtherHomeScreenSections')}
							checked={draft.latest[view.id] === true}
							onChange={(checked) => (draft.latest[view.id] = checked)}
						/>
					{/if}
					{#if LANDING_TYPES.includes(view.collectionType)}
						<SelectField
							id={`pref-landing-${view.id}`}
							label={i18n.t('LabelDefaultScreen')}
							value={draft.landing[view.id] ?? ''}
							options={landingOptionsFor(view.collectionType)}
							onChange={(value) => (draft.landing[view.id] = value)}
						/>
					{/if}
				</section>
			{/each}

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderLibraryFolders')}</h2>
				<p class="pref-help">{i18n.t('LabelSelectFolderGroups')}</p>
				<div class="pref-check-list">
					{#each groups as group (group.Id)}
						<CheckboxField
							id={`pref-group-${group.Id}`}
							label={group.Name ?? ''}
							checked={draft.grouped[group.Id ?? ''] === true}
							onChange={(checked) => (draft.grouped[group.Id ?? ''] = checked)}
						/>
					{/each}
				</div>
				<p class="pref-help">{i18n.t('LabelSelectFolderGroupsHelp')}</p>
			</section>

			<div class="pref-actions">
				<button class="pref-button primary" type="submit" disabled={saving}>
					{i18n.t('Save')}
				</button>
			</div>
		</form>
	{/if}
</div>
