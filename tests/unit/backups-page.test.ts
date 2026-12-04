import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type BackupManifestDto,
	type TaskInfo
} from '#lib/api/index.js';
import BackupsPage from '../../src/lib/dashboard/backups/BackupsPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const FR = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../src/strings/fr.json', import.meta.url)), 'utf8')
) as Record<string, string>;

function resolution(hash = '#/dashboard/backups'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'backups-page-token',
		deviceInfo: { id: 'backups-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function manifest(overrides: Partial<BackupManifestDto> = {}): BackupManifestDto {
	return {
		ServerVersion: '10.11.0',
		BackupEngineVersion: '1.0.0',
		DateCreated: '2026-12-01T10:00:00.0000000Z',
		Path: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip',
		Options: { Database: true, Metadata: false, Subtitles: false, Trickplay: false },
		...overrides
	};
}

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((resolvePromise) => {
		resolve = () => resolvePromise();
	});
	return { promise, resolve };
}

interface State {
	backups: BackupManifestDto[];
	tasks: TaskInfo[];
	createBodies: unknown[];
	restoreBodies: unknown[];
	serverInfoCalls: number;
	listStatus?: number;
	createStatus?: number;
	restoreStatus?: number;
	createGate?: ReturnType<typeof deferred>;
	listGate?: ReturnType<typeof deferred>;
}

