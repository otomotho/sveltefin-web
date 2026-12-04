<script lang="ts">
	interface Option {
		readonly value: string;
		readonly label: string;
	}

	let {
		id,
		label,
		value,
		options,
		onChange,
		help,
		disabled = false
	}: {
		id: string;
		label: string;
		value: string;
		options: readonly Option[];
		onChange: (value: string) => void;
		help?: string;
		disabled?: boolean;
	} = $props();

	const helpId = $derived(help ? `${id}-help` : undefined);
</script>

<div class="pref-field">
	<label class="pref-label" for={id}>{label}</label>
	<select
		{id}
		class="pref-select"
		{disabled}
		aria-describedby={helpId}
		{value}
		onchange={(event) => onChange(event.currentTarget.value)}
	>
		{#each options as option (option.value)}
			<option value={option.value}>{option.label}</option>
		{/each}
	</select>
	{#if help}
		<p class="pref-help" id={helpId}>{help}</p>
	{/if}
</div>
