<script lang="ts">
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import MetadataDialog from './MetadataDialog.svelte';
	import { IMAGE_TYPES, type MetadataImageType } from './model.js';

	let {
		open,
		client,
		itemId,
		initialType = 'Primary',
		onUploaded,
		onClose
	}: {
		open: boolean;
		client: JellyfinApiClient;
		itemId: string;
		initialType?: MetadataImageType;
		onUploaded: () => void | Promise<void>;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let imageType = $state<MetadataImageType>('Primary');
	let file = $state<File | null>(null);
	let preview = $state<string | null>(null);
	let error = $state<string | null>(null);
	let busy = $state(false);
	let input = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (!open) return;
		imageType = initialType;
		file = null;
		preview = null;
		error = null;
		busy = false;
	});

	$effect(() => {
		return () => {
			if (preview) URL.revokeObjectURL(preview);
		};
	});

	function choose(event: Event): void {
		const selected = event.currentTarget as HTMLInputElement;
		const next = selected.files?.[0] ?? null;
		error = null;

		if (preview) URL.revokeObjectURL(preview);
		preview = null;

		if (!next) {
			file = null;
			return;
		}

		if (!next.type.startsWith('image/')) {
			error = i18n.t('MessageImageFileTypeAllowed');
			file = null;
			if (input) input.value = '';
			return;
		}

		file = next;
		preview = URL.createObjectURL(next);
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		error = null;

		if (!file) return;

		busy = true;
		try {
			await client.uploadItemImage(itemId, imageType, file);
			await onUploaded();
			onClose();
		} catch {
			error = i18n.t('ImageUploadFailed');
		} finally {
			busy = false;
		}
	}
</script>

<MetadataDialog {open} title={i18n.t('HeaderUploadImage')} {onClose}>
	<form onsubmit={submit} data-testid="upload-image-form">
		<h3 class="metadata-label">{i18n.t('HeaderAddUpdateImage')}</h3>

		<div class="metadata-file-drop">
			{#if preview}
				<img src={preview} alt={i18n.t('App.MetadataImagePreview')} />
			{:else}
				<span>{i18n.t('LabelDropImageHere')}</span>
			{/if}
			<input
				bind:this={input}
				type="file"
				accept="image/*"
				aria-label={i18n.t('App.MetadataChooseImage')}
				onchange={choose}
			/>
		</div>

		{#if error}
			<p class="metadata-error" role="alert">{error}</p>
		{/if}

		{#if file}
			<label class="metadata-field">
				<span class="metadata-label">{i18n.t('LabelImageType')}</span>
				<select class="metadata-select" bind:value={imageType}>
					{#each IMAGE_TYPES as type (type)}
						<option value={type}>{i18n.t(type)}</option>
					{/each}
				</select>
			</label>
		{/if}

		<div class="metadata-dialog-footer">
			<button class="metadata-button" type="button" onclick={onClose}>
				{i18n.t('ButtonCancel')}
			</button>
			<button class="metadata-button primary" type="submit" disabled={!file || busy}>
				{i18n.t('Upload')}
			</button>
		</div>
	</form>
</MetadataDialog>