function install(
	initial: BackupManifestDto[] = [manifest()],
	options: { tasks?: TaskInfo[] } = {}
): State {
	const state: State = {
		backups: [...initial],
		tasks: options.tasks ?? [],
		createBodies: [],
		restoreBodies: [],
		serverInfoCalls: 0
	};

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Backup`, async () => {
			if (state.listGate) await state.listGate.promise;
			if (state.listStatus) return new HttpResponse(null, { status: state.listStatus });
			return HttpResponse.json(state.backups.map((entry) => ({ ...entry })));
		}),
		http.post(`${JELLYFIN_ORIGIN}/Backup/Create`, async ({ request }) => {
			state.createBodies.push(await request.json());
			if (state.createGate) await state.createGate.promise;
			if (state.createStatus) return new HttpResponse(null, { status: state.createStatus });
			const created = manifest({
				Path: '/var/lib/jellyfin/backups/2026-12-03_12-00-00.zip',
				DateCreated: '2026-12-03T12:00:00.0000000Z'
			});
			state.backups = [created, ...state.backups];
			return HttpResponse.json(created);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Backup/Restore`, async ({ request }) => {
			state.restoreBodies.push(await request.json());
			if (state.restoreStatus) return new HttpResponse(null, { status: state.restoreStatus });
			return new HttpResponse(null, { status: 204 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json(state.tasks)),
		http.get(`${JELLYFIN_ORIGIN}/System/Info/Public`, () => {
			state.serverInfoCalls += 1;
			return HttpResponse.json({ ServerName: 'guinness' });
		})
	);

	return state;
}

async function renderBackups(pollMs = 10_000) {
	return renderWithProviders(BackupsPage, {
		props: { client: createClient(), resolution: resolution(), pollMs }
	});
}

beforeEach(() => {
	window.localStorage.clear();
	window.sessionStorage.clear();
});

afterEach(() => {
	window.localStorage.clear();
	window.sessionStorage.clear();
});

describe('page des sauvegardes', () => {
	it('liste les sauvegardes de la plus récente à la plus ancienne', async () => {
		install([
			manifest({
				Path: '/var/lib/jellyfin/backups/2026-11-01_08-00-00.zip',
				DateCreated: '2026-11-01T08:00:00.0000000Z'
			}),
			manifest({ Path: '/var/lib/jellyfin/backups/2026-12-02_09-00-00.zip' })
		]);
		const view = await renderBackups();

		expect(
			await view.findByRole('heading', { level: 1, name: 'Sauvegardes' })
		).toBeInTheDocument();
		expect(
			view.getByText(/Créez et restaurez des instantanés de votre serveur/)
		).toBeInTheDocument();

		const rows = await view.findAllByTestId('backup-row');
		expect(view.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Sauvegarde' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Version' })).toBeInTheDocument();
		expect(rows).toHaveLength(2);
		expect(rows[0]).toHaveTextContent('2026-12-02_09-00-00.zip');
		expect(rows[1]).toHaveTextContent('2026-11-01_08-00-00.zip');
		expect(within(rows[0] as HTMLElement).getByText('10.11.0')).toBeInTheDocument();
	});

	it('affiche un état vide explicite sans sauvegarde', async () => {
		install([]);
		const view = await renderBackups();

		expect(
			await view.findByRole('heading', { level: 2, name: 'Aucune sauvegarde disponible' })
		).toBeInTheDocument();
		expect(
			view.getByText(/Créez une sauvegarde pour protéger la base de données/)
		).toBeInTheDocument();
		expect(view.getByRole('button', { name: 'Créer une sauvegarde' })).toBeInTheDocument();
	});

	it('affiche le squelette de chargement puis les données', async () => {
		const state = install();
		state.listGate = deferred();
		const view = await renderBackups();

		expect(view.getByRole('status')).toHaveAccessibleName(/Chargement/);

		state.listGate.resolve();
		expect(await view.findByTestId('backup-row')).toBeInTheDocument();
	});

	it('affiche l’erreur de chargement avec une relance', async () => {
		const state = install();
		state.listStatus = 500;
		const view = await renderBackups();

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.getByText('Échec du chargement de la page de sauvegarde')).toBeInTheDocument();

		state.listStatus = undefined;
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		expect(await view.findByTestId('backup-row')).toBeInTheDocument();
	});

	it('crée une sauvegarde avec les options choisies et affiche sa progression', async () => {
		const state = install([]);
		state.createGate = deferred();
		const view = await renderBackups();
		await view.findByText('Aucune sauvegarde disponible');

		await fireEvent.click(view.getByRole('button', { name: 'Créer une sauvegarde' }));
		const form = view.getByRole('dialog', { name: 'Créer une sauvegarde' });

		const database = within(form).getByLabelText('Base de données');
		expect(database).toBeChecked();
		expect(database).toBeDisabled();
		expect(within(form).getByText(/le processus de sauvegarde peut prendre un certain temps/)).toBeInTheDocument();

		await fireEvent.click(within(form).getByLabelText('Métadonnées'));
		await fireEvent.click(within(form).getByLabelText('Sous-titres'));
		await fireEvent.click(within(form).getByRole('button', { name: 'Créer' }));

		expect(
			await view.findByRole('dialog', { name: 'Sauvegarde en cours' })
		).toBeInTheDocument();
		await waitFor(() => expect(state.createBodies).toHaveLength(1));
		expect(state.createBodies).toEqual([
			{ Database: true, Metadata: true, Subtitles: true, Trickplay: false }
		]);

		state.createGate.resolve();

		await waitFor(() =>
			expect(view.queryByRole('dialog', { name: 'Sauvegarde en cours' })).toBeNull()
		);
		expect(await view.findByText(/2026-12-03_12-00-00\.zip/)).toBeInTheDocument();
	});

	it('demande confirmation quand une tâche planifiée tourne déjà', async () => {
		const state = install([], {
			tasks: [
				{ Id: 'a', Name: 'Balayage des médiathèques', State: 'Running' },
				{ Id: 'b', Name: 'Nettoyage', State: 'Idle' }
			]
		});
		const view = await renderBackups();
		await view.findByText('Aucune sauvegarde disponible');

		await fireEvent.click(view.getByRole('button', { name: 'Créer une sauvegarde' }));
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Créer une sauvegarde' })).getByRole('button', {
				name: 'Créer'
			})
		);

		const warning = view.getByRole('dialog', { name: 'AVERTISSEMENT : Tâches planifiées en cours' });
		expect(warning).toHaveTextContent(/Des tâches planifiées sont en cours/);
		expect(warning).toHaveTextContent('- Balayage des médiathèques');
		expect(warning).not.toHaveTextContent('Nettoyage');

		await fireEvent.click(within(warning).getByRole('button', { name: 'Annuler' }));
		expect(view.queryByRole('dialog')).toBeNull();
		expect(state.createBodies).toEqual([]);

		await fireEvent.click(view.getByRole('button', { name: 'Créer une sauvegarde' }));
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Créer une sauvegarde' })).getByRole('button', {
				name: 'Créer'
			})
		);
		await fireEvent.click(
			within(
				view.getByRole('dialog', { name: 'AVERTISSEMENT : Tâches planifiées en cours' })
			).getByRole('button', { name: 'Créer' })
		);

		await waitFor(() => expect(state.createBodies).toHaveLength(1));
	});

	it('restaure après deux confirmations, avec le texte exact de la référence', async () => {
		const state = install([manifest()]);
		const view = await renderBackups(25);
		const row = await view.findByTestId('backup-row');

		await fireEvent.click(
			within(row).getByRole('button', {
				name: /Restaurer la sauvegarde du/
			})
		);

		const confirm = view.getByRole('dialog', { name: 'Restaurer' });
		// Texte littéral de la référence (`MessageRestoreDisclaimer`), pas une paraphrase.
		expect(confirm.textContent).toContain(FR.MessageRestoreDisclaimer);
		expect(document.activeElement).toBe(
			within(confirm).getByRole('button', { name: 'Annuler' })
		);

		await fireEvent.click(within(confirm).getByRole('button', { name: 'Annuler' }));
		expect(view.queryByRole('dialog')).toBeNull();
		expect(state.restoreBodies).toEqual([]);

		await fireEvent.click(
			within(row).getByRole('button', {
				name: /Restaurer la sauvegarde du/
			})
		);
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Restaurer' })).getByRole('button', {
				name: 'Restaurer'
			})
		);

		expect(
			await view.findByRole('dialog', { name: 'Restauration en cours' })
		).toBeInTheDocument();
		await waitFor(() => expect(state.restoreBodies).toHaveLength(1));
		expect(state.restoreBodies).toEqual([
			{ ArchiveFileName: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip' }
		]);

		expect(await view.findByText('Restauration terminée avec succès')).toBeInTheDocument();
		expect(state.serverInfoCalls).toBe(1);
	});

	it('ferme le message de succès de restauration', async () => {
		install([manifest()]);
		const view = await renderBackups(25);
		const row = await view.findByTestId('backup-row');

		await fireEvent.click(
			within(row).getByRole('button', {
				name: /Restaurer la sauvegarde du/
			})
		);
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Restaurer' })).getByRole('button', {
				name: 'Restaurer'
			})
		);

		await view.findByText('Restauration terminée avec succès');
		await fireEvent.click(view.getByRole('button', { name: 'Fermer' }));

		expect(view.queryByText('Restauration terminée avec succès')).toBeNull();
	});

	it('affiche les détails d’une sauvegarde et copie son chemin', async () => {
		const copied: string[] = [];
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: { writeText: async (value: string) => void copied.push(value) }
		});

		install([
			manifest({
				Options: { Database: true, Metadata: true, Subtitles: true, Trickplay: false }
			})
		]);
		const view = await renderBackups();
		const row = await view.findByTestId('backup-row');

		await fireEvent.click(within(row).getByRole('button', { name: /Détails de la sauvegarde/ }));

		const details = view.getByRole('dialog', { name: /Détails de la sauvegarde du/ });
		expect(within(details).getByText('/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip')).toBeInTheDocument();
		expect(within(details).getByText('10.11.0')).toBeInTheDocument();
		expect(within(details).getByLabelText('Base de données')).toBeChecked();
		expect(within(details).getByLabelText('Métadonnées')).toBeChecked();
		expect(within(details).getByLabelText('Sous-titres')).toBeChecked();
		expect(within(details).getByLabelText('Aperçu vidéo')).not.toBeChecked();

		await fireEvent.click(within(details).getByRole('button', { name: 'Copier le chemin' }));
		await waitFor(() =>
			expect(copied).toEqual(['/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip'])
		);

		await fireEvent.click(within(details).getByRole('button', { name: 'OK' }));
		expect(view.queryByRole('dialog')).toBeNull();
	});

	it('signale une création en échec sans perdre la liste', async () => {
		const state = install([manifest()]);
		state.createStatus = 500;
		const view = await renderBackups();
		await view.findByTestId('backup-row');

		await fireEvent.click(view.getByRole('button', { name: 'Créer une sauvegarde' }));
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Créer une sauvegarde' })).getByRole('button', {
				name: 'Créer'
			})
		);

		expect(await view.findByRole('alert')).toHaveTextContent(
			'Impossible de créer la sauvegarde.'
		);
		expect(view.getByTestId('backup-row')).toBeInTheDocument();
	});
});
