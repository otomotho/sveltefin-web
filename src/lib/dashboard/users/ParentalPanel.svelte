<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		AccessSchedule,
		DynamicDayOfWeek,
		JellyfinApiClient,
		ParentalRating,
		UnratedItem,
		UserDto,
		UserPolicy
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		applyParentalForm,
		groupParentalRatings,
		parentalFormFromPolicy,
		SCHEDULE_DAYS,
		UNRATED_ITEM_OPTIONS,
		type ParentalFormDraft
	} from './index.js';
	import './forms.css';

	let {
		client,
		user
	}: {
		client: JellyfinApiClient | null;
		user: UserDto;
	} = $props();

	const i18n = getI18nStore();
	const basePolicy: UserPolicy = untrack(
		() => user.Policy ?? { AuthenticationProviderId: '', PasswordResetProviderId: '' }
	);

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let ratings = $state.raw<readonly ParentalRating[]>([]);
	let form = $state<ParentalFormDraft | null>(null);
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);
	let saved = $state(false);

	let allowedTagDraft = $state('');
	let blockedTagDraft = $state('');
	let scheduleDay = $state<DynamicDayOfWeek>('Weekday');
	let scheduleStart = $state('8');
	let scheduleEnd = $state('22');
	let scheduleError = $state<string | null>(null);

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const grouped = groupParentalRatings(await client.getParentalRatings());
			ratings = grouped;
			form = { ...parentalFormFromPolicy(basePolicy, grouped) };
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	function setMaxRating(value: string): void {
		if (!form) return;

		form.maxRatingIndex = value === '' ? null : Number(value);
	}

	function toggleUnrated(item: UnratedItem, checked: boolean): void {
		if (!form) return;

		form.blockUnratedItems = checked
			? [...form.blockUnratedItems, item]
			: form.blockUnratedItems.filter((entry) => entry !== item);
	}

	function addTag(kind: 'allowedTags' | 'blockedTags', raw: string): void {
		if (!form) return;

		const value = raw.trim();
		if (value.length === 0 || form[kind].includes(value)) return;

		form[kind] = [...form[kind], value];
	}

	function removeTag(kind: 'allowedTags' | 'blockedTags', tag: string): void {
		if (!form) return;

		form[kind] = form[kind].filter((entry) => entry !== tag);
	}

	function addSchedule(event: Event): void {
		event.preventDefault();
		if (!form) return;

		scheduleError = null;
		const start = Number.parseFloat(scheduleStart);
		const end = Number.parseFloat(scheduleEnd);

		if (
			Number.isNaN(start) ||
			Number.isNaN(end) ||
			start < 0 ||
			end > 24 ||
			start === end
		) {
			scheduleError = i18n.t('App.UsersScheduleInvalid');
			return;
		}

		const schedule: AccessSchedule = {
			DayOfWeek: scheduleDay,
			StartHour: start,
			EndHour: end
		};
		form.accessSchedules = [...form.accessSchedules, schedule];
	}

	function removeSchedule(index: number): void {
		if (!form) return;

		form.accessSchedules = form.accessSchedules.filter((_entry, position) => position !== index);
	}

	function dayLabel(day: DynamicDayOfWeek | undefined): string {
		const key = SCHEDULE_DAYS.find((entry) => entry.value === day)?.labelKey ?? 'Sunday';
		return i18n.t(key);
	}

	function hourLabel(hours: number | undefined): string {
		const totalMinutes = Math.round((hours ?? 0) * 60);
		const date = new Date(2000, 0, 1, Math.floor(totalMinutes / 60), totalMinutes % 60);
		return new Intl.DateTimeFormat(i18n.locale, {
			hour: '2-digit',
			minute: '2-digit'
		}).format(date);
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		errorMessage = null;
		saved = false;

		if (!client || !user.Id || !form) {
			errorMessage = i18n.t('App.UsersSaveError');
			return;
		}

		busy = true;
		try {
			await client.updateUserPolicy(user.Id, applyParentalForm(basePolicy, form, ratings));
			saved = true;
		} catch {
			errorMessage = i18n.t('App.UsersSaveError');
		} finally {
			busy = false;
		}
	}
