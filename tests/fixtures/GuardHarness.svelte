<script lang="ts">
	import ConnectionRequired from '#lib/layout/ConnectionRequired.svelte';
	import type {
		ConnectionAccess,
		ConnectionStore
	} from '#lib/session/connection.svelte.js';

	let { access, store }: { access: ConnectionAccess; store: ConnectionStore } = $props();
</script>

<ConnectionRequired {access} {store}>
	<p data-testid="guarded-content">Contenu protégé</p>
</ConnectionRequired>
