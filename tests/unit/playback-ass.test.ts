import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
	createAssRenderer,
	type AssRendererOptions,
	type LibassModule
} from '../../src/lib/playback/ass.js';
import {
	createLibassWorkerUrl,
	libassWorkerSource,
	releaseLibassWorkerUrl
} from '../../src/lib/playback/libass-worker.js';

const ASS = readFileSync(
	fileURLToPath(new URL('../fixtures/subtitles/harbor-lights.fr.ass', import.meta.url)),
	'utf8'
);

interface FakeInstance {
	readonly options: Record<string, unknown>;
	timeOffset: number;
	disposed: boolean;
	dispose(): void;
}

function fakeLibass() {
	const instances: FakeInstance[] = [];

	class FakeSubtitlesOctopus implements FakeInstance {
		readonly options: Record<string, unknown>;
		timeOffset = 0;
		disposed = false;

		constructor(options: Record<string, unknown>) {
			this.options = options;
			instances.push(this);
		}

		dispose(): void {
			this.disposed = true;
		}
	}

	const module = { default: FakeSubtitlesOctopus } as unknown as LibassModule;

	return { module, instances };
}

function video(): HTMLVideoElement {
	const element = document.createElement('video');
	Object.defineProperty(element, 'currentTime', { value: 0, writable: true });
	return element;
}

function options(overrides: Partial<AssRendererOptions> = {}): AssRendererOptions {
	return {
		video: video(),
		content: ASS,
		fonts: ['http://jellyfin.test/Items/font-1/File', 'http://jellyfin.test/Items/font-2/File'],
		workerUrl: 'http://127.0.0.1:4173/web/libass/subtitles-octopus-worker.js',
		legacyWorkerUrl:
			'http://127.0.0.1:4173/web/libass/subtitles-octopus-worker-legacy.js',
		timeOffset: -1.5,
		targetFps: 24,
		...overrides
	};
}

describe('rendu ASS via libass-wasm', () => {
	it('appelle libass avec les octets ASS, les polices et les options de la référence', async () => {
		const { module, instances } = fakeLibass();

		const result = await createAssRenderer(options(), async () => module);

		expect(result.error).toBeUndefined();
		expect(result.handle).not.toBeNull();
		expect(instances).toHaveLength(1);

		const passed = instances[0].options;
		expect(passed.subContent).toBe(ASS);
		expect(passed.video).toBeInstanceOf(HTMLVideoElement);
		expect(passed.fonts).toEqual(options().fonts);
		expect(passed.workerUrl).toBe(options().workerUrl);
		expect(passed.legacyWorkerUrl).toBe(options().legacyWorkerUrl);
		expect(passed.timeOffset).toBe(-1.5);
		expect(passed.targetFps).toBe(24);
		expect(passed.renderMode).toBe('wasm-blend');
		expect(passed.dropAllAnimations).toBe(false);
		expect(passed.libassMemoryLimit).toBe(40);
		expect(passed.libassGlyphLimit).toBe(40);
		expect(passed.prescaleFactor).toBe(0.8);
		expect(passed.prescaleHeightLimit).toBe(1080);
		expect(passed.maxRenderHeight).toBe(2160);
		expect(passed.resizeVariation).toBe(0.2);
		expect(passed.renderAhead).toBe(90);
	});

	it('expose le décalage et la libération de l’instance', async () => {
		const { module, instances } = fakeLibass();

		const result = await createAssRenderer(options(), async () => module);

		result.handle?.setTimeOffset?.(2.5);
		expect(instances[0].timeOffset).toBe(2.5);

		result.handle?.dispose();
		expect(instances[0].disposed).toBe(true);
	});

	it('replie sur les cues ASS quand libass est indisponible', async () => {
		const result = await createAssRenderer(options(), async () => {
			throw new Error('libass introuvable');
		});

		expect(result.handle).toBeNull();
		expect(result.error).toBeInstanceOf(Error);
		expect(result.fallbackCues?.map((cue) => cue.text)).toEqual([
			'Bienvenue à Harbor Lights',
			'Deuxième réplique\nsur deux lignes.'
		]);
	});

	it('replie proprement quand le constructeur libass échoue', async () => {
		const module = {
			default: class {
				constructor() {
					throw new Error('wasm refusé');
				}
			}
		} as unknown as LibassModule;

		const result = await createAssRenderer(options(), async () => module);

		expect(result.handle).toBeNull();
		expect(result.error).toBeInstanceOf(Error);
		expect(result.fallbackCues).toHaveLength(2);
	});
});


describe('worker libass servi par Jellyfin', () => {
	it('construit un wrapper qui charge le worker .txt et fournit le wasm', () => {
		const source = libassWorkerSource(
			'/web/libass/subtitles-octopus-worker.js.txt',
			'/web/libass/subtitles-octopus-worker.wasm.txt'
		);

		expect(source).toContain('/web/libass/subtitles-octopus-worker.js.txt');
		expect(source).toContain('/web/libass/subtitles-octopus-worker.wasm.txt');
		expect(source).toContain('wasmBinary');
		expect(source).toContain('importScripts');
		expect(source).toContain("credentials: 'same-origin'");
	});

	it('crée et libère une URL blob quand le runtime le permet', () => {
		const url = createLibassWorkerUrl('/web/worker.txt', '/web/worker.wasm.txt');
		if (url === null) {
			// Runtime sans Blob/URL.createObjectURL : le repli texte reste possible.
			expect(url).toBeNull();
			return;
		}

		expect(url.startsWith('blob:')).toBe(true);
		releaseLibassWorkerUrl(url);
	});
});
