<script lang="ts">
	import type { BaseItemDto, BaseItemPerson, MetadataEditorInfo } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import EditableList from './EditableList.svelte';
	import PersonDialog from './PersonDialog.svelte';
	import {
		AIR_DAYS,
		BOXSET_DISPLAY_ORDERS,
		CHANNEL_RESOLUTIONS,
		DISPLAY_ORDERS,
		lockableFields,
		SERIES_STATUSES,
		VIDEO_3D_FORMATS,
		visibleFields,
		type MetadataErrors,
		type MetadataFormState
	} from './model.js';

	let {
		item,
		editorInfo,
		values = $bindable(),
		people = $bindable(),
		errors = {}
	}: {
		item: BaseItemDto;
		editorInfo: MetadataEditorInfo;
		values: MetadataFormState;
		people: BaseItemPerson[];
		errors?: MetadataErrors;
	} = $props();

	const i18n = getI18nStore();
	const visible = $derived(visibleFields(item));
	const isPerson = $derived(item.Type === 'Person');

	const contentTypeOptions = $derived(editorInfo.ContentTypeOptions ?? []);
	const externalIds = $derived(editorInfo.ExternalIdInfos ?? []);
	const cultures = $derived(
		(editorInfo.Cultures ?? []).filter(
			(culture) => (culture.TwoLetterISOLanguageName ?? '').length > 0
		)
	);
	const countries = $derived(
		(editorInfo.Countries ?? []).filter(
			(culture) => (culture.TwoLetterISORegionName ?? '').length > 0
		)
	);

	const officialRatings = $derived(ratingOptions(editorInfo, values.officialRating));
	const customRatings = $derived(ratingOptions(editorInfo, values.customRating));
	const displayOrders = $derived(item.Type === 'BoxSet' ? BOXSET_DISPLAY_ORDERS : DISPLAY_ORDERS);
	const enabledFieldOptions = $derived(
		lockableFields(item).map((value) => ({
			value,
			label:
				value === 'OfficialRating'
					? i18n.t('ParentalRating')
					: value === 'Cast'
						? i18n.t('People')
						: value === 'ProductionLocations'
							? i18n.t(isPerson ? 'BirthLocation' : 'ProductionLocations')
							: i18n.t(value)
		}))
	);

	let personDialogOpen = $state(false);
	let editingIndex = $state(-1);

	function ratingOptions(info: MetadataEditorInfo, current: string): string[] {
		const options = (info.ParentalRatingOptions ?? [])
			.map((rating) => rating.Name ?? '')
			.filter((name) => name.length > 0);

		if (current && !options.includes(current)) options.push(current);
		return options;
	}

	function toggleEnabled(value: string, checked: boolean): void {
		values.enabledFields = checked
			? [...values.enabledFields, value as (typeof values.enabledFields)[number]]
			: values.enabledFields.filter((field) => field !== value);
	}

	function toggleAirDay(day: string, checked: boolean): void {
		values.airDays = checked
			? [...values.airDays.filter((entry) => entry !== day), day]
			: values.airDays.filter((entry) => entry !== day);
	}

	function openPerson(index: number): void {
		editingIndex = index;
		personDialogOpen = true;
	}

	function savePerson(person: BaseItemPerson): void {
		if (editingIndex >= 0) {
			people = people.map((entry, index) => (index === editingIndex ? person : entry));
		} else {
			people = [...people, person];
		}
		personDialogOpen = false;
	}

	function removePerson(index: number): void {
		people = people.filter((_, position) => position !== index);
	}

	function externalIdLabel(info: { Name?: string; Type?: string }): string {
		const type = info.Type ? i18n.t(info.Type) : '';
		const fullName = [info.Name ?? '', type].filter((part) => part.length > 0).join(' ');
		return i18n.t('LabelDynamicExternalId', [fullName]);
	}
</script>

