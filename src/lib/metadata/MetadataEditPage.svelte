<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		BaseItemDto,
		BaseItemPerson,
		ImageInfo,
		ImageProviderInfo,
		JellyfinApiClient,
		MetadataEditorInfo
	} from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import IdentifyDialog from './IdentifyDialog.svelte';
	import ImagesSection from './ImagesSection.svelte';
	import MetadataDialog from './MetadataDialog.svelte';
	import MetadataForm from './MetadataForm.svelte';
	import {
		buildMetadataItem,
		emptyMetadataForm,
		lockableFields,
		metadataFormFromItem,
		metadataSignature,
		validateMetadata,
		type MetadataErrors,
		type MetadataFormState
	} from './model.js';
	import './metadata.css';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveActiveClient(clientProp));
	const itemId = untrack(() => resolution.rawQuery.get('id') ?? '');

	let status = $state<'loading' | 'ready' | 'error' | 'empty'>(
		itemId && resolvedClient ? 'loading' : 'empty'
	);
	let item = $state.raw<BaseItemDto | null>(null);
	let editorInfo = $state.raw<MetadataEditorInfo | null>(null);
	let form = $state<MetadataFormState>(emptyMetadataForm());
	let people = $state<BaseItemPerson[]>([]);
	let errors = $state<MetadataErrors>({});
	let imageInfos = $state.raw<ImageInfo[]>([]);
	let imageProviders = $state.raw<ImageProviderInfo[]>([]);
	let imageRevision = $state(0);
	let initialSignature = $state('');
	let saving = $state(false);
	let banner = $state<{ kind: 'success' | 'error' | 'warning'; text: string } | null>(null);

	let menuOpen = $state(false);
	let menuRoot = $state<HTMLDivElement | null>(null);
	let identifyOpen = $state(false);
	let discardOpen = $state(false);
	let pendingHref = $state<string | null>(null);
	let bypassGuard = false;

	const visibleLocked = $derived(item?.LockData === true);
	const dirty = $derived(
		item !== null &&
			(metadataSignature(item, form, people) !== initialSignature ||
				form.contentType !== (editorInfo?.ContentType ?? ''))
	);

	function applyServerState(loadedItem: BaseItemDto, loadedInfo: MetadataEditorInfo): void {
		const next = metadataFormFromItem(loadedItem);
		next.contentType = loadedInfo.ContentType ?? '';

		const externalIds: Record<string, string> = {};
		for (const info of loadedInfo.ExternalIdInfos ?? []) {
			const key = info.Key ?? '';
			if (key) externalIds[key] = loadedItem.ProviderIds?.[key] ?? '';
		}
		next.externalIds = externalIds;

		item = loadedItem;
		editorInfo = loadedInfo;
		form = next;
		people = [...(loadedItem.People ?? [])];
		errors = {};
		initialSignature = metadataSignature(loadedItem, next, people);
	}

	async function loadImages(): Promise<void> {
		if (!resolvedClient || !item?.Id) return;

		const [infos, providers] = await Promise.all([
			resolvedClient.getItemImageInfos(item.Id),
			resolvedClient.getRemoteImageProviders(item.Id).catch(() => [])
		]);

		imageInfos = infos;
		imageProviders = providers;
	}

	async function load(): Promise<void> {
		if (!resolvedClient || !itemId) {
			status = itemId ? 'error' : 'empty';
			return;
		}

		status = 'loading';
		banner = null;

		try {
			const [loadedItem, loadedInfo] = await Promise.all([
				resolvedClient.getItem(itemId),
				resolvedClient.getMetadataEditorInfo(itemId)
			]);

			applyServerState(loadedItem, loadedInfo);
			await loadImages().catch(() => {
				imageInfos = [];
				imageProviders = [];
			});
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	async function reloadImages(): Promise<void> {
		if (!resolvedClient || !item?.Id) return;

		try {
			item = await resolvedClient.getItem(item.Id);
		} catch {
			// L'image a changé côté serveur ; on garde l'état courant s'il est illisible.
		}

		imageRevision += 1;
		await loadImages().catch(() => undefined);
	}

	async function save(): Promise<void> {
		if (!resolvedClient || !item?.Id || !editorInfo) return;

		errors = validateMetadata(form);
		if (Object.keys(errors).length > 0) {
			// Les erreurs de validation s'affichent au champ (pas de doublon en bandeau).
			banner = null;
			return;
		}

		saving = true;
		banner = null;

		try {
			await resolvedClient.updateItem(item.Id, buildMetadataItem(item, form, people));

			if (form.contentType && form.contentType !== (editorInfo.ContentType ?? '')) {
				await resolvedClient.updateItemContentType(item.Id, form.contentType);
			}

			const [reloadedItem, reloadedInfo] = await Promise.all([
				resolvedClient.getItem(item.Id),
				resolvedClient.getMetadataEditorInfo(item.Id)
			]);
			applyServerState(reloadedItem, reloadedInfo);
			banner = { kind: 'success', text: i18n.t('App.MetadataSaved') };
		} catch {
			// Exigence de l'issue : après une erreur, le formulaire reprend l'état serveur.
			try {
				const [reloadedItem, reloadedInfo] = await Promise.all([
					resolvedClient.getItem(item.Id),
					resolvedClient.getMetadataEditorInfo(item.Id)
				]);
				applyServerState(reloadedItem, reloadedInfo);
			} catch {
				// Le serveur reste injoignable : le message d'erreur suffit.
			}
			banner = { kind: 'error', text: i18n.t('App.MetadataSaveError') };
		} finally {
			saving = false;
		}
	}

	/**
	 * `onResetClick` de la référence : vide tous les champs du formulaire, les
	 * listes et les personnes, décoche `LockData` et réactive tous les champs
	 * (toutes les cases « champs activés » cochées). Le type de contenu et les
	 * clés d'identifiants externes restent affichés, avec des valeurs vides.
	 */
	function reset(): void {
		if (!item) return;

		const next = emptyMetadataForm();
		next.contentType = editorInfo?.ContentType ?? '';
		next.enabledFields = lockableFields(item);

		const externalIds: Record<string, string> = {};
		for (const info of editorInfo?.ExternalIdInfos ?? []) {
			const key = info.Key ?? '';
			if (key) externalIds[key] = '';
		}
		next.externalIds = externalIds;

		form = next;
		people = [];
		errors = {};
		banner = null;
	}

	async function refresh(kind: 'metadata' | 'images'): Promise<void> {
		if (!resolvedClient || !item?.Id) return;

		banner = null;
		try {
			await resolvedClient.refreshItem(
				item.Id,
				kind === 'metadata'
					? {
							metadataRefreshMode: 'FullRefresh',
							imageRefreshMode: 'None',
							replaceAllMetadata: true
						}
					: {
							metadataRefreshMode: 'None',
							imageRefreshMode: 'FullRefresh',
							replaceAllImages: true
						}
			);
			banner = {
				kind: 'success',
				text: i18n.t(
					kind === 'metadata' ? 'App.MetadataRefreshMetadataDone' : 'App.MetadataRefreshImagesDone'
				)
			};
		} catch {
			banner = { kind: 'error', text: i18n.t('App.MetadataLoadError') };
		}
	}

	function leave(): void {
		if (typeof window === 'undefined') return;

		if (window.history.length > 1) window.history.back();
		else window.location.hash = '#/home';
	}

	function requestLeave(): void {
		if (dirty) {
			pendingHref = null;
			discardOpen = true;
			return;
		}

		leave();
	}

	function confirmLeave(): void {
		bypassGuard = true;
		discardOpen = false;

		if (pendingHref) {
			window.location.hash = pendingHref;
			pendingHref = null;
			return;
		}

		leave();
	}

	onMount(() => {
		function onBeforeUnload(event: BeforeUnloadEvent): void {
			if (!dirty) return;
			event.preventDefault();
			event.returnValue = '';
		}

		function onDocumentClick(event: MouseEvent): void {
			if (!dirty || bypassGuard || discardOpen) return;

			const anchor = event
				.composedPath()
				.find(
					(element): element is HTMLAnchorElement =>
						element instanceof HTMLAnchorElement &&
						(element.getAttribute('href')?.startsWith('#') ?? false)
				);

			const href = anchor?.getAttribute('href');
			if (!href || href === window.location.hash) return;

			event.preventDefault();
			event.stopPropagation();
			pendingHref = href;
			discardOpen = true;
		}

		function onDocumentPointer(event: MouseEvent): void {
			if (!menuOpen) return;
			if (menuRoot?.contains(event.target as Node)) return;
			menuOpen = false;
		}

		window.addEventListener('beforeunload', onBeforeUnload);
		document.addEventListener('click', onDocumentClick, true);
		document.addEventListener('click', onDocumentPointer);

		return () => {
			window.removeEventListener('beforeunload', onBeforeUnload);
			document.removeEventListener('click', onDocumentClick, true);
			document.removeEventListener('click', onDocumentPointer);
		};
	});

	const identifyType = $derived(
		[
			'Movie',
			'Trailer',
			'Series',
			'BoxSet',
			'Person',
			'Book',
			'MusicAlbum',
			'MusicArtist',
			'MusicVideo'
		].includes(item?.Type ?? '')
	);
</script>

{#if status === 'empty'}
	<section class="metadata-page" data-testid="metadata-page">
		<header class="metadata-header">
			<div class="metadata-heading">
				<p class="metadata-eyebrow">{i18n.t('Edit')}</p>
				<h1 class="metadata-title">{i18n.t('App.MetadataMissingId')}</h1>
				<p class="metadata-subtitle">{i18n.t('App.MetadataMissingIdHelp')}</p>
			</div>
		</header>
	</section>
{:else if status === 'loading'}
	<section class="metadata-page" data-testid="metadata-page">
		<Loading variant="detail" />
	</section>
{:else if status === 'error' || !item || !editorInfo}
	<section class="metadata-page" data-testid="metadata-page">
		<ErrorState message={i18n.t('App.MetadataLoadError')} onRetry={() => void load()} />
	</section>
{:else}
	<section class="metadata-page" data-testid="metadata-page">
		<header class="metadata-header">
			<div class="metadata-heading">
				<p class="metadata-eyebrow">{i18n.t('Edit')}</p>
				<h1 class="metadata-title">{item.Name || i18n.t('LabelTitle')}</h1>
				<p class="metadata-subtitle">
					{[
						item.Type ? i18n.t(item.Type) : '',
						item.ProductionYear ? String(item.ProductionYear) : ''
					]
						.filter((part) => Boolean(part))
						.join(' · ')}
				</p>
			</div>

			<div class="metadata-actions">
				{#if dirty}
					<span class="metadata-badge" role="status">{i18n.t('App.MetadataDirtyBadge')}</span>
				{/if}

				<button class="metadata-button" type="button" onclick={requestLeave}>
					{i18n.t('ButtonBack')}
				</button>
				<button class="metadata-button" type="button" onclick={reset} disabled={saving || !dirty}>
					{i18n.t('Reset')}
				</button>
				<button
					class="metadata-button primary"
					type="button"
					onclick={() => void save()}
					disabled={saving || !dirty}
				>
					{i18n.t('Save')}
				</button>

				<div class="metadata-menu" bind:this={menuRoot}>
					<button
						class="metadata-button"
						type="button"
						aria-expanded={menuOpen}
						aria-controls="metadata-more-menu"
						aria-label={i18n.t('App.MetadataMoreActions')}
						onclick={() => (menuOpen = !menuOpen)}
					>
						{i18n.t('ButtonMore')}
					</button>
					{#if menuOpen}
						<ul id="metadata-more-menu" class="metadata-menu-list" role="menu">
							{#if identifyType}
								<li role="none">
									<button
										class="metadata-menu-item"
										type="button"
										role="menuitem"
										onclick={() => {
											menuOpen = false;
											identifyOpen = true;
										}}
									>
										{i18n.t('Identify')}
									</button>
								</li>
							{/if}
							<li role="none">
								<button
									class="metadata-menu-item"
									type="button"
									role="menuitem"
									onclick={() => {
										menuOpen = false;
										void refresh('metadata');
									}}
								>
									{i18n.t('RefreshMetadata')}
								</button>
							</li>
							<li role="none">
								<button
									class="metadata-menu-item"
									type="button"
									role="menuitem"
									onclick={() => {
										menuOpen = false;
										void refresh('images');
									}}
								>
									{i18n.t('App.MetadataRefreshImages')}
								</button>
							</li>
						</ul>
					{/if}
				</div>
			</div>
		</header>

		{#if banner}
			<p class="metadata-banner {banner.kind}" role={banner.kind === 'error' ? 'alert' : 'status'}>
				{banner.text}
			</p>
		{/if}

		{#if visibleLocked}
			<p class="metadata-banner warning" role="status">{i18n.t('MessageItemMetadataLocked')}</p>
		{/if}

		<MetadataForm {item} {editorInfo} bind:values={form} bind:people {errors} />

		{#if resolvedClient && item.Id}
			<ImagesSection
				client={resolvedClient}
				itemId={item.Id}
				images={imageInfos}
				providers={imageProviders}
				baseUrl={resolvedClient.baseUrl}
				accessToken={resolvedClient.accessToken}
				revision={imageRevision}
				onChanged={reloadImages}
			/>
		{/if}
	</section>

	{#if resolvedClient}
		<IdentifyDialog
			open={identifyOpen}
			client={resolvedClient}
			{item}
			externalIds={editorInfo.ExternalIdInfos ?? []}
			onApplied={load}
			onClose={() => (identifyOpen = false)}
		/>
	{/if}

	<MetadataDialog
		open={discardOpen}
		title={i18n.t('App.MetadataUnsavedTitle')}
		onClose={() => (discardOpen = false)}
	>
		<p class="metadata-empty">{i18n.t('App.MetadataUnsavedMessage')}</p>
		<div class="metadata-dialog-footer">
			<button class="metadata-button" type="button" onclick={() => (discardOpen = false)}>
				{i18n.t('ButtonCancel')}
			</button>
			<button class="metadata-button danger" type="button" onclick={confirmLeave}>
				{i18n.t('App.MetadataDiscard')}
			</button>
		</div>
	</MetadataDialog>
{/if}
