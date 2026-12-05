<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';

	import type {
		JellyfinApiClient,
		ListingsProviderInfo,
		LiveTvOptions,
		NameIdPair,
		TunerHostInfo
	} from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		guideFormTitle,
		joinCategories,
		sortScheduleCountries,
		splitCategories,
		tunerTypeName,
		type ScheduleCountryOption
	} from './model.js';

	type GuideType = 'xmltv' | 'schedulesdirect';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolveActiveClient(clientProp));

	let status = $state<'loading' | 'ready' | 'error' | 'missing-type' | 'missing-provider'>(
		'loading'
	);
	let type = $state<GuideType | null>(null);
	let providerId = $state<string | null>(null);
	let base = $state.raw<ListingsProviderInfo>({});
	let tuners = $state.raw<readonly TunerHostInfo[]>([]);

	// XMLTV
	let path = $state('');
	let movieCategories = $state('');
	let moviePrefix = $state('');
	let kidsCategories = $state('');
	let newsCategories = $state('');
	let sportsCategories = $state('');
	let userAgent = $state('');

	// Partage des tuners (XMLTV et Schedules Direct)
	let allTuners = $state(true);
	const enabledTuners = new SvelteSet<string>();

	// Schedules Direct
	let username = $state('');
	let password = $state('');
	let hasSession = $state(false);
	let countries = $state.raw<readonly ScheduleCountryOption[]>([]);
	let country = $state('');
	let zipCode = $state('');
	let lineups = $state.raw<readonly NameIdPair[]>([]);
	let listingsId = $state('');
	let lineupsLoading = $state(false);
	let countriesError = $state(false);
	let lineupError = $state(false);

	let saving = $state(false);
	let formError = $state<string | null>(null);

	// Titre de l'écran : libellé fixe du gabarit de la référence (« Xml TV »),
	// connu une fois le type lu. Avant, le shell garde le libellé de la route.
	const pageTitle = $derived(type ? guideFormTitle(type) : undefined);

	onMount(() => {
		void load();
	});

	function tunerName(tuner: TunerHostInfo): string {
		return tuner.FriendlyName?.trim() || tunerTypeName(tuner.Type);
	}

	function addTunerToSet(id: string | null | undefined): boolean {
		return Boolean(id && enabledTuners.has(id));
	}	async function load(): Promise<void> {
		const requested = untrack(() => resolution.rawQuery.get('type'))?.toLowerCase();
		if (requested !== 'xmltv' && requested !== 'schedulesdirect') {
			status = 'missing-type';
			return;
		}
		type = requested;

		const requestedId = untrack(() => resolution.rawQuery.get('id'));
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const config = await client.getNamedConfiguration<LiveTvOptions>('livetv');
			tuners = config.TunerHosts ?? [];

			let provider = requestedId
				? (config.ListingProviders ?? []).find((entry) => entry.Id === requestedId)
				: undefined;

			if (requestedId && !provider) {
				status = 'missing-provider';
				return;
			}

			if (!provider && requested === 'xmltv') {
				provider = await client.getDefaultListingProvider().catch(() => ({}));
			}

			providerId = provider?.Id ?? null;
			base = provider ?? {};

			if (requested === 'xmltv') {
				path = provider?.Path ?? '';
				movieCategories = joinCategories(provider?.MovieCategories);
				moviePrefix = provider?.MoviePrefix ?? '';
				kidsCategories = joinCategories(provider?.KidsCategories);
				newsCategories = joinCategories(provider?.NewsCategories);
				sportsCategories = joinCategories(provider?.SportsCategories);
				userAgent = provider?.UserAgent ?? '';
			} else {
				username = provider?.Username ?? '';
				password = '';
				hasSession = Boolean(provider?.Username && provider?.Password);
				country = provider?.Country ?? '';
				zipCode = provider?.ZipCode ?? '';
				listingsId = provider?.ListingsId ?? '';
				await loadCountries();
				if (hasSession && zipCode) void refreshLineups();
			}

			allTuners = provider?.EnableAllTuners ?? true;
			enabledTuners.clear();
			for (const id of provider?.EnabledTuners ?? []) enabledTuners.add(id);
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function loadCountries(): Promise<void> {
		if (!client) return;

		countriesError = false;
		try {
			countries = sortScheduleCountries(await client.getSchedulesDirectCountries());
		} catch {
			countriesError = true;
		}
	}

	async function refreshLineups(): Promise<void> {
		if (!client) return;

		lineupError = false;
		if (!zipCode.trim() || !country) {
			lineups = [];
			return;
		}

		lineupsLoading = true;
		try {
			lineups = await client.getLineups({
				id: providerId ?? undefined,
				location: zipCode.trim(),
				country
			});
		} catch {
			lineupError = true;
			lineups = [];
		} finally {
			lineupsLoading = false;
		}
	}

	function onCountryChange(value: string): void {
		country = value;
		void refreshLineups();
	}

	function onZipChange(value: string): void {
		zipCode = value;
		void refreshLineups();
	}

	function toggleTuner(id: string | null | undefined, checked: boolean): void {
		if (!id) return;
		if (checked) enabledTuners.add(id);
		else enabledTuners.delete(id);
	}

	function enabledTunerIds(): string[] {
		return allTuners ? [] : [...enabledTuners];
	}

	function finish(): void {
		window.location.hash = '#/dashboard/livetv';
	}

	async function submitXmltv(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!client || type !== 'xmltv' || saving) return;

		const info: ListingsProviderInfo = {
			...base,
			Type: 'xmltv',
			Path: path.trim(),
			MoviePrefix: moviePrefix.trim() || null,
			UserAgent: userAgent.trim() || null,
			MovieCategories: splitCategories(movieCategories),
			KidsCategories: splitCategories(kidsCategories),
			NewsCategories: splitCategories(newsCategories),
			SportsCategories: splitCategories(sportsCategories),
			EnableAllTuners: allTuners,
			EnabledTuners: enabledTunerIds()
		};
		if (providerId) info.Id = providerId;
		else delete info.Id;

		saving = true;
		formError = null;
		try {
			await client.addListingProvider(info, { validateListings: true });
			finish();
		} catch {
			formError = i18n.t('ErrorAddingXmlTvFile');
		} finally {
			saving = false;
		}
	}

	async function submitLogin(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!client || type !== 'schedulesdirect' || saving) return;

		const info: ListingsProviderInfo = {
			...base,
			Type: 'SchedulesDirect',
			Username: username.trim(),
			Password: password,
			EnableAllTuners: true
		};
		if (providerId) info.Id = providerId;

		saving = true;
		formError = null;
		try {
			const result = await client.addListingProvider(info, { validateLogin: true });
			base = { ...info, ...result };
			providerId = result.Id ?? providerId;
			hasSession = true;
			if (zipCode) void refreshLineups();
		} catch {
			formError = i18n.t('ErrorSavingTvProvider');
		} finally {
			saving = false;
		}
	}

	async function submitListings(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!client || type !== 'schedulesdirect' || saving) return;

		if (!listingsId) {
			formError = i18n.t('ErrorPleaseSelectLineup');
			return;
		}

		const info: ListingsProviderInfo = {
			...base,
			Id: providerId,
			Type: 'SchedulesDirect',
			ZipCode: zipCode.trim(),
			Country: country,
			ListingsId: listingsId,
			EnableAllTuners: allTuners,
			EnabledTuners: enabledTunerIds()
		};

		saving = true;
		formError = null;
		try {
			await client.addListingProvider(info, { validateListings: true });
			finish();
		} catch {
			formError = i18n.t('ErrorAddingListingsToSchedulesDirect');
		} finally {
			saving = false;
		}
	}
