import { describe, expect, it } from 'bun:test';

import { createPrefsStore, homeSectionPref } from '../../src/lib/prefs/index.js';
import {
	HOME_LIMITS,
	latestRequest,
	nextUpCutoff,
	nextUpRequest,
	resolveHomeSections,
	resumeRequest
} from '../../src/lib/home/sections.js';
import { HOME_VIEW_IDS, librariesResponse } from '../fixtures/api';
import { memoryStorage } from '../helpers/memory-storage';

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const VIEWS = librariesResponse.Items ?? [];

function store(overrides: Record<string, string> = {}) {
	const prefs = createPrefsStore({ storage: memoryStorage(), userId: USER_ID });
	for (const [index, value] of Object.entries(overrides)) {
		prefs.set(homeSectionPref(Number(index)), value);
	}
	return prefs;
}

describe('résolution des sections de l’accueil', () => {
	it('suit l’ordre exact des préférences par défaut', () => {
		const sections = resolveHomeSections({ prefs: store(), views: VIEWS });

		expect(sections.map((section) => section.id)).toEqual([
			'smalllibrarytiles',
			'resume',
			'resumeaudio',
			'resumebook',
			'nextup',
			'latest:11111111111111111111111111111111',
			'latest:22222222222222222222222222222222',
			'latest:33333333333333333333333333333333'
		]);
	});

	it('traite « folders » comme la première section par défaut', () => {
		const sections = resolveHomeSections({ prefs: store({ 0: 'folders' }), views: VIEWS });

		expect(sections[0]?.id).toBe('smalllibrarytiles');
	});

	it('masque les sections « none » sans les remplacer', () => {
		const prefs = store({ 1: 'none', 2: 'none', 3: 'none', 6: 'none' });
		const sections = resolveHomeSections({ prefs, views: VIEWS });

		expect(sections.map((section) => section.id)).toEqual(['smalllibrarytiles', 'nextup']);
	});

	it('ignore les sections hors périmètre (Live TV, enregistrements)', () => {
		const prefs = store({ 0: 'livetv', 1: 'activerecordings', 2: 'none', 3: 'none', 4: 'none' });
		const sections = resolveHomeSections({ prefs, views: VIEWS });

		expect(sections.map((section) => section.id)).toEqual([
			'nextup',
			'latest:11111111111111111111111111111111',
			'latest:22222222222222222222222222222222',
			'latest:33333333333333333333333333333333'
		]);
	});

	it('exclut les vues non éligibles aux derniers ajouts', () => {
		const views = [
			...VIEWS,
			{ Id: '44444444444444444444444444444444', Name: 'Playlists', CollectionType: 'playlists' as const },
			{ Id: '55555555555555555555555555555555', Name: 'Boxsets', CollectionType: 'boxsets' as const },
			{ Id: '66666666666666666666666666666666', Name: 'Live', CollectionType: 'livetv' as const }
		];
		const sections = resolveHomeSections({
			prefs: store({
				0: 'none',
				1: 'none',
				2: 'none',
				3: 'none',
				4: 'none',
				5: 'none',
				6: 'latestmedia'
			}),
			views
		});

		expect(sections.map((section) => section.id)).toEqual([
			'latest:11111111111111111111111111111111',
			'latest:22222222222222222222222222222222',
			'latest:33333333333333333333333333333333'
		]);
	});

	it('respecte LatestItemsExcludes du profil utilisateur', () => {
		const sections = resolveHomeSections({
			prefs: store({
				0: 'none',
				1: 'none',
				2: 'none',
				3: 'none',
				4: 'none',
				5: 'none',
				6: 'latestmedia'
			}),
			views: VIEWS,
			latestItemsExcludes: [HOME_VIEW_IDS.films]
		});

		expect(
			sections.flatMap((section) => (section.kind === 'latest' ? [section.view.Name] : []))
		).toEqual(['Séries', 'Musique']);
	});

	it('ajoute les tuiles de bibliothèques en mode TV si elles manquent', () => {
		const prefs = store({
			0: 'resume',
			1: 'none',
			2: 'none',
			3: 'none',
			4: 'none',
			5: 'none',
			6: 'none'
		});
		const sections = resolveHomeSections({ prefs, views: VIEWS, layout: 'tv' });

		expect(sections[0]?.id).toBe('smalllibrarytiles');
	});

	it('n’ajoute pas de doublon en mode TV quand une section bibliothèque existe', () => {
		const sections = resolveHomeSections({ prefs: store(), views: VIEWS, layout: 'tv' });

		expect(sections.filter((section) => section.id === 'smalllibrarytiles')).toHaveLength(1);
	});
});

describe('paramètres des appels de section', () => {
	it('reprend les limites de la référence quand la rangée défile', () => {
		expect(HOME_LIMITS).toEqual({ resume: 12, nextUp: 24, latest: 16, latestMusic: 30 });
	});

	it('construit la requête « Reprendre la lecture »', () => {
		expect(resumeRequest(USER_ID, 'Video')).toEqual({
			userId: USER_ID,
			limit: 12,
			fields: ['PrimaryImageAspectRatio', 'Overview'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
			enableTotalRecordCount: false,
			mediaTypes: ['Video']
		});
	});

	it('construit la requête « À suivre » avec la date de coupure UTC', () => {
		const now = new Date('2026-12-02T23:30:00.000Z');
		const request = nextUpRequest(USER_ID, { now, maxDays: 365, enableRewatching: false });

		expect(request).toEqual({
			userId: USER_ID,
			limit: 24,
			fields: ['PrimaryImageAspectRatio', 'DateCreated', 'Path', 'MediaSourceCount', 'Overview'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
			enableTotalRecordCount: false,
			nextUpDateCutoff: '2025-12-02',
			enableResumable: false,
			enableRewatching: false
		});
	});

	it('honore la préférence de durée et le révisionnage', () => {
		const now = new Date('2026-12-02T08:00:00.000Z');
		const request = nextUpRequest(USER_ID, { now, maxDays: 30, enableRewatching: true });

		expect(request.nextUpDateCutoff).toBe('2026-11-02');
		expect(request.enableRewatching).toBe(true);
	});

	it('calcule la coupure en date seule UTC, même tard le soir', () => {
		expect(nextUpCutoff(new Date('2026-12-02T23:30:00.000Z'), 0)).toBe('2026-12-02');
	});

	it('adapte la limite des derniers ajouts à la bibliothèque', () => {
		const music = latestRequest(USER_ID, {
			Id: HOME_VIEW_IDS.music,
			Name: 'Musique',
			CollectionType: 'music'
		});
		expect(music).toEqual({
			userId: USER_ID,
			parentId: HOME_VIEW_IDS.music,
			limit: 30,
			fields: ['PrimaryImageAspectRatio', 'Path', 'Overview'],
			imageTypeLimit: 1,
			enableImageTypes: ['Primary', 'Backdrop', 'Thumb']
		});

		const films = latestRequest(USER_ID, {
			Id: HOME_VIEW_IDS.films,
			Name: 'Films',
			CollectionType: 'movies'
		});
		expect(films.limit).toBe(16);
	});
});
