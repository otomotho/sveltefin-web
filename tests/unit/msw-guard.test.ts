import { describe, expect, it } from 'bun:test';
import { JELLYFIN_ORIGIN, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const UNHANDLED = /MSW|not handled|Cannot bypass|unhandled/i;

describe('garde « pas de réseau »', () => {
	it('échoue un appel Jellyfin non déclaré au lieu de le laisser partir', async () => {
		const request = fetch(`${JELLYFIN_ORIGIN}/System/Info`);

		await expect(request).rejects.toThrow(UNHANDLED);
	});

	it('échoue aussi un appel vers un hôte externe non déclaré', async () => {
		const request = fetch('https://example.com/not-declared');

		await expect(request).rejects.toThrow(UNHANDLED);
	});
});
