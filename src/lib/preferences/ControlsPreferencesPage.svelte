<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { detectLayoutMode } from '#lib/layout/detect.js';
	import { createPrefsStore, prefs } from '#lib/prefs/index.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import CheckboxField from './CheckboxField.svelte';
	import './preferences.css';

	let { resolution }: { resolution: MatchedResolution } = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();
	const store = untrack(() => {
		const query = resolution.query.userId;
		const userId =
			typeof query === 'string' && query.length > 0 ? query : (session.currentUser?.id ?? null);
		return createPrefsStore({ storage: defaultStorage(), userId });
	});

	let gamepad = $state(false);
	let smoothScroll = $state(false);
	let isTv = $state(false);
	let saved = $state(false);

	function defaultStorage(): Storage | null {
		try {
			return typeof localStorage === 'undefined' ? null : localStorage;
		} catch {
			return null;
		}
	}

	onMount(() => {
		gamepad = store.get(prefs.gamepad);
		smoothScroll = store.get(prefs.smoothScroll);
		isTv = detectLayoutMode(window.innerWidth, navigator.userAgent) === 'tv';
	});

	function save(): void {
		store.set(prefs.gamepad, gamepad);
		store.set(prefs.smoothScroll, smoothScroll);
		saved = true;
	}
</script>

<div class="preferences-page" data-testid="controls-preferences-page">
	<h1 class="pref-title">{i18n.t('Controls')}</h1>

	{#if saved}<p class="pref-notice" role="status">{i18n.t('SettingsSaved')}</p>{/if}

	<form
		class="pref-form"
		onsubmit={(event) => {
			event.preventDefault();
			save();
		}}
	>
		<section class="pref-section">
			<h2 class="pref-section-title">{i18n.t('Controls')}</h2>
			<CheckboxField
				id="pref-gamepad"
				label={i18n.t('LabelEnableGamepad')}
				checked={gamepad}
				help={`${i18n.t('EnableGamepadHelp')} ${i18n.t('LabelPleaseRestart')}`}
				onChange={(checked) => (gamepad = checked)}
			/>
			{#if isTv}
				<CheckboxField
					id="pref-smooth-scroll"
					label={i18n.t('EnableSmoothScroll')}
					checked={smoothScroll}
					onChange={(checked) => (smoothScroll = checked)}
				/>
			{/if}
		</section>

		<div class="pref-actions">
			<button class="pref-button primary" type="submit">{i18n.t('Save')}</button>
		</div>
	</form>
</div>
