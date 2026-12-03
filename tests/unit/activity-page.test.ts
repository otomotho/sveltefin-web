import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	LogLevel,
	createJellyfinApiClient,
	type ActivityLogEntryQueryResult
} from '../../src/lib/api/index.js';
import ActivityPage from '../../src/lib/dashboard/activity/ActivityPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function resolution(hash = '#/dashboard/activity'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'activity-page-token',
		deviceInfo: { id: 'activity-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const USERS = [
	{ Id: 'user-1', Name: 'Alice' },
	{ Id: 'user-2', Name: 'Bob' }
];

function result(overrides: Partial<ActivityLogEntryQueryResult> = {}): ActivityLogEntryQueryResult {
	return {
		Items: [
			{
				Id: 1,
				Name: 'Analyse de la médiathèque',
				ShortOverview: 'Scan des films',
				Overview: 'Scan complet de la médiathèque Films.',
				Type: 'LibraryScan',
				Date: '2026-12-03T10:00:00.0000000Z',
				Severity: LogLevel.Information,
				UserId: 'user-1',
				ItemId: 'movie-1'
			},
			{
				Id: 2,
				Name: 'Échec de connexion',
				ShortOverview: 'Mot de passe invalide',
				Type: 'Authentication',
				Date: '2026-12-03T09:00:00.0000000Z',
				Severity: LogLevel.Warning,
				UserId: 'user-2'
			},
			{
				Id: 3,
				Name: 'Espace disque faible',
				Overview: 'Le disque de transcodage est presque plein.',
				Type: 'Storage',
				Date: '2026-12-03T08:00:00.0000000Z',
				Severity: LogLevel.Error
			}
		],
		TotalRecordCount: 3,
		StartIndex: 0,
		...overrides
	};
}

