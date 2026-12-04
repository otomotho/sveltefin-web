<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import BrandingDeleteDialog from './BrandingDeleteDialog.svelte';
	import {
		SPLASHSCREEN_ACCEPT,
		isImageFile,
		readBrandingSettings,
		splashscreenUrl,
		toBrandingOptions,
		type BrandingSettings
	} from '#lib/branding/model.js';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveActiveClient(client));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let settings = $state<BrandingSettings>(readBrandingSettings());
	let baseline = $state<BrandingSettings>(readBrandingSettings());
	/**
	 * Version de l'URL d'aperçu : la référence la renouvelle à chaque chargement,
	 * upload ou suppression (`api.getUri(SPLASHSCREEN_URL, { t: Date.now() })`).
	 */
	let version = $state(Date.now());
	let saving = $state(false);
	let saved = $state(false);
	let actionError = $state<string | null>(null);
	let uploading = $state(false);
	let toggling = $state(false);
	let deleting = $state(false);
	let confirmOpen = $state(false);
	let previewFailed = $state(false);

	const busy = $derived(saving || uploading || toggling || deleting);
	const previewUrl = $derived(
		resolvedClient ? splashscreenUrl(resolvedClient.baseUrl, version) : ''
	);

	function failureMessage(): string {
		return i18n.t(actionError ?? 'App.LibrariesSaveError');
	}

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		actionError = null;
		saved = false;

		try {
			const loaded = readBrandingSettings(await resolvedClient.getBrandingOptions());
			settings = loaded;
			baseline = loaded;
			version = Date.now();
			previewFailed = false;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	function readAsDataUrl(file: File): Promise<string> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(new Error('read'));
			reader.onabort = () => {
				const abort = new Error('abort');
				abort.name = 'AbortError';
				reject(abort);
			};
			reader.onload = () => {
				if (typeof reader.result === 'string') resolve(reader.result);
				else reject(new Error('read'));
			};
			reader.readAsDataURL(file);
		});
	}

	async function uploadFile(file: File): Promise<void> {
		if (!resolvedClient) return;

		actionError = null;
		saved = false;

		if (!isImageFile(file)) {
			actionError = 'App.BrandingInvalidImage';
			return;
		}

		uploading = true;
		try {
			const dataUrl = await readAsDataUrl(file);
			const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
			if (!base64) throw new Error('read');

			await resolvedClient.uploadSplashscreen(base64, file.type);
			version = Date.now();
			previewFailed = false;
			saved = true;
		} catch (caught) {
			actionError =
				caught instanceof Error && caught.name === 'AbortError'
					? 'ImageUploadCancelled'
					: 'ImageUploadFailed';
		} finally {
			uploading = false;
		}
	}

	function onFileChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		// Permet de sélectionner à nouveau le même fichier après une erreur.
		input.value = '';
		if (file) void uploadFile(file);
	}

	async function toggleSplashscreen(enabled: boolean): Promise<void> {
		if (!resolvedClient || toggling) return;

		const previous = baseline.splashscreenEnabled;
		settings = { ...settings, splashscreenEnabled: enabled };
		actionError = null;
		saved = false;
		toggling = true;

		try {
			// La référence enregistre immédiatement le commutateur, avec la
			// configuration déjà chargée (les réglages texte non enregistrés ne
			// partent pas).
			const next = { ...baseline, splashscreenEnabled: enabled };
			await resolvedClient.updateBrandingOptions(toBrandingOptions(next));
			baseline = next;
			saved = true;
		} catch {
			settings = { ...settings, splashscreenEnabled: previous };
			actionError = 'App.LibrariesSaveError';
		} finally {
			toggling = false;
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || busy) return;

		actionError = null;
		saved = false;
		saving = true;

		try {
			await resolvedClient.updateBrandingOptions(toBrandingOptions(settings));
			baseline = settings;
			saved = true;
		} catch {
			actionError = 'App.LibrariesSaveError';
		} finally {
			saving = false;
		}
	}

	function askDelete(): void {
		actionError = null;
		confirmOpen = true;
	}

	function cancelDelete(): void {
		if (deleting) return;
		confirmOpen = false;
	}

	async function confirmDelete(): Promise<void> {
		if (!resolvedClient) return;

		deleting = true;
		try {
			await resolvedClient.deleteSplashscreen();
			version = Date.now();
			previewFailed = false;
			saved = true;
			confirmOpen = false;
		} catch {
			confirmOpen = false;
			actionError = 'ImageDeleteFailed';
		} finally {
			deleting = false;
		}
	}

	onMount(() => {
		void load();
	});
</script>

