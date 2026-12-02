<script lang="ts">
	import { prefs, type PrefsStore } from '#lib/prefs/index.js';

	let { store }: { store: PrefsStore } = $props();

	const songs = $derived(store.get(prefs.themeSongs));
	const sections = $derived([0, 1, 2].map((index) => store.get(prefs.homeSection(index))));
</script>

<span data-testid="songs">{String(songs)}</span>
<span data-testid="sections">{sections.join(',')}</span>