function install(overrides: Partial<ActivityLogEntryQueryResult> = {}) {
	const queries: URLSearchParams[] = [];
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/System/ActivityLog/Entries`, ({ request }) => {
			queries.push(new URL(request.url).searchParams);
			return HttpResponse.json(result(overrides));
		}),
		http.get(`${JELLYFIN_ORIGIN}/Users`, () => HttpResponse.json(USERS))
	);
	return queries;
}

async function renderActivity(hash = '#/dashboard/activity') {
	const view = await renderWithProviders(ActivityPage, {
		props: { client: createClient(), resolution: resolution(hash) }
	});
	return view;
}

describe('page du journal d’activité', () => {
	it('liste les entrées avec date, sévérité, utilisateur, média et type', async () => {
		install();
		const view = await renderActivity();

		const row = await view.findByRole('row', { name: /Analyse de la médiathèque/ });
		expect(within(row).getByText('Information')).toBeInTheDocument();
		expect(within(row).getByText('Scan des films')).toBeInTheDocument();
		expect(within(row).getByText('LibraryScan')).toBeInTheDocument();
		expect(
			within(row).getByRole('link', { name: 'Profil de Alice' })
		).toHaveAttribute('href', '#/dashboard/users/user-1/profile');
		expect(
			within(row).getByRole('link', {
				name: 'Détails du média pour Analyse de la médiathèque'
			})
		).toHaveAttribute('href', '#/details?id=movie-1');

		const warning = view.getByRole('row', { name: /Échec de connexion/ });
		expect(within(warning).getByText('Avertissement')).toBeInTheDocument();
		expect(within(warning).queryByRole('link', { name: /Détails du média/ })).toBeNull();

		expect(view.getByText('Erreur')).toBeInTheDocument();
		expect(view.queryByRole('button', { name: /supprimer/i })).toBeNull();
	});

	it('envoie la première page triée par date décroissante', async () => {
		const queries = install();
		await renderActivity();

		await waitFor(() => expect(queries).toHaveLength(1));
		const query = queries[0]!;
		expect(query.get('startIndex')).toBe('0');
		expect(query.get('limit')).toBe('25');
		expect(query.getAll('sortBy')).toEqual(['DateCreated']);
		expect(query.getAll('sortOrder')).toEqual(['Descending']);
		expect(query.has('hasUserId')).toBe(false);
		expect(query.has('searchTerm')).toBe(false);
	});

	it('partage la vue Utilisateur par l’URL et filtre HasUser', async () => {
		const queries = install();
		const view = await renderActivity('#/dashboard/activity?useractivity=true');

		await view.findByRole('row', { name: /Analyse de la médiathèque/ });
		expect(queries[0]?.get('hasUserId')).toBe('true');
		expect(view.getByRole('columnheader', { name: 'Utilisateur' })).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Utilisateur' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(view.getByRole('link', { name: 'Tout' })).toHaveAttribute(
			'href',
			'#/dashboard/activity'
		);
	});

	it('partage la vue Système et masque la colonne utilisateur', async () => {
		const queries = install();
		const view = await renderActivity('#/dashboard/activity?useractivity=false');

		await view.findByRole('row', { name: /Analyse de la médiathèque/ });
		expect(queries[0]?.get('hasUserId')).toBe('false');
		expect(view.queryByRole('columnheader', { name: 'Utilisateur' })).toBeNull();
		expect(view.getByRole('link', { name: 'Système' })).toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	it('trie par nom puis inverse le sens au second clic', async () => {
		const queries = install();
		const view = await renderActivity();
		await view.findByRole('row', { name: /Analyse de la médiathèque/ });

		const table = view.getByRole('table');
		await fireEvent.click(within(table).getByRole('button', { name: 'Nom' }));
		await waitFor(() => expect(queries.at(-1)?.getAll('sortBy')).toEqual(['Name']));
		expect(queries.at(-1)?.getAll('sortOrder')).toEqual(['Ascending']);

		await fireEvent.click(within(table).getByRole('button', { name: 'Nom' }));
		await waitFor(() => expect(queries.at(-1)?.getAll('sortOrder')).toEqual(['Descending']));
	});

	it('applique les filtres de colonne de la référence', async () => {
		const queries = install();
		const view = await renderActivity();
		await view.findByRole('row', { name: /Analyse de la médiathèque/ });

		await fireEvent.click(view.getByRole('button', { name: 'Filtrer' }));
		await fireEvent.input(view.getByLabelText('Nom'), { target: { value: 'scan' } });
		await fireEvent.input(view.getByLabelText('Type'), { target: { value: 'LibraryScan' } });
		await fireEvent.input(view.getByLabelText('Synopsis'), { target: { value: 'films' } });
		await fireEvent.change(view.getByLabelText('Utilisateur'), { target: { value: 'Alice' } });
		await fireEvent.change(view.getByLabelText('Niveau'), {
			target: { value: LogLevel.Warning }
		});
		await fireEvent.input(view.getByLabelText('Du'), { target: { value: '2026-12-01' } });
		await fireEvent.input(view.getByLabelText('Au'), { target: { value: '2026-12-03' } });
		await fireEvent.click(view.getByRole('button', { name: 'Appliquer' }));

		await waitFor(() => expect(queries.at(-1)?.get('name')).toBe('scan'));
		const query = queries.at(-1)!;
		expect(query.get('type')).toBe('LibraryScan');
		expect(query.get('shortOverview')).toBe('films');
		expect(query.get('username')).toBe('Alice');
		expect(query.get('severity')).toBe('Warning');
		expect(query.get('minDate')).toBe('2026-12-01');
		expect(query.get('maxDate')).toBe('2026-12-03');
		expect(query.get('startIndex')).toBe('0');
	});

	it('déplie le synopsis complet quand il diffère de l’aperçu', async () => {
		install();
		const view = await renderActivity();
		const row = await view.findByRole('row', { name: /Analyse de la médiathèque/ });

		const toggle = within(row).getByRole('button', { name: 'Afficher le synopsis' });
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
		expect(within(row).queryByText('Scan complet de la médiathèque Films.')).toBeNull();

		await fireEvent.click(toggle);

		expect(toggle).toHaveAttribute('aria-expanded', 'true');
		expect(
			within(row).getByText('Scan complet de la médiathèque Films.')
		).toBeInTheDocument();
	});

	it('pagine par 25 et remet la page à zéro après un filtre', async () => {
		const queries = install({ TotalRecordCount: 120 });
		const view = await renderActivity();
		await view.findByRole('row', { name: /Analyse de la médiathèque/ });

		expect(view.getByText('1–3 sur 120')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Suivant' }));
		await waitFor(() => expect(queries.at(-1)?.get('startIndex')).toBe('25'));
		expect(view.getByText('26–28 sur 120')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Précédent' }));
		await waitFor(() => expect(queries.at(-1)?.get('startIndex')).toBe('0'));
	});

	it('affiche l’état vide', async () => {
		install({ Items: [], TotalRecordCount: 0 });
		const view = await renderActivity();

		expect(await view.findByText('Aucune entrée d’activité')).toBeInTheDocument();
		expect(
			view.getByText('Ce serveur n’a encore journalisé aucune activité.')
		).toBeInTheDocument();
	});
});
