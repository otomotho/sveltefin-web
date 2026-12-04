<script lang="ts">
	let {
		id,
		label,
		value,
		onChange,
		help,
		min,
		max,
		step = 1,
		disabled = false
	}: {
		id: string;
		label: string;
		value: number;
		onChange: (value: number) => void;
		help?: string;
		min?: number;
		max?: number;
		step?: number;
		disabled?: boolean;
	} = $props();

	const helpId = $derived(help ? `${id}-help` : undefined);
</script>

<div class="pref-field">
	<label class="pref-label" for={id}>{label}</label>
	<input
		{id}
		class="pref-input"
		type="number"
		inputmode="numeric"
		{value}
		{min}
		{max}
		{step}
		{disabled}
		required
		aria-describedby={helpId}
		oninput={(event) => onChange(event.currentTarget.valueAsNumber)}
	/>
	{#if help}
		<p class="pref-help" id={helpId}>{help}</p>
	{/if}
</div>
