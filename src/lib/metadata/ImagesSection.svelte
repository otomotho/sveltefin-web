<script lang="ts">
	import type { ImageInfo, ImageProviderInfo, JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import ImageSearchDialog from './ImageSearchDialog.svelte';
	import MetadataDialog from './MetadataDialog.svelte';
	import UploadImageDialog from './UploadImageDialog.svelte';
	import { editorImageUrl, splitImages, type EditorImage } from './images.js';
	import type { MetadataImageType } from './model.js';

	let {
		client,
		itemId,
		images,
		providers,
		baseUrl,
		accessToken,
		revision,
		onChanged
	}: {
		client: JellyfinApiClient;
		itemId: string;
		images: readonly ImageInfo[];
		providers: readonly ImageProviderInfo[];
		baseUrl: string;
		accessToken: string | undefined;
		revision: number;
		onChanged: () => void | Promise<void>;
	} = $props();

	const i18n = getI18nStore();
	const grouped = $derived(splitImages(images));
	const hasProviders = $derived(providers.length > 0);

	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let confirmTarget = $state<EditorImage | null>(null);

	let uploadOpen = $state(false);
	let uploadType = $state<MetadataImageType>('Primary');
	let searchOpen = $state(false);
	let searchType = $state<MetadataImageType>('Primary');

	function openUpload(type: MetadataImageType): void {
		uploadType = type;
		uploadOpen = true;
	}

	function openSearch(type: MetadataImageType): void {
		searchType = type;
		searchOpen = true;
	}

	function url(image: EditorImage): string {
		return editorImageUrl({
			baseUrl,
			accessToken,
			itemId,
			type: image.info.ImageType ?? 'Primary',
			// Seuls les fonds sont indexés plusieurs fois ; les autres types n'ont
			// qu'une image et la route sans index est la plus sûre.
			index: image.info.ImageType === 'Backdrop' ? (image.info.ImageIndex ?? 0) : undefined,
			width: 320,
			height: 240,
			revision
		});
	}

	function label(type: string | undefined): string {
		return i18n.t(type ?? '');
	}

	function dimensions(image: EditorImage): string {
		return `${image.info.Width} × ${image.info.Height}`;
	}

	async function remove(): Promise<void> {
		const target = confirmTarget;
		if (!target) return;

		busy = 'delete';
		error = null;
		try {
			await client.deleteItemImage(
				itemId,
				target.info.ImageType ?? 'Primary',
				target.info.ImageIndex ?? undefined
			);
			confirmTarget = null;
			await onChanged();
		} catch {
			error = i18n.t('App.MetadataSaveError');
		} finally {
			busy = null;
		}
	}

	async function move(image: EditorImage, direction: -1 | 1): Promise<void> {
		const from = image.info.ImageIndex ?? 0;
		const to = from + direction;
		if (to < 0 || to >= grouped.backdrops.length) return;

		busy = 'move';
		error = null;
		try {
			await client.updateItemImageIndex(itemId, 'Backdrop', from, to);
			await onChanged();
		} catch {
			error = i18n.t('App.MetadataSaveError');
		} finally {
			busy = null;
		}
	}
</script>

<section class="metadata-section" aria-labelledby="metadata-images-title">
	<h2 id="metadata-images-title">{i18n.t('HeaderEditImages')}</h2>

	{#if error}
		<p class="metadata-banner error" role="alert">{error}</p>
	{/if}

	<div class="metadata-image-group">
		<div class="metadata-image-group-header">
			<h3>{i18n.t('Images')}</h3>
			<div class="metadata-actions">
				<button class="metadata-button" type="button" onclick={() => openUpload('Primary')}>
					{i18n.t('App.MetadataUploadImage')}
				</button>
				{#if hasProviders}
					<button class="metadata-button" type="button" onclick={() => openSearch('Primary')}>
						{i18n.t('Search')}
					</button>
				{/if}
			</div>
		</div>

		{#if grouped.standard.length === 0}
			<p class="metadata-empty">{i18n.t('App.MetadataImagesEmpty')}</p>
		{:else}
			<ul class="metadata-image-grid" data-testid="standard-images">
				{#each grouped.standard as image (image.index)}
					<li class="metadata-image-card">
						<div class="metadata-image-frame">
							<img src={url(image)} alt={label(image.info.ImageType)} />
						</div>
						<div class="metadata-image-meta">
							<span class="metadata-image-type">{label(image.info.ImageType)}</span>
							<span class="metadata-image-size">
								{#if image.info.Width && image.info.Height}
									{dimensions(image)}
								{:else}
									{i18n.t('Primary')}
								{/if}
							</span>
							{#if image.info.ImageType === 'Primary'}
								<span class="metadata-badge">{i18n.t('App.MetadataImagePrimary')}</span>
							{/if}
						</div>
						<div class="metadata-image-actions">
							{#if hasProviders && image.info.ImageType}
								<button
									class="metadata-icon-button"
									type="button"
									aria-label={i18n.t('Search')}
									onclick={() => openSearch(image.info.ImageType as MetadataImageType)}
								>
									<svg
										viewBox="0 0 24 24"
										width="18"
										height="18"
										aria-hidden="true"
										focusable="false"
									>
										<circle
											cx="10.5"
											cy="10.5"
											r="6"
											fill="none"
											stroke="currentColor"
											stroke-width="1.8"
										/>
										<path
											d="M15 15l5 5"
											fill="none"
											stroke="currentColor"
											stroke-width="1.8"
											stroke-linecap="round"
										/>
									</svg>
								</button>
							{/if}
							<button
								class="metadata-icon-button danger"
								type="button"
								aria-label={i18n.t('App.MetadataImageDelete')}
								disabled={busy !== null}
								onclick={() => (confirmTarget = image)}
							>
								<svg
									viewBox="0 0 24 24"
									width="18"
									height="18"
									aria-hidden="true"
									focusable="false"
								>
									<path
										d="M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
							</button>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<div class="metadata-image-group">
		<div class="metadata-image-group-header">
			<h3>{i18n.t('Backdrops')}</h3>
			<div class="metadata-actions">
				<button class="metadata-button" type="button" onclick={() => openUpload('Backdrop')}>
					{i18n.t('App.MetadataUploadImage')}
				</button>
				{#if hasProviders}
					<button class="metadata-button" type="button" onclick={() => openSearch('Backdrop')}>
						{i18n.t('Search')}
					</button>
				{/if}
			</div>
		</div>

		{#if grouped.backdrops.length === 0}
			<p class="metadata-empty">{i18n.t('App.MetadataImagesEmpty')}</p>
		{:else}
			<ul class="metadata-image-grid" data-testid="backdrop-images">
				{#each grouped.backdrops as image, position (image.index)}
					<li class="metadata-image-card">
						<div class="metadata-image-frame">
							<img src={url(image)} alt={i18n.t('Backdrop')} />
						</div>
						<div class="metadata-image-meta">
							<span class="metadata-image-type">{i18n.t('Backdrop')}</span>
							<span class="metadata-image-size">
								{#if image.info.Width && image.info.Height}
									{dimensions(image)}
								{:else}
									{i18n.t('Backdrop')}
								{/if}
							</span>
						</div>
						<div class="metadata-image-actions">
							<button
								class="metadata-icon-button"
								type="button"
								aria-label={i18n.t('App.MetadataImageMoveLeft')}
								disabled={position === 0 || busy !== null}
								onclick={() => void move(image, -1)}
							>
								<svg
									viewBox="0 0 24 24"
									width="18"
									height="18"
									aria-hidden="true"
									focusable="false"
								>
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
								aria-label={i18n.t('App.MetadataImageMoveRight')}
								disabled={position === grouped.backdrops.length - 1 || busy !== null}
								onclick={() => void move(image, 1)}
							>
								<svg
									viewBox="0 0 24 24"
									width="18"
									height="18"
									aria-hidden="true"
									focusable="false"
								>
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
							<button
								class="metadata-icon-button danger"
								type="button"
								aria-label={i18n.t('App.MetadataImageDelete')}
								disabled={busy !== null}
								onclick={() => (confirmTarget = image)}
							>
								<svg
									viewBox="0 0 24 24"
									width="18"
									height="18"
									aria-hidden="true"
									focusable="false"
								>
									<path
										d="M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
							</button>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>

<MetadataDialog
	open={confirmTarget !== null}
	title={i18n.t('Delete')}
	onClose={() => (confirmTarget = null)}
>
	<p class="metadata-empty">{i18n.t('ConfirmDeleteImage')}</p>
	<div class="metadata-dialog-footer">
		<button class="metadata-button" type="button" onclick={() => (confirmTarget = null)}>
			{i18n.t('ButtonCancel')}
		</button>
		<button
			class="metadata-button danger"
			type="button"
			disabled={busy !== null}
			onclick={() => void remove()}
		>
			{i18n.t('Delete')}
		</button>
	</div>
</MetadataDialog>

<UploadImageDialog
	open={uploadOpen}
	{client}
	{itemId}
	initialType={uploadType}
	onUploaded={onChanged}
	onClose={() => (uploadOpen = false)}
/>

<ImageSearchDialog
	open={searchOpen}
	{client}
	{itemId}
	initialType={searchType}
	{providers}
	onDownloaded={onChanged}
	onClose={() => (searchOpen = false)}
/>
