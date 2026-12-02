<script lang="ts">
	let { label = 'témoin' }: { label?: string } = $props();
</script>

<p class="witness">{label}</p>

<style>
	.witness {
		font-weight: 700;
	}
</style>
