import { describe, expect, it } from 'bun:test';

import base from '../../playwright.config';
import matrix from '../../playwright.matrix.config';

/**
 * Garde de portée des drapeaux de lancement (#226).
 *
 * Playwright transmet `launchOptions.args` à tous les moteurs : un drapeau Chromium
 * posé sur `use` racine part aussi vers WebKit, qui le rejette
 * (`Cannot parse arguments: Unknown option --autoplay-policy=…`) et fait échouer
 * toute la matrice. Ces assertions figent la règle : les drapeaux sont propres au
 * moteur qui les comprend.
 */

type LaunchOptions = { args?: string[]; firefoxUserPrefs?: Record<string, unknown> };
type ProjectLike = { name: string; use?: { launchOptions?: LaunchOptions } };
type ConfigLike = { use?: { launchOptions?: LaunchOptions }; projects?: ProjectLike[] };

const AUTOPLAY_FLAG = '--autoplay-policy=no-user-gesture-required';

const baseConfig = base as unknown as ConfigLike;
const matrixConfig = matrix as unknown as ConfigLike;

function projectOf(config: ConfigLike, name: string): ProjectLike {
	const project = (config.projects ?? []).find((candidate) => candidate.name === name);
	if (!project) throw new Error(`projet « ${name} » absent`);
	return project;
}

/** Options réellement appliquées : le projet remplace celles de `use` racine. */
function effectiveLaunchOptions(config: ConfigLike, project: ProjectLike): LaunchOptions {
	return project.use?.launchOptions ?? config.use?.launchOptions ?? {};
}

describe('playwright.config.ts', () => {
	it('ne pose aucun drapeau de lancement sur use racine', () => {
		expect(baseConfig.use?.launchOptions).toBeUndefined();
	});

	it('réserve le drapeau d’autoplay au projet Chromium', () => {
		const options = effectiveLaunchOptions(baseConfig, projectOf(baseConfig, 'chromium'));
		expect(options.args).toContain(AUTOPLAY_FLAG);
	});
});

describe('playwright.matrix.config.ts', () => {
	it('garde le drapeau Chromium pour Chromium seulement', () => {
		const options = effectiveLaunchOptions(matrixConfig, projectOf(matrixConfig, 'chromium'));
		expect(options.args).toContain(AUTOPLAY_FLAG);
	});

	it('n’envoie aucun `args` Chromium à WebKit', () => {
		const options = effectiveLaunchOptions(matrixConfig, projectOf(matrixConfig, 'webkit'));
		expect(options.args).toBeUndefined();
	});

	it('n’envoie aucun `args` Chromium à Firefox', () => {
		const options = effectiveLaunchOptions(matrixConfig, projectOf(matrixConfig, 'firefox'));
		expect(options.args).toBeUndefined();
	});

	it('configure Firefox par préférences Gecko, pas par drapeaux Chromium', () => {
		const options = effectiveLaunchOptions(matrixConfig, projectOf(matrixConfig, 'firefox'));
		expect(options.firefoxUserPrefs?.['media.autoplay.default']).toBe(0);
	});

	it('aucun projet non-Chromium ne définit `args`', () => {
		const offenders = (matrixConfig.projects ?? [])
			.filter((project) => project.name !== 'chromium')
			.filter((project) => (project.use?.launchOptions?.args ?? []).length > 0)
			.map((project) => project.name);
		expect(offenders).toEqual([]);
	});
});
