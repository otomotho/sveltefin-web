<script lang="ts">
	let {
		id,
		label,
		help = undefined,
		value,
		type = 'text',
		min = undefined,
		max = undefined,
		step = undefined,
		inputmode = undefined,
		disabled = false,
		error = undefined,
		onvalue
	}: {
		id: string;
		label: string;
		help?: string | undefined;
		value: string;
		type?: 'text' | 'number' | 'password';
		min?: number | undefined;
		max?: number | undefined;
		step?: number | undefined;
		inputmode?: 'numeric' | 'decimal' | undefined;
		disabled?: boolean;
		error?: string | undefined;
		onvalue: (value: string) => void;
	} = $props();

	const describedBy = $derived(
		[help ? `${id}-help` : undefined, error ? `${id}-error` : undefined]
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<div class="pb-field">
	<label class="pb-label" for={id}>{label}</label>
	<input
		class="pb-input"
		{id}
		{type}
		{min}
		{max}
		{step}
		{inputmode}
		{disabled}
		{value}
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={describedBy}
		oninput={(event) => onvalue(event.currentTarget.value)}
	/>
	{#if help}
		<p class="pb-help" id={`${id}-help`}>{help}</p>
	{/if}
	{#if error}
		<p class="pb-error" id={`${id}-error`}>{error}</p>
	{/if}
</div>
