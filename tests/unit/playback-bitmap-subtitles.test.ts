import { describe, expect, it } from 'bun:test';

import {
	createPgsRenderer,
	type LibbitsubModule,
	type LibbitsubRendererOptions,
	type PgsRendererOptions
} from '../../src/lib/playback/bitmap-subtitles.js';

interface FakeInstance {
	readonly options: LibbitsubRendererOptions;
	timeOffset?: number;
	disposed: boolean;
	displaySettings: Array<{ aspectMode?: string }>;
	setDisplaySettings?(settings: { aspectMode?: string }): void;
	dispose(): void;
}

function fakeLibbitsub() {
	const instances: FakeInstance[] = [];

	class FakePgsRenderer implements FakeInstance {
		readonly options: LibbitsubRendererOptions;
		timeOffset = 0;
		disposed = false;
		displaySettings: Array<{ aspectMode?: string }> = [];

		constructor(options: LibbitsubRendererOptions) {
			this.options = options;
			instances.push(this);
		}

		setDisplaySettings(settings: { aspectMode?: string }): void {
			this.displaySettings.push(settings);
		}

		dispose(): void {
			this.disposed = true;
		}
	}

	const module = { PgsRenderer: FakePgsRenderer } as unknown as LibbitsubModule;
	return { module, instances };
}

function options(overrides: Partial<PgsRendererOptions> = {}): PgsRendererOptions {
	return {
		video: document.createElement('video'),
		subUrl: 'http://jellyfin.test/Videos/movie-1/ms-1/Subtitles/4/Stream.sup?ApiKey=secret',
		timeOffset: -0.5,
		...overrides
	};
}

describe('rendu PGS via libbitsub', () => {
	it('instancie PgsRenderer avec le flux externe et les options de la référence', async () => {
		const { module, instances } = fakeLibbitsub();

		const result = await createPgsRenderer(options(), async () => module);

		expect(result.error).toBeUndefined();
		expect(result.handle).not.toBeNull();
		expect(instances).toHaveLength(1);

		const passed = instances[0].options;
		expect(passed.video).toBeInstanceOf(HTMLVideoElement);
		expect(passed.subUrl).toBe(options().subUrl);
		expect(passed.timeOffset).toBe(-0.5);
		expect(passed.streamingLoad).toBe(true);
		expect(passed.rangeRequests).toBe(true);
		expect(passed.prefetchWindow).toEqual({ before: 1, after: 2 });
		expect(passed.displaySettings).toEqual({ aspectMode: 'stretch' });
	});

	it('transmet le décalage, le mode d’aspect et libère l’instance', async () => {
		const { module, instances } = fakeLibbitsub();

		const result = await createPgsRenderer(
			options({ aspectMode: 'contain' }),
			async () => module
		);

		expect(instances[0].options.displaySettings).toEqual({ aspectMode: 'contain' });
		result.handle?.setTimeOffset(1.5);
		expect(instances[0].timeOffset).toBe(1.5);

		result.handle?.setAspectMode('cover');
		expect(instances[0].displaySettings).toEqual([{ aspectMode: 'cover' }]);

		result.handle?.dispose();
		result.handle?.dispose();
		expect(instances[0].disposed).toBe(true);
	});

	it('ne lève pas quand libbitsub est indisponible', async () => {
		const result = await createPgsRenderer(options(), async () => {
			throw new Error('libbitsub introuvable');
		});

		expect(result.handle).toBeNull();
		expect(result.error).toBeInstanceOf(Error);
	});
});
