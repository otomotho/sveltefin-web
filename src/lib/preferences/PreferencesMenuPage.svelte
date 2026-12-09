<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash de la référence */
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { loadConfiguredPlugins, getPluginState } from '#lib/plugins/runtime.svelte.js';
	import { detectLayoutMode } from '#lib/layout/detect.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolvePreferencesClient } from './client.js';
	import './preferences.css';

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

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let user = $state.raw<UserDto | null>(null);
	let quickConnect = $state(false);
	let isMobile = $state(false);

	interface MenuEntry {
		readonly href: string;
		readonly labelKey: string;
		readonly icon: string;
	}

	const entries = $derived.by<MenuEntry[]>(() => {
		const list: MenuEntry[] = [
			{
				href: `#/userprofile?userId=${userId}`,
				labelKey: 'Profile',
				icon: 'person'
			}
		];

		if (quickConnect) {
			list.push({
				href: `#/quickconnect?userId=${userId}`,
				labelKey: 'QuickConnect',
				icon: 'phonelink_lock'
			});
		}

		list.push(
			{
				href: `#/mypreferencesdisplay?userId=${userId}`,
				labelKey: 'Display',
				icon: 'tv'
			},
			{
				href: `#/mypreferenceshome?userId=${userId}`,
				labelKey: 'Home',
				icon: 'home'
			},
			{
				href: `#/mypreferencesplayback?userId=${userId}`,
				labelKey: 'TitlePlayback',
				icon: 'play_circle_filled'
			},
			{
				href: `#/mypreferencessubtitles?userId=${userId}`,
				labelKey: 'Subtitles',
				icon: 'closed_caption'
			}
		);

		if (!isMobile) {
			list.push({
				href: `#/mypreferencescontrols?userId=${userId}`,
				labelKey: 'Controls',
				icon: 'keyboard'
			});
		}

		return list;
	});

	/** Plugins internes qui ajoutent un bloc dans les préférences (ex. Simkl). */
	const sectionPlugins = $derived(
		getPluginState().plugins.flatMap((plugin) => {
			const component = plugin.slots['preferences-section'];
			return component ? [{ id: plugin.id, component }] : [];
		})
	);

	const iconPath: Record<string, string> = {
		person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9c0-3.9 3.6-7 8-7s8 3.1 8 7',
		phonelink_lock:
			'M7 3h10a2 2 0 0 1 2 2v4M7 21a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2m0 18h6M5 17h8m2 0h2m-4-6h4',
		tv: 'M3 5h18v12H3zM8 21h8M12 17v4',
		home: 'm3 11 9-8 9 8M5 10v10h14V10',
		play_circle_filled: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2 5 7 4-7 4V8Z',
		closed_caption: 'M3 5h18v14H3zM7 10h3m4 0h3M7 14h3m4 0h3',
		keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10'
	};

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';

		try {
			if (!userId) {
				const current = await client.getCurrentUser();
				userId = current.Id ?? '';
			}

			const [loadedUser, enabled] = await Promise.all([
				client.getUser(userId),
				client.getQuickConnectEnabled().catch(() => false)
			]);
			user = loadedUser;
			quickConnect = enabled === true;
			isMobile =
				typeof window !== 'undefined' &&
				detectLayoutMode(window.innerWidth, navigator.userAgent) === 'mobile';
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	let stopResize: (() => void) | undefined;

	onMount(() => {
		void loadConfiguredPlugins().catch(() => {});
		void load();
		const onResize = (): void => {
			isMobile = detectLayoutMode(window.innerWidth, navigator.userAgent) === 'mobile';
		};
		window.addEventListener('resize', onResize);
		stopResize = () => window.removeEventListener('resize', onResize);
		return () => stopResize?.();
	});
</script>

<div class="preferences-page" data-testid="preferences-menu-page">
	{#if status === 'loading'}
		<Loading variant="detail" rows={4} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('Settings')}
			message={i18n.t('App.PreferencesLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		<h1 class="pref-title">{i18n.t('Settings')}</h1>

		<nav aria-label={i18n.t('Settings')}>
			<h2 class="pref-section-title pref-user-name">{user?.Name ?? ''}</h2>
			<ul class="pref-link-list">
				{#each entries as entry (entry.href)}
					<li>
						<a class="pref-link" href={entry.href}>
							<span class="pref-link-icon" aria-hidden="true">
								<svg
									viewBox="0 0 24 24"
									width="22"
									height="22"
									fill="none"
									stroke="currentColor"
									stroke-width="1.6"
									stroke-linecap="round"
									stroke-linejoin="round"
									focusable="false"
								>
									<path d={iconPath[entry.icon] ?? ''} />
								</svg>
							</span>
							<span>{i18n.t(entry.labelKey)}</span>
						</a>
					</li>
				{/each}
			</ul>
		</nav>

		{#each sectionPlugins as plugin (plugin.id)}
			{@const Plugin = plugin.component}
			<Plugin userId={userId} />
		{/each}
	{/if}
</div>
