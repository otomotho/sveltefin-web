<script lang="ts">
	let {
		id,
		label,
		checked,
		onChange,
		help,
		disabled = false
	}: {
		id: string;
		label: string;
		checked: boolean;
		onChange: (checked: boolean) => void;
		help?: string;
		disabled?: boolean;
	} = $props();

	const helpId = $derived(help ? `${id}-help` : undefined);
</script>

<div class="pref-field">
	<label class="pref-check">
		<input
			{id}
			type="checkbox"
			{checked}
			{disabled}
			aria-describedby={helpId}
			onchange={(event) => onChange(event.currentTarget.checked)}
		/>
		<span>{label}</span>
	</label>
	{#if help}
		<p class="pref-help" id={helpId}>{help}</p>
	{/if}
</div>
