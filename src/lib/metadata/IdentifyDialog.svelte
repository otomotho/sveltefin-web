<script lang="ts">
	import type {
		BaseItemDto,
		ExternalIdInfo,
		JellyfinApiClient,
		RemoteSearchInfo,
		RemoteSearchResult
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import MetadataDialog from './MetadataDialog.svelte';

	let {
		open,
		client,
		item,
		externalIds,
		onApplied,
		onClose
	}: {
		open: boolean;
		client: JellyfinApiClient;
		item: BaseItemDto;
		externalIds: readonly ExternalIdInfo[];
		onApplied: () => void | Promise<void>;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let name = $state('');
	let year = $state('');
	let ids = $state<Record<string, string>>({});
	let results = $state.raw<RemoteSearchResult[] | null>(null);
	let selected = $state.raw<RemoteSearchResult | null>(null);
	let replaceImages = $state(true);
	let loading = $state(false);
	let applying = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (!open) return;

		name = '';
		year = '';
		ids = {};
		results = null;
		selected = null;
		replaceImages = true;
		error = null;
	});

	const locked = $derived(item.LockData === true);
	const yearVisible = $derived(item.Type !== 'Person' && item.Type !== 'BoxSet');

	function idLabel(info: ExternalIdInfo): string {
		const type = info.Type ? i18n.t(info.Type) : '';
		const fullName = [info.Name ?? '', type].filter((part) => part.length > 0).join(' ');
		return i18n.t('LabelDynamicExternalId', [fullName]);
	}

	async function search(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		error = null;
		selected = null;

		const providerIds: Record<string, string> = {};
		for (const [key, value] of Object.entries(ids)) {
			if (value.trim().length > 0) providerIds[key] = value.trim();
		}

		if (name.trim().length === 0 && Object.keys(providerIds).length === 0) {
			error = i18n.t('PleaseEnterNameOrId');
			return;
		}

		const searchInfo: RemoteSearchInfo = {
			...(name.trim() ? { Name: name.trim() } : {}),
			...(year.trim() ? { Year: Number(year) } : {}),
			...(Object.keys(providerIds).length > 0 ? { ProviderIds: providerIds } : {})
		};

		loading = true;
		try {
			results = await client.remoteSearch(item.Type ?? '', {
				ItemId: item.Id,
				SearchInfo: searchInfo
			});
		} catch {
			error = i18n.t('App.MetadataIdentifyError');
		} finally {
			loading = false;
		}
	}

	async function apply(): Promise<void> {
		if (!selected) return;

		applying = true;
		try {
			await client.applySearchCriteria(item.Id ?? '', selected, replaceImages);
			await onApplied();
			onClose();
		} catch {
			error = i18n.t('App.MetadataIdentifyError');
		} finally {
			applying = false;
		}
	}

	function resultMeta(result: RemoteSearchResult): string {
		return [
			result.ProductionYear ? String(result.ProductionYear) : '',
			result.SearchProviderName ?? ''
		]
			.filter((part) => part.length > 0)
			.join(' · ');
	}
</script>

<MetadataDialog {open} title={i18n.t('Identify')} {onClose}>
	{#if locked}
		<p class="metadata-banner warning" role="alert">{i18n.t('MessageItemMetadataLocked')}</p>
	{:else}
		<form onsubmit={search} data-testid="identify-form">
			<p class="metadata-help">{i18n.t('HeaderIdentifyItemHelp')}</p>

			<div class="metadata-grid">
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelName')}</span>
					<input class="metadata-input" type="text" bind:value={name} />
				</label>

				{#if yearVisible}
					<label class="metadata-field">
						<span class="metadata-label">{i18n.t('LabelYear')}</span>
						<input class="metadata-input" type="number" min="1800" bind:value={year} />
					</label>
				{/if}

				{#each externalIds as info (info.Key)}
					<label class="metadata-field">
						<span class="metadata-label">{idLabel(info)}</span>
						<input
							class="metadata-input"
							type="text"
							value={ids[info.Key ?? ''] ?? ''}
							oninput={(event) => {
								const key = info.Key ?? '';
								ids = { ...ids, [key]: event.currentTarget.value };
							}}
						/>
					</label>
				{/each}
			</div>

			{#if error}
				<p class="metadata-error" role="alert">{error}</p>
			{/if}

			<div class="metadata-dialog-footer">
				<button class="metadata-button primary" type="submit" disabled={loading}>
					{i18n.t('Search')}
				</button>
			</div>
		</form>

		{#if loading}
			<p class="metadata-empty" role="status">{i18n.t('App.Loading')}</p>
		{:else if results}
			<h3 class="metadata-label">{i18n.t('SearchResults')}</h3>

			{#if results.length === 0}
				<p class="metadata-empty">{i18n.t('App.MetadataIdentifyEmpty')}</p>
			{:else}
				<ul class="metadata-results" data-testid="identify-results">
					{#each results as result, index (index)}
						<li class="metadata-result">
							<button
								class="metadata-result-button"
								type="button"
								aria-pressed={selected === result}
								onclick={() => (selected = result)}
							>
								{#if result.ImageUrl}
									<img src={result.ImageUrl} alt="" loading="lazy" />
								{:else}
									<span class="metadata-result-placeholder">{result.Name ?? ''}</span>
								{/if}
								<span class="metadata-result-body">
									<span class="metadata-result-name">{result.Name}</span>
									<span class="metadata-result-meta">{resultMeta(result)}</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>

				{#if selected}
					<div class="metadata-section" style:margin-top="var(--space-16)">
						<p class="metadata-empty">{selected.Name}</p>
						<label class="metadata-checkbox">
							<input type="checkbox" bind:checked={replaceImages} />
							<span>{i18n.t('ReplaceExistingImages')}</span>
						</label>
						<div class="metadata-dialog-footer">
							<button
								class="metadata-button primary"
								type="button"
								disabled={applying}
								onclick={() => void apply()}
							>
								{i18n.t('ButtonOk')}
							</button>
						</div>
					</div>
				{/if}
			{/if}
		{/if}
	{/if}
</MetadataDialog>