<div class="metadata-sections">
	<section class="metadata-section" aria-labelledby="metadata-general-title">
		<h2 id="metadata-general-title">{i18n.t('Edit')}</h2>

		<div class="metadata-grid">
			{#if contentTypeOptions.length > 0}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelContentType')}</span>
					<select class="metadata-select" bind:value={values.contentType}>
						{#each contentTypeOptions as option (option.Value)}
							<option value={option.Value ?? ''}>{option.Name}</option>
						{/each}
					</select>
				</label>
			{/if}

			{#if visible.path}
				<label class="metadata-field full">
					<span class="metadata-label">{i18n.t('LabelPath')}</span>
					<input class="metadata-input" type="text" value={item.Path ?? ''} readonly dir="ltr" />
				</label>
			{/if}

			<label class="metadata-field full">
				<span class="metadata-label">{i18n.t('LabelTitle')}</span>
				<input
					class="metadata-input"
					type="text"
					bind:value={values.name}
					required
					aria-invalid={errors.name ? 'true' : undefined}
					aria-describedby={errors.name ? 'metadata-name-error' : undefined}
				/>
				{#if errors.name}
					<p class="metadata-error" id="metadata-name-error" role="alert">{i18n.t(errors.name)}</p>
				{/if}
			</label>

			{#if visible.originalName}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelOriginalTitle')}</span>
					<input class="metadata-input" type="text" bind:value={values.originalTitle} />
				</label>
			{/if}

			{#if visible.originalLanguage}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelOriginalLanguage')}</span>
					<select class="metadata-select" bind:value={values.originalLanguage}>
						<option value=""></option>
						{#each cultures as culture (culture.TwoLetterISOLanguageName)}
							<option value={culture.TwoLetterISOLanguageName}>
								{culture.DisplayName ?? culture.TwoLetterISOLanguageName}
							</option>
						{/each}
					</select>
				</label>
			{/if}

			<label class="metadata-field">
				<span class="metadata-label">{i18n.t('LabelSortTitle')}</span>
				<input class="metadata-input" type="text" bind:value={values.sortName} />
			</label>

			{#if visible.dateAdded}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelDateAdded')}</span>
					<input class="metadata-input" type="date" bind:value={values.dateAdded} />
					<span class="metadata-help">{i18n.t('ConfigureDateAdded')}</span>
				</label>
			{/if}

			{#if visible.status}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelStatus')}</span>
					<select class="metadata-select" bind:value={values.status}>
						<option value=""></option>
						{#each SERIES_STATUSES as status (status)}
							<option value={status}>{i18n.t(status)}</option>
						{/each}
					</select>
				</label>
			{/if}

			{#if visible.artists}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelArtists')}</span>
					<input class="metadata-input" type="text" bind:value={values.artists} />
					<span class="metadata-help">{i18n.t('LabelArtistsHelp')}</span>
				</label>
			{/if}

			{#if visible.albumArtists}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelAlbumArtists')}</span>
					<input class="metadata-input" type="text" bind:value={values.albumArtists} />
					<span class="metadata-help">{i18n.t('LabelArtistsHelp')}</span>
				</label>
			{/if}

			{#if visible.seriesName}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('SeriesName')}</span>
					<input class="metadata-input" type="text" bind:value={values.seriesName} />
				</label>
			{/if}

			{#if visible.album}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelAlbum')}</span>
					<input class="metadata-input" type="text" bind:value={values.album} />
				</label>
			{/if}

			{#if visible.parentIndexNumber || visible.indexNumber}
				<div class="metadata-field full metadata-inline-fields">
					{#if visible.parentIndexNumber}
						<label class="metadata-field">
							<span class="metadata-label">
								{i18n.t(item.Type === 'Audio' ? 'LabelDiscNumber' : 'LabelSeasonNumber')}
							</span>
							<input
								class="metadata-input"
								type="number"
								min="0"
								step="1"
								bind:value={values.parentIndexNumber}
								aria-invalid={errors.parentIndexNumber ? 'true' : undefined}
							/>
							{#if errors.parentIndexNumber}
								<p class="metadata-error" role="alert">{i18n.t(errors.parentIndexNumber)}</p>
							{/if}
						</label>
					{/if}

					{#if visible.indexNumber}
						<label class="metadata-field">
							<span class="metadata-label">
								{i18n.t(
									item.Type === 'Episode'
										? 'LabelEpisodeNumber'
										: item.Type === 'Season'
											? 'LabelSeasonNumber'
											: item.Type === 'Audio'
												? 'LabelTrackNumber'
												: 'LabelNumber'
								)}
							</span>
							<input
								class="metadata-input"
								type="number"
								min="0"
								step="1"
								bind:value={values.indexNumber}
								aria-invalid={errors.indexNumber ? 'true' : undefined}
							/>
							{#if errors.indexNumber}
								<p class="metadata-error" role="alert">{i18n.t(errors.indexNumber)}</p>
							{/if}
						</label>
					{/if}
				</div>
			{/if}

			{#if visible.communityRating}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelCommunityRating')}</span>
					<input
						class="metadata-input"
						type="number"
						step="any"
						min="0"
						max="10"
						bind:value={values.communityRating}
						aria-invalid={errors.communityRating ? 'true' : undefined}
					/>
					{#if errors.communityRating}
						<p class="metadata-error" role="alert">{i18n.t(errors.communityRating)}</p>
					{/if}
				</label>
			{/if}

			{#if visible.criticRating}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelCriticRating')}</span>
					<input
						class="metadata-input"
						type="number"
						step="0.1"
						bind:value={values.criticRating}
						aria-invalid={errors.criticRating ? 'true' : undefined}
					/>
					{#if errors.criticRating}
						<p class="metadata-error" role="alert">{i18n.t(errors.criticRating)}</p>
					{/if}
				</label>
			{/if}

			{#if visible.tagline}
				<label class="metadata-field full">
					<span class="metadata-label">{i18n.t('LabelTagline')}</span>
					<input class="metadata-input" type="text" bind:value={values.tagline} />
				</label>
			{/if}

			{#if visible.overview}
				<label class="metadata-field full">
					<span class="metadata-label">{i18n.t('LabelOverview')}</span>
					<textarea class="metadata-textarea" bind:value={values.overview}></textarea>
				</label>
			{/if}

			{#if visible.premiereDate}
				<label class="metadata-field">
					<span class="metadata-label">
						{i18n.t(isPerson ? 'LabelBirthDate' : 'LabelReleaseDate')}
					</span>
					<input class="metadata-input" type="date" bind:value={values.premiereDate} />
				</label>
			{/if}

			{#if visible.productionYear}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t(isPerson ? 'LabelBirthYear' : 'LabelYear')}</span>
					<input
						class="metadata-input"
						type="number"
						bind:value={values.productionYear}
						aria-invalid={errors.productionYear ? 'true' : undefined}
					/>
					{#if errors.productionYear}
						<p class="metadata-error" role="alert">{i18n.t(errors.productionYear)}</p>
					{/if}
				</label>
			{/if}

			{#if visible.placeOfBirth}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelPlaceOfBirth')}</span>
					<input class="metadata-input" type="text" bind:value={values.placeOfBirth} />
				</label>
			{/if}

			{#if visible.endDate}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t(isPerson ? 'LabelDeathDate' : 'LabelEndDate')}</span>
					<input class="metadata-input" type="date" bind:value={values.endDate} />
				</label>
			{/if}

			{#if visible.airDays}
				<fieldset class="metadata-field full metadata-checkboxes">
					<legend class="metadata-label">{i18n.t('LabelAirDays')}</legend>
					{#each AIR_DAYS as day (day)}
						<label class="metadata-checkbox">
							<input
								type="checkbox"
								checked={values.airDays.includes(day)}
								onchange={(event) => toggleAirDay(day, event.currentTarget.checked)}
							/>
							<span>{i18n.t(day)}</span>
						</label>
					{/each}
				</fieldset>
			{/if}

			{#if visible.airTime}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelAirTime')}</span>
					<input class="metadata-input" type="text" bind:value={values.airTime} />
				</label>
			{/if}

			{#if visible.seriesRuntime}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelRuntimeMinutes')}</span>
					<input
						class="metadata-input"
						type="number"
						min="0"
						step="1"
						bind:value={values.seriesRuntime}
						aria-invalid={errors.seriesRuntime ? 'true' : undefined}
					/>
					{#if errors.seriesRuntime}
						<p class="metadata-error" role="alert">{i18n.t(errors.seriesRuntime)}</p>
					{/if}
				</label>
			{/if}

			{#if visible.officialRating}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelParentalRating')}</span>
					<select class="metadata-select" bind:value={values.officialRating}>
						<option value=""></option>
						{#each officialRatings as rating (rating)}
							<option value={rating}>{rating}</option>
						{/each}
					</select>
				</label>
			{/if}

			{#if visible.customRating}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelCustomRating')}</span>
					<select class="metadata-select" bind:value={values.customRating}>
						<option value=""></option>
						{#each customRatings as rating (rating)}
							<option value={rating}>{rating}</option>
						{/each}
					</select>
				</label>
			{/if}

			{#if visible.height}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('MediaInfoResolution')}</span>
					<select class="metadata-select" bind:value={values.height}>
						<option value=""></option>
						{#each CHANNEL_RESOLUTIONS as resolution (resolution.value)}
							<option value={resolution.value}>{i18n.t(resolution.labelKey)}</option>
						{/each}
					</select>
				</label>
			{/if}

			{#if visible.aspectRatio || visible.video3DFormat}
				<div class="metadata-field full metadata-inline-fields">
					{#if visible.aspectRatio}
						<label class="metadata-field">
							<span class="metadata-label">{i18n.t('LabelOriginalAspectRatio')}</span>
							<input class="metadata-input" type="text" bind:value={values.aspectRatio} />
						</label>
					{/if}

					{#if visible.video3DFormat}
						<label class="metadata-field">
							<span class="metadata-label">{i18n.t('Label3DFormat')}</span>
							<select class="metadata-select" bind:value={values.video3DFormat}>
								<option value=""></option>
								{#each VIDEO_3D_FORMATS as format (format.value)}
									<option value={format.value}>{format.label}</option>
								{/each}
							</select>
						</label>
					{/if}
				</div>
			{/if}

			{#if visible.displayOrder}
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelDisplayOrder')}</span>
					<select class="metadata-select" bind:value={values.displayOrder}>
						{#each displayOrders as order (order.value)}
							<option value={order.value}>{i18n.t(order.labelKey)}</option>
						{/each}
					</select>
					{#if item.Type === 'Series'}
						<span class="metadata-help">{i18n.t('SeriesDisplayOrderHelp')}</span>
					{/if}
				</label>
			{/if}
		</div>

		{#if visible.specialEpisodeInfo}
			<div class="metadata-field full">
				<h3 class="metadata-label">{i18n.t('HeaderSpecialEpisodeInfo')}</h3>
				<div class="metadata-inline-fields three">
					<label class="metadata-field">
						<span class="metadata-label">{i18n.t('LabelAirsBeforeSeason')}</span>
						<input
							class="metadata-input"
							type="number"
							min="0"
							step="1"
							bind:value={values.airsBeforeSeason}
						/>
					</label>
					<label class="metadata-field">
						<span class="metadata-label">{i18n.t('LabelAirsAfterSeason')}</span>
						<input
							class="metadata-input"
							type="number"
							min="0"
							step="1"
							bind:value={values.airsAfterSeason}
						/>
					</label>
					<label class="metadata-field">
						<span class="metadata-label">{i18n.t('LabelAirsBeforeEpisode')}</span>
						<input
							class="metadata-input"
							type="number"
							min="0"
							step="1"
							bind:value={values.airsBeforeEpisode}
						/>
					</label>
				</div>
			</div>
		{/if}
	</section>

	{#if externalIds.length > 0}
		<section class="metadata-section" aria-labelledby="metadata-external-ids-title">
			<h2 id="metadata-external-ids-title">{i18n.t('HeaderExternalIds')}</h2>
			<div class="metadata-grid">
				{#each externalIds as info (info.Key)}
					<label class="metadata-field">
						<span class="metadata-label">{externalIdLabel(info)}</span>
						<input
							class="metadata-input"
							type="text"
							value={values.externalIds[info.Key ?? ''] ?? ''}
							oninput={(event) => {
								const key = info.Key ?? '';
								values.externalIds = { ...values.externalIds, [key]: event.currentTarget.value };
							}}
						/>
					</label>
				{/each}
			</div>
		</section>
	{/if}

	<section class="metadata-section" aria-labelledby="metadata-genres-title">
		<h2 id="metadata-genres-title">{i18n.t('Genres')}</h2>
		{#if visible.genres}
			<EditableList
				id="genres"
				title={i18n.t('Genres')}
				values={values.genres}
				onChange={(next) => (values.genres = next)}
			/>
		{:else}
			<p class="metadata-empty">{i18n.t('App.MetadataListEmpty')}</p>
		{/if}
	</section>

	<section class="metadata-section" aria-labelledby="metadata-studios-title">
		<h2 id="metadata-studios-title">{i18n.t('Studios')}</h2>
		{#if visible.studios}
			<EditableList
				id="studios"
				title={i18n.t('Studios')}
				values={values.studios}
				onChange={(next) => (values.studios = next)}
			/>
		{:else}
			<p class="metadata-empty">{i18n.t('App.MetadataListEmpty')}</p>
		{/if}
	</section>

	<section class="metadata-section" aria-labelledby="metadata-tags-title">
		<h2 id="metadata-tags-title">{i18n.t('Tags')}</h2>
		<EditableList
			id="tags"
			title={i18n.t('Tags')}
			values={values.tags}
			onChange={(next) => (values.tags = next)}
		/>
	</section>

	{#if visible.people}
		<section class="metadata-section" aria-labelledby="metadata-people-title">
			<div class="metadata-image-group-header">
				<h2 id="metadata-people-title">{i18n.t('People')}</h2>
				<button
					class="metadata-button"
					type="button"
					onclick={() => openPerson(-1)}
					aria-label={i18n.t('App.MetadataAddNamed', [i18n.t('People')])}
				>
					{i18n.t('Add')}
				</button>
			</div>

			{#if people.length > 0}
				<ul class="metadata-people">
					{#each people as person, index (index)}
						<li class="metadata-person">
							<div class="metadata-person-main">
								<span class="metadata-person-name">{person.Name}</span>
								<span class="metadata-person-role">
									{#if person.Role}
										{person.Role}
									{:else if person.Type}
										{i18n.t(person.Type === 'Narrator' ? 'App.MetadataNarrator' : person.Type)}
									{/if}
								</span>
							</div>

							<div class="metadata-person-actions">
								<button
									class="metadata-icon-button"
									type="button"
									aria-label={i18n.t('Edit') + ' ' + (person.Name ?? '')}
									onclick={() => openPerson(index)}
								>
									<svg
										viewBox="0 0 24 24"
										width="18"
										height="18"
										aria-hidden="true"
										focusable="false"
									>
										<path
											d="M4 20h4L19 9l-4-4L4 16v4z"
											fill="none"
											stroke="currentColor"
											stroke-width="1.8"
											stroke-linejoin="round"
										/>
									</svg>
								</button>
								<button
									class="metadata-icon-button danger"
									type="button"
									aria-label={i18n.t('App.MetadataRemoveNamed', [person.Name ?? ''])}
									onclick={() => removePerson(index)}
								>
									<svg
										viewBox="0 0 24 24"
										width="18"
										height="18"
										aria-hidden="true"
										focusable="false"
									>
										<path
											d="M6 6l12 12M18 6L6 18"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
										/>
									</svg>
								</button>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="metadata-empty">{i18n.t('App.MetadataPeopleEmpty')}</p>
			{/if}
		</section>
	{/if}

	{#if visible.metadataSettings}
		<section class="metadata-section" aria-labelledby="metadata-settings-title">
			<h2 id="metadata-settings-title">{i18n.t('HeaderMetadataSettings')}</h2>

			<div class="metadata-grid">
				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelMetadataDownloadLanguage')}</span>
					<select class="metadata-select" bind:value={values.metadataLanguage}>
						<option value=""></option>
						{#each cultures as culture (culture.TwoLetterISOLanguageName)}
							<option value={culture.TwoLetterISOLanguageName}>
								{culture.DisplayName ?? culture.TwoLetterISOLanguageName}
							</option>
						{/each}
					</select>
					<span class="metadata-help">{i18n.t('MessageLeaveEmptyToInherit')}</span>
				</label>

				<label class="metadata-field">
					<span class="metadata-label">{i18n.t('LabelCountry')}</span>
					<select class="metadata-select" bind:value={values.countryCode}>
						<option value=""></option>
						{#each countries as country (country.TwoLetterISORegionName)}
							<option value={country.TwoLetterISORegionName}>
								{country.DisplayName ?? country.TwoLetterISORegionName}
							</option>
						{/each}
					</select>
					<span class="metadata-help">{i18n.t('MessageLeaveEmptyToInherit')}</span>
				</label>
			</div>

			<label class="metadata-checkbox">
				<input type="checkbox" bind:checked={values.lockData} />
				<span>{i18n.t('LabelLockItemToPreventChanges')}</span>
			</label>

			{#if values.lockData}
				<p class="metadata-banner warning">{i18n.t('App.MetadataLockedNotice')}</p>
			{:else}
				<fieldset class="metadata-checkboxes">
					<legend class="metadata-label">{i18n.t('App.MetadataEnabledFields')}</legend>
					{#each enabledFieldOptions as option (option.value)}
						<label class="metadata-checkbox">
							<input
								type="checkbox"
								checked={values.enabledFields.includes(option.value)}
								onchange={(event) => toggleEnabled(option.value, event.currentTarget.checked)}
							/>
							<span>{option.label}</span>
						</label>
					{/each}
				</fieldset>
				<p class="metadata-help">{i18n.t('HeaderEnabledFieldsHelp')}</p>
			{/if}
		</section>
	{/if}
</div>

<PersonDialog
	open={personDialogOpen}
	person={editingIndex >= 0 ? (people[editingIndex] ?? null) : null}
	onSave={savePerson}
	onClose={() => (personDialogOpen = false)}
/>
