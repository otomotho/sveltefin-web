<script lang="ts">
	/*
	 * Bouton icône seule (issue 263).
	 *
	 * Enveloppe de `Button` où `label` est **obligatoire** : c'est la seule
	 * différence, et elle est le point du composant. Un bouton sans texte doit
	 * annoncer son action (« Lire le film », « Fermer »), pas son apparence.
	 * Le libellé n'est pas affiché — il devient le nom accessible.
	 */
	import Button from './Button.svelte';
	import type { IconName } from './icons.js';

	type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

	let {
		name,
		label,
		variant = 'ghost',
		disabled = false,
		loading = false,
		...rest
	}: {
		name: IconName;
		label: string;
		variant?: Variant;
		disabled?: boolean;
		loading?: boolean;
	} & Record<string, unknown> = $props();
</script>

<Button {...rest} {variant} icon={name} iconOnly {label} {disabled} {loading} />
