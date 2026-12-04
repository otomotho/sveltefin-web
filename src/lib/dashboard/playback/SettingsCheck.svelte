<script lang="ts">
	let {
		id,
		label,
		help = undefined,
		checked,
		disabled = false,
		onchange
	}: {
		id: string;
		label: string;
		help?: string | undefined;
		checked: boolean;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	} = $props();
</script>

<div class="pb-field">
	<label class="pb-check">
		<input
			{id}
			type="checkbox"
			{checked}
			{disabled}
			aria-describedby={help ? `${id}-help` : undefined}
			onchange={(event) => onchange(event.currentTarget.checked)}
		/>
		<span>{label}</span>
	</label>
	{#if help}
		<p class="pb-help" id={`${id}-help`}>{help}</p>
	{/if}
</div>
