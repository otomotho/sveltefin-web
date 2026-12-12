<script lang="ts">
	import ConnectionRequired from '#lib/layout/ConnectionRequired.svelte';
	import type { ConnectionAccess, ConnectionStore } from '#lib/session/connection.svelte.js';

	let {
		access,
		store,
		redirectTo,
		onRetry
	}: {
		access: ConnectionAccess;
		store: ConnectionStore;
		redirectTo?: string;
		onRetry?: () => void | Promise<void>;
	} = $props();
</script>

<ConnectionRequired {access} {store} {redirectTo} {onRetry}>
	<p data-testid="guarded-content">Contenu protégé</p>
</ConnectionRequired>