</script>

<DashboardShell {resolution} title={pageTitle}>
	<div class="guide" data-testid="livetv-guide-form">
		{#if status === 'loading'}
			<Loading variant="text" rows={6} label={i18n.t('App.Loading')} />
		{:else if status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('App.LiveTvAdminLoadError')}
				onRetry={() => load()}
			/>
		{:else if status === 'missing-type'}
			<ErrorState headingLevel={2} message={i18n.t('App.LiveTvAdminGuideTypeMissing')} />
		{:else if status === 'missing-provider'}
			<ErrorState headingLevel={2} message={i18n.t('App.LiveTvAdminProviderMissing')} />
		{:else if type}
			{#if formError}
				<p class="alert" role="alert">{formError}</p>
			{/if}
			{#if countriesError}
				<p class="alert" role="alert">{i18n.t('ErrorGettingTvLineups')}</p>
			{/if}
			{#if lineupError}
				<p class="alert" role="alert">{i18n.t('ErrorGettingTvLineups')}</p>
			{/if}

			{#if type === 'xmltv'}
				<form class="form" data-testid="livetv-guide-xmltv-form" onsubmit={(event) => void submitXmltv(event)}>
					<div class="field">
						<label for="guide-path">{i18n.t('LabelFileOrUrl')}</label>
						<input
							id="guide-path"
							type="text"
							value={path}
							required
							autocomplete="off"
							aria-describedby="guide-path-help"
							disabled={saving}
							oninput={(event) => (path = event.currentTarget.value)}
						/>
						<p class="help" id="guide-path-help">{i18n.t('XmlTvPathHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-movies">{i18n.t('LabelMovieCategories')}</label>
						<input
							id="guide-movies"
							type="text"
							value={movieCategories}
							autocomplete="off"
							aria-describedby="guide-movies-help"
							disabled={saving}
							oninput={(event) => (movieCategories = event.currentTarget.value)}
						/>
						<p class="help" id="guide-movies-help">{i18n.t('XmlTvMovieCategoriesHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-movie-prefix">{i18n.t('LabelMoviePrefix')}</label>
						<input
							id="guide-movie-prefix"
							type="text"
							value={moviePrefix}
							autocomplete="off"
							aria-describedby="guide-movie-prefix-help"
							disabled={saving}
							oninput={(event) => (moviePrefix = event.currentTarget.value)}
						/>
						<p class="help" id="guide-movie-prefix-help">{i18n.t('LabelMoviePrefixHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-kids">{i18n.t('LabelKidsCategories')}</label>
						<input
							id="guide-kids"
							type="text"
							value={kidsCategories}
							autocomplete="off"
							aria-describedby="guide-kids-help"
							disabled={saving}
							oninput={(event) => (kidsCategories = event.currentTarget.value)}
						/>
						<p class="help" id="guide-kids-help">{i18n.t('XmlTvKidsCategoriesHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-news">{i18n.t('LabelNewsCategories')}</label>
						<input
							id="guide-news"
							type="text"
							value={newsCategories}
							autocomplete="off"
							aria-describedby="guide-news-help"
							disabled={saving}
							oninput={(event) => (newsCategories = event.currentTarget.value)}
						/>
						<p class="help" id="guide-news-help">{i18n.t('XmlTvNewsCategoriesHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-sports">{i18n.t('LabelSportsCategories')}</label>
						<input
							id="guide-sports"
							type="text"
							value={sportsCategories}
							autocomplete="off"
							aria-describedby="guide-sports-help"
							disabled={saving}
							oninput={(event) => (sportsCategories = event.currentTarget.value)}
						/>
						<p class="help" id="guide-sports-help">{i18n.t('XmlTvSportsCategoriesHelp')}</p>
					</div>

					<div class="field">
						<label for="guide-user-agent">{i18n.t('LabelUserAgent')}</label>
						<input
							id="guide-user-agent"
							type="text"
							value={userAgent}
							autocomplete="off"
							aria-describedby="guide-user-agent-help"
							disabled={saving}
							oninput={(event) => (userAgent = event.currentTarget.value)}
						/>
						<p class="help" id="guide-user-agent-help">{i18n.t('UserAgentHelp')}</p>
					</div>

					{@render tunerSelection()}

					<div class="actions">
						<button class="button primary" type="submit" disabled={saving}>
							{i18n.t('Save')}
						</button>
						<button class="button" type="button" onclick={finish} disabled={saving}>
							{i18n.t('ButtonCancel')}
						</button>
					</div>
				</form>
			{:else}
				<p class="help">{i18n.t('MessageCreateAccountAt', ['https://www.schedulesdirect.org'])}</p>

				<form class="form" data-testid="livetv-guide-login-form" onsubmit={(event) => void submitLogin(event)}>
					<h3>{i18n.t('GuideProviderLogin')}</h3>

					<div class="field">
						<label for="guide-username">{i18n.t('LabelUsername')}</label>
						<input
							id="guide-username"
							type="text"
							value={username}
							required
							autocomplete="off"
							disabled={saving}
							oninput={(event) => (username = event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="guide-password">{i18n.t('LabelPassword')}</label>
						<input
							id="guide-password"
							type="password"
							value={password}
							required
							autocomplete="new-password"
							disabled={saving}
							oninput={(event) => (password = event.currentTarget.value)}
						/>
					</div>

					<div class="actions">
						<button class="button primary" type="submit" disabled={saving}>
							{i18n.t('Save')}
						</button>
					</div>
				</form>

				{#if hasSession}
					<form class="form" data-testid="livetv-guide-listings-form" onsubmit={(event) => void submitListings(event)}>
						<h3>{i18n.t('GuideProviderSelectListings')}</h3>

						<div class="field">
							<label for="guide-country">{i18n.t('LabelCountry')}</label>
							<select
								id="guide-country"
								value={country}
								required
								disabled={saving}
								onchange={(event) => onCountryChange(event.currentTarget.value)}
							>
								<option value="" disabled>{i18n.t('LabelCountry')}</option>
								{#each countries as option (option.value)}
									<option value={option.value}>{option.name}</option>
								{/each}
							</select>
						</div>

						<div class="field">
							<label for="guide-zip">{i18n.t('LabelZipCode')}</label>
							<input
								id="guide-zip"
								type="text"
								value={zipCode}
								required
								autocomplete="postal-code"
								disabled={saving}
								oninput={(event) => (zipCode = event.currentTarget.value)}
								onchange={(event) => onZipChange(event.currentTarget.value)}
							/>
						</div>

						<div class="field">
							<label for="guide-lineup">{i18n.t('LabelLineup')}</label>
							<select
								id="guide-lineup"
								value={listingsId}
								required
								disabled={saving || lineupsLoading || lineups.length === 0}
								onchange={(event) => (listingsId = event.currentTarget.value)}
							>
								<option value="" disabled>
									{lineupsLoading ? i18n.t('App.Loading') : i18n.t('LabelLineup')}
								</option>
								{#each lineups as lineup, index (lineup.Id ?? index)}
									<option value={lineup.Id ?? ''}>{lineup.Name}</option>
								{/each}
							</select>
						</div>

						{@render tunerSelection()}

						<div class="actions">
							<button class="button primary" type="submit" disabled={saving}>
								{i18n.t('Save')}
							</button>
							<button class="button" type="button" onclick={finish} disabled={saving}>
								{i18n.t('ButtonCancel')}
							</button>
						</div>
					</form>
				{/if}
			{/if}
		{/if}
	</div>
</DashboardShell>

{#snippet tunerSelection()}
	<div class="tuners">
		<div class="check-field">
			<label class="check">
				<input
					id="guide-all-tuners"
					type="checkbox"
					checked={allTuners}
					disabled={saving}
					onchange={(event) => (allTuners = event.currentTarget.checked)}
				/>
				<span>{i18n.t('OptionEnableForAllTuners')}</span>
			</label>
		</div>

		{#if !allTuners}
			<fieldset class="tuner-list">
				<legend>{i18n.t('App.LiveTvAdminTunersList')}</legend>
				{#each tuners as tuner, index (tuner.Id ?? index)}
					{@const name = tunerName(tuner)}
					<label class="check">
						<input
							id={`guide-tuner-${tuner.Id ?? index}`}
							type="checkbox"
							checked={addTunerToSet(tuner.Id)}
							disabled={saving}
							onchange={(event) => toggleTuner(tuner.Id, event.currentTarget.checked)}
						/>
						<span>{name}</span>
					</label>
				{/each}
			</fieldset>
		{/if}
	</div>
{/snippet}

<style>
	.guide {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		width: 100%;
		max-width: 72ch;
	}

	h3 {
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-tight);
	}

	.form {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	input:not([type='checkbox']),
	select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	input[type='checkbox'] {
		flex: none;
		width: var(--space-20);
		height: var(--space-20);
		margin: var(--space-4) 0 0;
		accent-color: var(--color-accent);
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-height: var(--control-min);
		cursor: pointer;
	}

	.check span {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-regular);
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.alert {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		font-size: var(--font-size-14);
	}

	.tuners {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.tuner-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
	}

	.tuner-list legend {
		padding: 0 var(--space-4);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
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
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	input:focus-visible,
	select:focus-visible,
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (min-width: 1920px) {
		.button,
		input:not([type='checkbox']),
		select {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
