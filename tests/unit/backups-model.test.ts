import { describe, expect, it } from 'bun:test';

import type { BackupManifestDto, TaskInfo } from '#lib/api/index.js';
import {
	backupIdentity,
	backupOptionsFromSelection,
	formatBackupDate,
	runningTaskNames,
	sortBackups
} from '../../src/lib/dashboard/backups/model.js';

function manifest(overrides: Partial<BackupManifestDto> = {}): BackupManifestDto {
	return {
		ServerVersion: '10.11.0',
		BackupEngineVersion: '1.0.0',
		DateCreated: '2026-12-01T10:00:00.0000000Z',
		Path: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip',
		Options: { Database: true },
		...overrides
	};
}

describe('modèle des sauvegardes', () => {
	it('trie de la plus récente à la plus ancienne, comme la référence', () => {
		const older = manifest({
			Path: '/backups/older.zip',
			DateCreated: '2026-11-01T08:00:00.0000000Z'
		});
		const newest = manifest({
			Path: '/backups/newest.zip',
			DateCreated: '2026-12-03T09:00:00.0000000Z'
		});
		const middle = manifest({
			Path: '/backups/middle.zip',
			DateCreated: '2026-12-02T12:00:00.0000000Z'
		});

		expect(sortBackups([older, newest, middle]).map((entry) => entry.Path)).toEqual([
			'/backups/newest.zip',
			'/backups/middle.zip',
			'/backups/older.zip'
		]);
		// L'entrée d'origine n'est jamais mutée.
		expect([older, newest, middle].map((entry) => entry.Path)).toEqual([
			'/backups/older.zip',
			'/backups/newest.zip',
			'/backups/middle.zip'
		]);
	});

	it('garde l’ordre d’origine à date égale et ne perd aucune entrée sans date', () => {
		const sameDateA = manifest({ Path: '/backups/same-a.zip', DateCreated: '2026-12-02T12:00:00Z' });
		const sameDateB = manifest({ Path: '/backups/same-b.zip', DateCreated: '2026-12-02T12:00:00Z' });
		const undated = manifest({ Path: '/backups/undated.zip', DateCreated: '' });

		const sorted = sortBackups([sameDateA, sameDateB, undated]);

		expect(sorted).toHaveLength(3);
		expect(sorted.map((entry) => entry.Path).slice(0, 2)).toEqual([
			'/backups/same-a.zip',
			'/backups/same-b.zip'
		]);
	});

	it('formate la date au format de la référence et ignore une date invalide', () => {
		// L'heure dépend du fuseau du processus : on compare les options Intl, pas un littéral.
		const expected = new Intl.DateTimeFormat('fr', {
			dateStyle: 'medium',
			timeStyle: 'short'
		}).format(new Date('2026-12-01T10:00:00.0000000Z'));
		expect(formatBackupDate('2026-12-01T10:00:00.0000000Z', 'fr')).toBe(expected);
		expect(formatBackupDate('pas une date', 'fr')).toBe('');
		expect(formatBackupDate(undefined, 'fr')).toBe('');
	});

	it('construit les options de sauvegarde : base de données toujours incluse', () => {
		expect(backupOptionsFromSelection({ metadata: true, subtitles: false, trickplay: true })).toEqual(
			{ Database: true, Metadata: true, Subtitles: false, Trickplay: true }
		);
	});

	it('identifie une sauvegarde par son chemin, avec repli stable', () => {
		expect(backupIdentity(manifest({ Path: '/backups/a.zip' }), 0)).toBe('/backups/a.zip');
		expect(backupIdentity(manifest({ Path: '' }), 3)).toBe('backup-3');
	});

	it('liste les tâches planifiées actives par leur nom', () => {
		const tasks: TaskInfo[] = [
			{ Id: 'a', Name: 'Balayage des médiathèques', State: 'Running' },
			{ Id: 'b', Name: 'Nettoyage', State: 'Idle' },
			{ Id: 'c', Name: 'Métadonnées', State: 'Cancelling' },
			{ Id: 'd', State: 'Running' }
		];

		expect(runningTaskNames(tasks)).toEqual(['Balayage des médiathèques', 'Métadonnées']);
	});
});
