<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		id,
		label,
		help = undefined,
		value,
		options,
		disabled = false,
		error = undefined,
		onvalue
	}: {
		id: string;
		label: string;
		help?: string | undefined;
		value: string | number;
		options: readonly { value: string | number; labelKey?: string; label?: string }[];
		disabled?: boolean;
		error?: string | undefined;
		onvalue: (value: string) => void;
	} = $props();

	const i18n = getI18nStore();
	const describedBy = $derived(
		[help ? `${id}-help` : undefined, error ? `${id}-error` : undefined]
			.filter(Boolean)
			.join(' ') || undefined
	);

	function labelOf(option: { labelKey?: string; label?: string }): string {
		return option.labelKey ? i18n.t(option.labelKey) : (option.label ?? '');
	}
</script>

<div class="pb-field">
	<label class="pb-label" for={id}>{label}</label>
	<select
		class="pb-select"
		{id}
		{disabled}
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={describedBy}
		onchange={(event) => onvalue(event.currentTarget.value)}
	>
		{#each options as option (option.value)}
			<option value={option.value} selected={String(option.value) === String(value)}>
				{labelOf(option)}
			</option>
		{/each}
	</select>
	{#if help}
		<p class="pb-help" id={`${id}-help`}>{help}</p>
	{/if}
	{#if error}
		<p class="pb-error" id={`${id}-error`}>{error}</p>
	{/if}
</div>
