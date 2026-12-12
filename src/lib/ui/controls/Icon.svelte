<script lang="ts">
	/*
	 * Icône d'interface (issue 263).
	 *
	 * Décorative par défaut : `aria-hidden` — le libellé du contrôle porte le
	 * sens. Une icône seule porte son nom par `label`, ou par l'`aria-label`
	 * du bouton qui l'entoure ; ne jamais laisser une icône cliquable sans nom
	 * accessible (HIG accessibility.md, « Describe your interface »).
	 */
	import { ICONS, type IconName } from './icons.js';

	let {
		name,
		size = 20,
		label
	}: {
		name: IconName;
		size?: number;
		label?: string;
	} = $props();

	const icon = $derived(ICONS[name] as { d: string; filled?: boolean; extra?: readonly string[] });
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	focusable="false"
>
	<path
		d={icon.d}
		fill={icon.filled ? 'currentColor' : 'none'}
		stroke={icon.filled ? 'none' : 'currentColor'}
		stroke-width={icon.filled ? undefined : 2}
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	{#each icon.extra ?? [] as extraPath (extraPath)}
		<path
			d={extraPath}
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	{/each}
</svg>

<style>
	.icon {
		display: block;
		flex: none;
	}
</style>
