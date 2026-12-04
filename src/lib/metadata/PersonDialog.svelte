<script lang="ts">
	import type { BaseItemPerson, PersonKind } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import MetadataDialog from './MetadataDialog.svelte';
	import { PERSON_KINDS } from './model.js';

	let {
		open,
		person,
		onSave,
		onClose
	}: {
		open: boolean;
		person: BaseItemPerson | null;
		onSave: (person: BaseItemPerson) => void;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let name = $state('');
	let type = $state<string>('Actor');
	let role = $state('');
	let error = $state<string | null>(null);

	// Réamorce le formulaire à chaque ouverture (personne existante ou nouvelle).
	$effect(() => {
		if (!open) return;

		name = person?.Name ?? '';
		type = person?.Type ?? 'Actor';
		role = person?.Role ?? '';
		error = null;
	});

	const roleVisible = $derived(type === 'Actor' || type === 'GuestStar');

	function submit(event: SubmitEvent): void {
		event.preventDefault();

		if (name.trim().length === 0) {
			error = i18n.t('App.MetadataNameRequired');
			return;
		}

		onSave({
			...person,
			Name: name.trim(),
			Type: type as PersonKind,
			Role: roleVisible && role.trim().length > 0 ? role.trim() : null
		});
	}
</script>

<MetadataDialog {open} title={i18n.t('Edit')} {onClose}>
	<form class="metadata-grid" onsubmit={submit} data-testid="person-form">
		<label class="metadata-field full">
			<span class="metadata-label">{i18n.t('LabelName')}</span>
			<input class="metadata-input" type="text" bind:value={name} required />
		</label>

		{#if error}
			<p class="metadata-error" role="alert">{error}</p>
		{/if}

		<label class="metadata-field">
			<span class="metadata-label">{i18n.t('LabelType')}</span>
			<select class="metadata-select" bind:value={type}>
				{#each PERSON_KINDS as kind (kind)}
					<option value={kind}>
						{i18n.t(kind === 'Narrator' ? 'App.MetadataNarrator' : kind)}
					</option>
				{/each}
			</select>
		</label>

		{#if roleVisible}
			<label class="metadata-field">
				<span class="metadata-label">{i18n.t('LabelPersonRole')}</span>
				<input class="metadata-input" type="text" bind:value={role} />
				<span class="metadata-help">{i18n.t('LabelPersonRoleHelp')}</span>
			</label>
		{/if}

		<div class="metadata-dialog-footer">
			<button class="metadata-button" type="button" onclick={onClose}>
				{i18n.t('ButtonCancel')}
			</button>
			<button class="metadata-button primary" type="submit">{i18n.t('Save')}</button>
		</div>
	</form>
</MetadataDialog>
