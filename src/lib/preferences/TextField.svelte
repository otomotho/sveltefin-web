<script lang="ts">
	let {
		id,
		label,
		value,
		onChange,
		help,
		multiline = false,
		mono = false,
		type = 'text'
	}: {
		id: string;
		label: string;
		value: string;
		onChange: (value: string) => void;
		help?: string;
		multiline?: boolean;
		mono?: boolean;
		type?: 'text' | 'color';
	} = $props();

	const helpId = $derived(help ? `${id}-help` : undefined);
</script>

<div class="pref-field">
	<label class="pref-label" for={id}>{label}</label>
	{#if multiline}
		<textarea
			{id}
			class="pref-input pref-textarea"
			class:pref-mono={mono}
			rows="6"
			aria-describedby={helpId}
			{value}
			oninput={(event) => onChange(event.currentTarget.value)}
		></textarea>
	{:else}
		<input
			{id}
			class="pref-input"
			class:pref-mono={mono}
			{type}
			aria-describedby={helpId}
			{value}
			oninput={(event) => onChange(event.currentTarget.value)}
		/>
	{/if}
	{#if help}
		<p class="pref-help" id={helpId}>{help}</p>
	{/if}
</div>