</script>

{#if status === 'loading'}
	<Loading variant="text" rows={5} />
{:else if status === 'error'}
	<ErrorState
		headingLevel={2}
		title={i18n.t('TabParentalControl')}
		message={i18n.t('App.UsersFormLoadError')}
		onRetry={() => load()}
	/>
{:else if form}
	<div class="uf-panel" data-testid="user-parental-panel">
		{#if saved}
			<p class="uf-notice" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if errorMessage}
			<p class="uf-error" role="alert">{errorMessage}</p>
		{/if}

		<form class="uf-form" onsubmit={save}>
			<div class="uf-field">
				<label class="uf-label" for="max-rating">{i18n.t('LabelMaxParentalRating')}</label>
				<select
					id="max-rating"
					class="uf-select"
					value={form.maxRatingIndex ?? ''}
					onchange={(event) => setMaxRating(event.currentTarget.value)}
				>
					<option value="">{i18n.t('None')}</option>
					{#each ratings as rating, index (index)}
						{#if rating.RatingScore != null}
							<option value={String(index)}>{rating.Name}</option>
						{/if}
					{/each}
				</select>
				<p class="uf-help">{i18n.t('MaxParentalRatingHelp')}</p>
			</div>

			<section class="uf-section" aria-labelledby="unrated-title">
				<h2 class="uf-section-title" id="unrated-title">
					{i18n.t('HeaderBlockItemsWithNoRating')}
				</h2>
				<ul class="uf-check-list">
					{#each UNRATED_ITEM_OPTIONS as option (option.value)}
						<li>
							<label class="uf-check">
								<input
									type="checkbox"
									checked={form.blockUnratedItems.includes(option.value)}
									onchange={(event) => toggleUnrated(option.value, event.currentTarget.checked)}
								/>
								<span>{i18n.t(option.labelKey)}</span>
							</label>
						</li>
					{/each}
				</ul>
			</section>

			<section class="uf-section" aria-labelledby="allowed-tags-title">
				<h2 class="uf-section-title" id="allowed-tags-title">
					{i18n.t('LabelAllowContentWithTags')}
				</h2>
				<p class="uf-help">{i18n.t('AllowContentWithTagsHelp')}</p>

				<div class="tag-row">
					<label class="uf-label uf-visually-hidden" for="allowed-tag">
						{i18n.t('LabelTag')}
					</label>
					<input
						id="allowed-tag"
						class="uf-input"
						type="text"
						bind:value={allowedTagDraft}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								addTag('allowedTags', allowedTagDraft);
								allowedTagDraft = '';
							}
						}}
					/>
					<button
						type="button"
						class="uf-button"
						onclick={() => {
							addTag('allowedTags', allowedTagDraft);
							allowedTagDraft = '';
						}}
					>
						{i18n.t('Add')}
					</button>
				</div>

				{#if form.allowedTags.length === 0}
					<p class="uf-help">{i18n.t('App.UsersNoTags')}</p>
				{:else}
					<ul class="tag-list">
						{#each form.allowedTags as tag (tag)}
							<li>
								<span>{tag}</span>
								<button
									type="button"
									class="tag-remove"
									aria-label={i18n.t('Delete')}
									onclick={() => removeTag('allowedTags', tag)}
								>
										{i18n.t('Delete')}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="uf-section" aria-labelledby="blocked-tags-title">
				<h2 class="uf-section-title" id="blocked-tags-title">
					{i18n.t('LabelBlockContentWithTags')}
				</h2>
				<p class="uf-help">{i18n.t('BlockContentWithTagsHelp')}</p>

				<div class="tag-row">
					<label class="uf-label uf-visually-hidden" for="blocked-tag">
						{i18n.t('LabelTag')}
					</label>
					<input
						id="blocked-tag"
						class="uf-input"
						type="text"
						bind:value={blockedTagDraft}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								addTag('blockedTags', blockedTagDraft);
								blockedTagDraft = '';
							}
						}}
					/>
					<button
						type="button"
						class="uf-button"
						onclick={() => {
							addTag('blockedTags', blockedTagDraft);
							blockedTagDraft = '';
						}}
					>
						{i18n.t('Add')}
					</button>
				</div>

				{#if form.blockedTags.length === 0}
					<p class="uf-help">{i18n.t('App.UsersNoTags')}</p>
				{:else}
					<ul class="tag-list">
						{#each form.blockedTags as tag (tag)}
							<li>
								<span>{tag}</span>
								<button
									type="button"
									class="tag-remove"
									aria-label={i18n.t('Delete')}
									onclick={() => removeTag('blockedTags', tag)}
								>
									{i18n.t('Delete')}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			{#if !user.Policy?.IsAdministrator}
				<section class="uf-section" aria-labelledby="schedules-title">
					<h2 class="uf-section-title" id="schedules-title">
						{i18n.t('HeaderAccessSchedule')}
					</h2>
					<p class="uf-help">{i18n.t('HeaderAccessScheduleHelp')}</p>

					{#if form.accessSchedules.length === 0}
						<p class="uf-help">{i18n.t('App.UsersNoSchedules')}</p>
					{:else}
						<ul class="schedule-list">
							{#each form.accessSchedules as schedule, index (index)}
								<li>
									<span class="schedule-text">
										{dayLabel(schedule.DayOfWeek)} · {hourLabel(schedule.StartHour)} –
										{hourLabel(schedule.EndHour)}
									</span>
									<button
										type="button"
										class="uf-button"
										onclick={() => removeSchedule(index)}
									>
										{i18n.t('Delete')}
									</button>
								</li>
							{/each}
						</ul>
					{/if}

					<div class="schedule-form">
						<div class="uf-field">
							<label class="uf-label" for="schedule-day">{i18n.t('App.UsersScheduleDay')}</label>
							<select
								id="schedule-day"
								class="uf-select"
								bind:value={scheduleDay}
							>
								{#each SCHEDULE_DAYS as day (day.value)}
									<option value={day.value}>{i18n.t(day.labelKey)}</option>
								{/each}
							</select>
						</div>
						<div class="uf-field">
							<label class="uf-label" for="schedule-start">
								{i18n.t('App.UsersScheduleStart')}
							</label>
							<input
								id="schedule-start"
								class="uf-input"
								type="number"
								min="0"
								max="24"
								step="0.25"
								bind:value={scheduleStart}
							/>
						</div>
						<div class="uf-field">
							<label class="uf-label" for="schedule-end">{i18n.t('App.UsersScheduleEnd')}</label>
							<input
								id="schedule-end"
								class="uf-input"
								type="number"
								min="0"
								max="24"
								step="0.25"
								bind:value={scheduleEnd}
							/>
						</div>
						<div class="uf-field">
							<button type="button" class="uf-button" onclick={addSchedule}>
								{i18n.t('Add')}
							</button>
						</div>
					</div>
					{#if scheduleError}
						<p class="uf-error" role="alert">{scheduleError}</p>
					{/if}
				</section>
			{/if}

			<div class="uf-actions">
				<button type="submit" class="uf-button primary" disabled={busy}>
					{i18n.t('Save')}
				</button>
			</div>
		</form>
	</div>
{/if}

<style>
	.tag-row {
		display: flex;
		gap: var(--space-8);
		align-items: center;
	}

	.tag-list,
	.schedule-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tag-list li,
	.schedule-list li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
	}

	.tag-list span,
	.schedule-text {
		overflow-wrap: anywhere;
	}

	.tag-remove {
		min-height: var(--control-min);
		padding: 0 var(--space-8);
		border: 0;
		background: none;
		color: var(--color-danger);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.schedule-form {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: var(--space-12);
		align-items: end;
	}
</style>
