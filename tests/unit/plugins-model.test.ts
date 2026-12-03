import { describe, expect, it } from 'bun:test';
import type { ConfigurationPageInfo } from '@jellyfin/sdk/lib/generated-client/models/configuration-page-info';
import type { PackageInfo } from '@jellyfin/sdk/lib/generated-client/models/package-info';
import type { PluginInfo } from '@jellyfin/sdk/lib/generated-client/models/plugin-info';

import {
	compareVersions,
	configurationPageUrl,
	filterPluginEntries,
	findBestConfigurationPage,
	findPluginEntry,
	isValidRepositoryUrl,
	mergePluginEntries,
	pluginImageUrl,
	pluginStatusKey
} from '#lib/dashboard/plugins/model.js';

const AUDIODB_ID = 'a629c0dafac54c7e931a7174223f14c8';
const STUDIO_ID = '872a78491171458da6fb3de3d442ad30';

const installed: PluginInfo[] = [
	{
		Name: 'AudioDb',
		Version: '1.0.0.0',
		Id: AUDIODB_ID,
		Description: 'Metadata from TheAudioDB.',
		CanUninstall: true,
		Status: 'Active'
	},
	{
		Name: 'Studio Images',
		Version: '2.0.0.0',
		Id: STUDIO_ID,
		CanUninstall: false,
		Status: 'Restart'
	}
];

const packages: PackageInfo[] = [
	{
		name: 'AudioDb',
		guid: AUDIODB_ID,
		owner: 'jellyfin',
		category: 'Music',
		description: 'Music metadata.',
		versions: [
			{ version: '1.0.1.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a' },
			{ version: '1.0.0.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/a' }
		]
	},
	{
		name: 'Open Subtitles',
		guid: 'f1e2d3c4b5a697887766554433221100',
		owner: 'jellyfin',
		category: 'Subtitles',
		versions: [{ version: '0.2.0.0', repositoryUrl: 'https://repo.jellyfin.org/files/plugins/o' }]
	}
];

const configurationPages: ConfigurationPageInfo[] = [
	{ Name: 'AudioDbPage', PluginId: AUDIODB_ID, EnableInMainMenu: false },
	{ Name: 'AudioDbTab', PluginId: AUDIODB_ID, EnableInMainMenu: true },
	{ Name: 'OtherPage', PluginId: 'someone-else', EnableInMainMenu: true }
];

describe('comparaison de versions Jellyfin', () => {
	it('compare les composants numériques et tolère les suffixes', () => {
		expect(compareVersions('1.2.3.4', '1.2.3.4')).toBe(0);
		expect(compareVersions('1.10', '1.9')).toBe(1);
		expect(compareVersions('2.0.0.0', '2.0.1.0')).toBe(-1);
		expect(compareVersions('1.0.0.0-beta', '1.0.0.0')).toBe(0);
	});
});

describe('fusion installés + catalogue', () => {
	it('unit les identifiants, garde le statut installé et signale la mise à jour', () => {
		const entries = mergePluginEntries(installed, packages, configurationPages);

		expect(entries.map((entry) => entry.name)).toEqual([
			'AudioDb',
			'Open Subtitles',
			'Studio Images'
		]);

		const audioDb = findPluginEntry(entries, AUDIODB_ID);
		expect(audioDb).toMatchObject({
			isInstalled: true,
			installedVersion: '1.0.0.0',
			updateAvailable: true,
			canUninstall: true,
			owner: 'jellyfin',
			category: 'Music',
			configurationPageName: 'AudioDbTab'
		});
		expect(audioDb?.latestVersion?.version).toBe('1.0.1.0');

		const available = findPluginEntry(entries, 'f1e2d3c4b5a697887766554433221100');
		expect(available).toMatchObject({ isInstalled: false, updateAvailable: false });
		expect(available?.version?.version).toBe('0.2.0.0');
	});

	it('privilégie une entrée Désactivé puis Redémarrage quand le serveur en renvoie plusieurs', () => {
		const duplicates: PluginInfo[] = [
			{ Id: AUDIODB_ID, Name: 'AudioDb', Version: '1.0.0.0', Status: 'Active' },
			{ Id: AUDIODB_ID, Name: 'AudioDb', Version: '1.0.0.0', Status: 'Disabled' },
			{ Id: AUDIODB_ID, Name: 'AudioDb', Version: '1.0.0.0', Status: 'Restart' }
		];

		const entries = mergePluginEntries(duplicates, [], []);
		expect(entries).toHaveLength(1);
		expect(entries[0].status).toBe('Disabled');
	});

	it('reste utilisable sans catalogue (serveur hors ligne)', () => {
		const entries = mergePluginEntries(installed, [], []);

		expect(entries).toHaveLength(2);
		expect(entries.every((entry) => entry.isInstalled)).toBe(true);
		expect(entries.every((entry) => entry.updateAvailable === false)).toBe(true);
	});
});