{#if status === 'loading'}
	<Loading />
{:else if status === 'error'}
	<ErrorState message={i18n.t('BrandingLoadError')} onRetry={() => load()} />
{:else}
	<form
		class="branding"
		data-testid="branding-form"
		aria-busy={busy}
		onsubmit={(event) => void save(event)}
	>
		{#if saved}
			<p class="notice success" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if actionError}
			<p class="notice error" role="alert">{failureMessage()}</p>
		{/if}

		<section class="splash">
			<h2 id="branding-splashscreen-title">{i18n.t('EnableSplashScreen')}</h2>

			<div class="splash-grid">
				<div class="preview">
					{#if settings.splashscreenEnabled && !previewFailed}
						<img
							data-testid="branding-splashscreen"
							src={previewUrl}
							alt={i18n.t('App.BrandingSplashscreenPreview')}
							onerror={() => (previewFailed = true)}
							onload={() => (previewFailed = false)}
						/>
					{:else}
						<p class="preview-empty">
							{i18n.t(
								settings.splashscreenEnabled
									? 'App.BrandingSplashscreenEmpty'
									: 'App.BrandingSplashscreenDisabled'
							)}
						</p>
					{/if}
				</div>

				<div class="splash-controls">
					<label class="check">
						<input
							type="checkbox"
							checked={settings.splashscreenEnabled}
							disabled={busy}
							onchange={(event) => void toggleSplashscreen(event.currentTarget.checked)}
						/>
						<span>{i18n.t('EnableSplashScreen')}</span>
					</label>

					<p class="help">{i18n.t('CustomSplashScreenSize')}</p>

					<div class="splash-actions">
						<label class:disabled={!settings.splashscreenEnabled} class="button upload">
							<input
								data-testid="branding-file"
								type="file"
								accept={SPLASHSCREEN_ACCEPT}
								hidden
								disabled={!settings.splashscreenEnabled || busy}
								onchange={onFileChange}
							/>
							<span>{uploading ? i18n.t('App.Loading') : i18n.t('UploadCustomImage')}</span>
						</label>

						<button
							class="button danger"
							type="button"
							disabled={!settings.splashscreenEnabled || busy}
							onclick={askDelete}
						>
							{i18n.t('DeleteCustomImage')}
						</button>
					</div>
				</div>
			</div>
		</section>

		<section class="group">
			<h2 id="branding-disclaimer-title">{i18n.t('LabelLoginDisclaimer')}</h2>
			<textarea
				id="branding-disclaimer"
				name="LoginDisclaimer"
				rows="5"
				value={settings.loginDisclaimer}
				disabled={busy}
				aria-labelledby="branding-disclaimer-title"
				aria-describedby="branding-disclaimer-help"
				oninput={(event) =>
					(settings = { ...settings, loginDisclaimer: event.currentTarget.value })}
			></textarea>
			<p class="help" id="branding-disclaimer-help">{i18n.t('LabelLoginDisclaimerHelp')}</p>
		</section>

		<section class="group">
			<h2 id="branding-css-title">{i18n.t('LabelCustomCss')}</h2>
			<textarea
				id="branding-css"
				name="CustomCss"
				rows="5"
				spellcheck="false"
				class="mono"
				value={settings.customCss}
				disabled={busy}
				aria-labelledby="branding-css-title"
				aria-describedby="branding-css-help"
				oninput={(event) => (settings = { ...settings, customCss: event.currentTarget.value })}
			></textarea>
			<p class="help" id="branding-css-help">{i18n.t('LabelCustomCssHelp')}</p>
		</section>

		<div class="actions">
			<button class="button primary" type="submit" disabled={busy}>
				{i18n.t('Save')}
			</button>
		</div>
	</form>
{/if}

<BrandingDeleteDialog
	open={confirmOpen}
	title={i18n.t('App.BrandingDeleteTitle')}
	message={i18n.t('App.BrandingDeleteMessage')}
	confirmLabel={i18n.t('App.BrandingDeleteConfirm')}
	busy={deleting}
	onConfirm={confirmDelete}
	onCancel={cancelDelete}
/>

<style>
	.branding {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
		width: 100%;
		max-width: 72ch;
	}

	.group,
	.splash {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.splash-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-24);
		align-items: start;
	}

	.preview {
		display: grid;
		place-items: center;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
	}

	.preview img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.preview-empty {
		margin: 0;
		padding: var(--space-16);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-align: center;
	}

	.splash-controls {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.check {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.check input {
		flex: none;
		width: var(--space-20);
		height: var(--space-20);
		accent-color: var(--color-accent);
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.splash-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
	}

	textarea {
		width: 100%;
		min-height: calc(var(--control-min) * 3);
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-16);
		resize: vertical;
		box-sizing: border-box;
	}

	.mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: var(--font-size-14);
	}

	.notice {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.notice.error {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.danger {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.upload {
		cursor: pointer;
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.button:disabled,
	.upload.disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	textarea:focus-visible,
	.button:focus-visible,
	input:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (min-width: 768px) {
		.splash-grid {
			grid-template-columns: minmax(0, 1fr) minmax(240px, 320px);
		}
	}

	@media (min-width: 1920px) {
		.button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
