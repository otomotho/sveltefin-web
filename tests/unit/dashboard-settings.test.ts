import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import type { JellyfinApiClient } from '#lib/api/index.js';
import { resetDashboardNavState } from '#lib/dashboard/nav-state.svelte.js';
import {
	applyGeneralSettings,
	nonNegativeInt,
	readGeneralSettings,
	toLanguageOptions
} from '#lib/dashboard/settings/model.js';
import SettingsPage from '#lib/dashboard/settings/SettingsPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';

function settingsResolution(): MatchedResolution {
	const resolution = resolveLocation('#/dashboard/settings');
	expect(resolution.kind, 'route settings attendue').toBe('route');
	if (resolution.kind !== 'route') throw new Error('route attendue');
	return resolution;
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.location.hash = '';
	window.innerWidth = 1024;
	resetDashboardNavState();
});

describe('modèle General settings', () => {
	it('lit les sept champs de la configuration serveur', () => {
		expect(
			readGeneralSettings({
				ServerName: 'guinness',
				UICulture: 'fr',
				CachePath: '/cache',
				MetadataPath: '/metadata',
				QuickConnectAvailable: true,
				LibraryScanFanoutConcurrency: 4,
				ParallelImageEncodingLimit: 2
			})
		).toEqual({
			serverName: 'guinness',
			uiCulture: 'fr',
			cachePath: '/cache',
			metadataPath: '/metadata',
			quickConnectAvailable: true,
			libraryScanFanoutConcurrency: '4',
			parallelImageEncodingLimit: '2'
		});
	});

	it('rend un champ numérique vide quand le serveur vaut 0 (défaut)', () => {
		expect(
			readGeneralSettings({ LibraryScanFanoutConcurrency: 0, ParallelImageEncodingLimit: 0 })
		).toMatchObject({
			libraryScanFanoutConcurrency: '',
			parallelImageEncodingLimit: ''
		});
	});

	it('renvoie la configuration complète avec les champs édités', () => {
		const next = applyGeneralSettings(
			{ EnableMetrics: true, ServerName: 'ancien' },
			{
				serverName: 'nouveau',
				uiCulture: 'en',
				cachePath: '',
				metadataPath: '',
				quickConnectAvailable: false,
				libraryScanFanoutConcurrency: '',
				parallelImageEncodingLimit: '3'
			}
		);

		expect(next).toEqual({
			EnableMetrics: true,
			ServerName: 'nouveau',
			UICulture: 'en',
			CachePath: '',
			MetadataPath: '',
			QuickConnectAvailable: false,
			LibraryScanFanoutConcurrency: 0,
			ParallelImageEncodingLimit: 3
		});
	});

	it('convertit un champ vide ou invalide en 0', () => {
		expect(nonNegativeInt('')).toBe(0);
		expect(nonNegativeInt('abc')).toBe(0);
		expect(nonNegativeInt('-2')).toBe(0);
		expect(nonNegativeInt('12')).toBe(12);
	});

	it('déduplique les options de langue par code et garde la culture courante', () => {
		expect(
			toLanguageOptions(
				[
					{ Name: 'Français', Value: 'fr' },
					{ Name: 'Français (doublon)', Value: 'fr' },
					{ Name: 'English', Value: 'en' }
				],
				'de'
			)
		).toEqual([
			{ value: 'de', label: 'de' },
			{ value: 'fr', label: 'Français' },
			{ value: 'en', label: 'English' }
		]);
	});
});

describe('écran Général — titre et formulaire', () => {
	it('affiche « Paramètres » en H1 et « Général » dans la navigation', async () => {
		window.innerWidth = 1440;
		const client = {
			getConfiguration: async () => ({ ServerName: 'guinness' }),
			getLocalizationOptions: async () => [{ Name: 'Français', Value: 'fr' }],
			updateConfiguration: async () => undefined
		} as unknown as JellyfinApiClient;

		const view = render(SettingsPage, {
			props: { resolution: settingsResolution(), client }
		});
		await settle();

		expect(view.getByRole('heading', { level: 1, name: 'Paramètres' })).toBeInTheDocument();
		const navigation = view.getByRole('navigation', {
			name: /navigation de l’administration/i
		});
		expect(within(navigation).getByRole('link', { name: 'Général' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(view.getByLabelText('Nom du serveur')).toHaveValue('guinness');
		expect(view.getByRole('heading', { level: 2, name: 'Chemins' })).toBeInTheDocument();
	});

	it('enregistre la configuration complète avec la valeur saisie', async () => {
		window.innerWidth = 1440;
		const posted: Record<string, unknown>[] = [];
		const client = {
			getConfiguration: async () => ({ ServerName: 'guinness', EnableMetrics: true }),
			getLocalizationOptions: async () => [{ Name: 'Français', Value: 'fr' }],
			updateConfiguration: async (next: Record<string, unknown>) => {
				posted.push(next);
			}
		} as unknown as JellyfinApiClient;

		const view = render(SettingsPage, {
			props: { resolution: settingsResolution(), client }
		});
		await settle();

		await fireEvent.input(view.getByLabelText('Nom du serveur'), {
			target: { value: 'sveltefin' }
		});
		await fireEvent.click(view.getByTestId('settings-save'));
		await settle();

		expect(posted).toHaveLength(1);
		expect(posted[0]).toMatchObject({
			ServerName: 'sveltefin',
			EnableMetrics: true,
			LibraryScanFanoutConcurrency: 0,
			ParallelImageEncodingLimit: 0
		});
		expect(view.getByTestId('settings-saved')).toBeInTheDocument();
	});
});