describe('filtres de la liste', () => {
	const entries = mergePluginEntries(installed, packages, configurationPages);

	it('sépare installés et catalogue (non installés), tous par défaut', () => {
		expect(filterPluginEntries(entries, { status: 'installed' })).toHaveLength(2);
		expect(
			filterPluginEntries(entries, { status: 'available' }).map((entry) => entry.name)
		).toEqual(['Open Subtitles']);
		expect(filterPluginEntries(entries, { status: 'all' })).toHaveLength(3);
	});

	it('filtre par catégorie (insensible à la casse) et par recherche textuelle', () => {
		expect(
			filterPluginEntries(entries, { status: 'all', category: 'music' }).map((entry) => entry.name)
		).toEqual(['AudioDb']);
		expect(
			filterPluginEntries(entries, { status: 'all', query: 'subt' }).map((entry) => entry.name)
		).toEqual(['Open Subtitles']);
	});
});

describe('image du plugin', () => {
	it('sert l’image du plugin installé depuis la base du client, jamais /web', () => {
		const entries = mergePluginEntries(
			[
				{
					Id: AUDIODB_ID,
					Name: 'AudioDb',
					Version: '1.0.0.0',
					HasImage: true,
					Status: 'Active'
				}
			],
			[
				{
					name: 'AudioDb',
					guid: AUDIODB_ID,
					imageUrl: 'https://repo.jellyfin.org/files/plugins/a/image.png'
				}
			]
		);

		expect(pluginImageUrl(entries[0], 'http://jellyfin.test/')).toBe(
			`http://jellyfin.test/Plugins/${AUDIODB_ID}/1.0.0.0/Image`
		);
		expect(pluginImageUrl(entries[0], 'http://jellyfin.test/jellyfin')).toBe(
			`http://jellyfin.test/jellyfin/Plugins/${AUDIODB_ID}/1.0.0.0/Image`
		);
	});

	it('retombe sur l’imageUrl du catalogue quand le plugin n’a pas d’image locale', () => {
		const entries = mergePluginEntries(
			[],
			[
				{
					name: 'Open Subtitles',
					guid: 'f1e2d3c4b5a697887766554433221100',
					imageUrl: 'https://repo.jellyfin.org/files/plugins/o/image.png',
					versions: []
				}
			]
		);

		expect(pluginImageUrl(entries[0], 'http://jellyfin.test')).toBe(
			'https://repo.jellyfin.org/files/plugins/o/image.png'
		);
	});

	it('ne retourne aucune image sans image locale ni catalogue', () => {
		const entries = mergePluginEntries(
			[{ Id: STUDIO_ID, Name: 'Studio Images', Version: '2.0.0.0', Status: 'Restart' }],
			[]
		);

		expect(pluginImageUrl(entries[0], 'http://jellyfin.test')).toBeUndefined();
	});
});

describe('page de configuration', () => {
	it('choisit la page marquée menu principal, sinon la première', () => {
		expect(findBestConfigurationPage(configurationPages, AUDIODB_ID)?.Name).toBe('AudioDbTab');
		expect(
			findBestConfigurationPage([{ Name: 'Only', PluginId: STUDIO_ID }], STUDIO_ID)?.Name
		).toBe('Only');
		expect(findBestConfigurationPage(configurationPages, STUDIO_ID)).toBeUndefined();
	});

	it('construit l’URL exacte du serveur sous /web', () => {
		expect(configurationPageUrl('AudioDb', 'http://jellyfin.test/web/')).toBe(
			'http://jellyfin.test/web/configurationpage?name=AudioDb'
		);
		expect(configurationPageUrl('AudioDb', '/web/')).toBe('/web/configurationpage?name=AudioDb');
	});
});

describe('validation des dépôts', () => {
	it('n’accepte qu’une URL http(s) absolue', () => {
		expect(isValidRepositoryUrl('https://repo.jellyfin.org/files/plugins/manifest.json')).toBe(
			true
		);
		expect(isValidRepositoryUrl('http://example.test/repo')).toBe(true);
		expect(isValidRepositoryUrl('repo.jellyfin.org')).toBe(false);
		expect(isValidRepositoryUrl('ftp://example.test/repo')).toBe(false);
		expect(isValidRepositoryUrl('javascript:alert(1)')).toBe(false);
		expect(isValidRepositoryUrl('')).toBe(false);
	});
});

describe('libellés de statut', () => {
	it('projette chaque statut sur sa clé de traduction', () => {
		expect(pluginStatusKey('Active')).toBe('App.PluginStatusActive');
		expect(pluginStatusKey('Restart')).toBe('App.PluginStatusRestart');
		expect(pluginStatusKey('Disabled')).toBe('App.PluginStatusDisabled');
		expect(pluginStatusKey('Malfunctioned')).toBe('App.PluginStatusMalfunctioned');
		expect(pluginStatusKey('NotSupported')).toBe('App.PluginStatusNotSupported');
		expect(pluginStatusKey(undefined)).toBe('LabelNotInstalled');
	});
});
