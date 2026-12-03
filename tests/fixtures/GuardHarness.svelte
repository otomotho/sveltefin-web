<script lang="ts">
	import ConnectionRequired from '#lib/layout/ConnectionRequired.svelte';
	import type { ConnectionAccess, ConnectionStore } from '#lib/session/connection.svelte.js';

	let {
		access,
		store,
		redirectTo
	}: {
		access: ConnectionAccess;
		store: ConnectionStore;
		redirectTo?: string;
	} = $props();
</script>

<ConnectionRequired {access} {store} {redirectTo}>
	<p data-testid="guarded-content">Contenu protégé</p>
</ConnectionRequired>
