<script lang="ts">
	import { getI18nStore } from '#lib/i18n/index.js';

	const i18n = getI18nStore();
</script>

<p data-testid="message">{i18n.t('Known')}</p>
<p data-testid="direction">{i18n.direction}</p>
