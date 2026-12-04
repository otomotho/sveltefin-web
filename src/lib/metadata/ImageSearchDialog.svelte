<script lang="ts">
	import type {
		ImageProviderInfo,
		JellyfinApiClient,
		RemoteImageInfo,
		RemoteImageResult
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import MetadataDialog from './MetadataDialog.svelte';
	import { IMAGE_TYPES, type MetadataImageType } from './model.js';

	const PAGE_SIZE = 30;

	let {
		open,
		client,
		itemId,
		initialType = 'Primary',
		providers,
		onDownloaded,
		onClose
	}: {
		open: boolean;
		client: JellyfinApiClient;
		itemId: string;
		initialType?: MetadataImageType;
		providers: readonly ImageProviderInfo[];
		onDownloaded: () => void | Promise<void>;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let type = $state<MetadataImageType>('Primary');
	let provider = $state('');
	let allLanguages = $state(false);
	let startIndex = $state(0);
	let result = $state.raw<RemoteImageResult | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let downloading = $state<string | null>(null);
	let requestId = 0;

	$effect(() => {
		if (!open) return;

		type = initialType;
		provider = '';
		allLanguages = false;
		startIndex = 0;
		result = null;
		error = null;
	});

	$effect(() => {
		if (!open) return;

		const currentType = type;
		const currentProvider = provider;
		const currentLanguages = allLanguages;
		const currentStart = startIndex;
		void load(currentType, currentProvider, currentLanguages, currentStart);
	});

	async function load(
		imageType: MetadataImageType,
		providerName: string,
		includeAllLanguages: boolean,
		from: number
	): Promise<void> {
		const id = ++requestId;
		loading = true;
		error = null;

		try {
			const response = await client.getAvailableRemoteImages(itemId, {
				type: imageType,
				startIndex: from,
				limit: PAGE_SIZE,
				...(providerName ? { providerName } : {}),
				includeAllLanguages
			});

			if (id !== requestId) return;
			result = response;
		} catch {
			if (id === requestId) error = i18n.t('ImageUploadFailed');
		} finally {
			if (id === requestId) loading = false;
		}
	}

	const total = $derived(result?.TotalRecordCount ?? 0);
	const images = $derived(result?.Images ?? []);
	const recordEnd = $derived(Math.min(startIndex + PAGE_SIZE, total));

	function changeType(next: string): void {
		type = next as MetadataImageType;
		provider = '';
		startIndex = 0;
	}

	function download(image: RemoteImageInfo): void {
		if (!image.Url) return;

		downloading = image.Url;
		void client
			.downloadRemoteImage(itemId, (image.Type ?? type) as MetadataImageType, image.Url)
			.then(() => onDownloaded())
			.then(() => onClose())
			.catch(() => (error = i18n.t('ImageUploadFailed')))
			.finally(() => (downloading = null));
	}

	function size(image: RemoteImageInfo): string {
		if (image.Width && image.Height) return `${image.Width} × ${image.Height}`;
		return image.Language ?? '';
	}
</script>

<MetadataDialog {open} title={i18n.t('App.MetadataRemoteSearchTitle')} {onClose}>
	<div class="metadata-inline-fields">
		<label class="metadata-field">
			<span class="metadata-label">{i18n.t('LabelType')}</span>
			<select
				class="metadata-select"
				value={type}
				onchange={(event) => changeType(event.currentTarget.value)}
			>
				{#each IMAGE_TYPES as option (option)}
					<option value={option}>{i18n.t(option)}</option>
				{/each}
			</select>
		</label>

		<label class="metadata-field">
			<span class="metadata-label">{i18n.t('LabelSource')}</span>
			<select class="metadata-select" bind:value={provider}>
				<option value="">{i18n.t('All')}</option>
				{#each providers as source (source.Name ?? '')}
					{#if source.Name}
						<option value={source.Name}>{source.Name}</option>
					{/if}
				{/each}
			</select>
		</label>
	</div>

	<label class="metadata-checkbox">
		<input type="checkbox" bind:checked={allLanguages} />
		<span>{i18n.t('AllLanguages')}</span>
	</label>

	<div class="metadata-paging">
		<span>{i18n.t('ListPaging', [total ? startIndex + 1 : 0, recordEnd, total])}</span>
		<button
			class="metadata-icon-button"
			type="button"
			aria-label={i18n.t('Previous')}
			disabled={startIndex === 0 || loading}
			onclick={() => (startIndex = Math.max(0, startIndex - PAGE_SIZE))}
		>
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
				<path
					d="M15 5l-7 7 7 7"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</button>
		<button
			class="metadata-icon-button"
			type="button"
			aria-label={i18n.t('Next')}
			disabled={startIndex + PAGE_SIZE >= total || loading}
			onclick={() => (startIndex += PAGE_SIZE)}
		>
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
				<path
					d="M9 5l7 7-7 7"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</button>
	</div>

	{#if loading}
		<p class="metadata-empty" role="status">{i18n.t('App.Loading')}</p>
	{:else if error}
		<p class="metadata-error" role="alert">{error}</p>
	{:else if images.length === 0}
		<p class="metadata-empty">{i18n.t('App.MetadataRemoteEmpty')}</p>
	{:else}
		<ul class="metadata-results" data-testid="remote-images">
			{#each images as image, index (image.Url ?? index)}
				<li class="metadata-result">
					{#if image.ThumbnailUrl ?? image.Url}
						<img
							src={image.ThumbnailUrl ?? image.Url ?? ''}
							alt={image.ProviderName ?? ''}
							loading="lazy"
						/>
					{:else}
						<span class="metadata-result-placeholder">{image.ProviderName ?? ''}</span>
					{/if}
					<div class="metadata-result-body">
						<span class="metadata-result-name">{image.ProviderName}</span>
						<span class="metadata-result-meta">{size(image)}</span>
					</div>
					<div class="metadata-image-actions">
						<button
							class="metadata-button"
							type="button"
							disabled={!image.Url || downloading === image.Url}
							aria-label={i18n.t('App.MetadataRemoteDownload')}
							onclick={() => download(image)}
						>
							{i18n.t('Download')}
						</button>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</MetadataDialog>
