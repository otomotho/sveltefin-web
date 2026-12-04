<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		id,
		title,
		values,
		onChange
	}: {
		id: string;
		title: string;
		values: string[];
		onChange: (values: string[]) => void;
	} = $props();

	const i18n = getI18nStore();
	let draft = $state('');

	function add(): void {
		const value = draft.trim();
		if (value.length === 0) return;

		const next = [...values.filter((entry) => entry !== value), value];
		next.sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
		onChange(next);
		draft = '';
	}

	function remove(value: string): void {
		onChange(values.filter((entry) => entry !== value));
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter') {
			event.preventDefault();
			add();
		}
	}
</script>

<div class="metadata-field full" data-list={id}>
	{#if values.length > 0}
		<ul class="metadata-chips" aria-label={title}>
			{#each values as value (value)}
				<li class="metadata-chip">
					<span>{value}</span>
					<button
						class="metadata-icon-button danger"
						type="button"
						aria-label={i18n.t('App.MetadataRemoveNamed', [value])}
						onclick={() => remove(value)}
					>
						<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
							<path
								d="M6 6l12 12M18 6L6 18"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
							/>
						</svg>
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="metadata-empty">{i18n.t('App.MetadataListEmpty')}</p>
	{/if}

	<div class="metadata-inline-add">
		<label class="visually-hidden" for={`${id}-input`}>
			{i18n.t('App.MetadataAddNamed', [title])}
		</label>
		<input
			id={`${id}-input`}
			class="metadata-input"
			type="text"
			bind:value={draft}
			placeholder={i18n.t('App.MetadataAddValueLabel')}
			onkeydown={onKeydown}
		/>
		<button class="metadata-button" type="button" onclick={add}>
			{i18n.t('Add')}
		</button>
	</div>
</div>
