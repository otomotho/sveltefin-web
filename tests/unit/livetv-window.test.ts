import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import {
	buildChannelsRequest,
	buildGuideProgramsRequest,
	currentProgram,
	guideWindow,
	nextProgram,
	normalizeGuideStart,
	programSlot,
	programsForChannel
} from '../../src/lib/livetv/window.js';

const DAY_MS = 86_400_000;

function localDate(hours: number, minutes = 0): Date {
	return new Date(2026, 11, 3, hours, minutes, 0, 0);
}

function program(overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: 'program-1',
		Name: 'Programme',
		Type: 'LiveTvProgram',
		ChannelId: 'channel-1',
		StartDate: localDate(20, 0).toISOString(),
		EndDate: localDate(21, 0).toISOString(),
		...overrides
	};
}

describe('fenêtre du guide Live TV', () => {
	it('normalise la date sur le créneau de 30 minutes de la référence', () => {
		expect(normalizeGuideStart(localDate(20, 14)).getMinutes()).toBe(0);
		expect(normalizeGuideStart(localDate(20, 14)).getSeconds()).toBe(0);
		expect(normalizeGuideStart(localDate(20, 44)).getMinutes()).toBe(30);
	});

	it('reprend les bornes exactes de la référence (+1 s / +1 jour −2 s)', () => {
		const bounds = guideWindow(localDate(20, 14));
		const slot = localDate(20, 0);

		expect(bounds.start.getTime()).toBe(slot.getTime());
		expect(bounds.minEndDate).toBe(new Date(slot.getTime() + 1_000).toISOString());
		expect(bounds.maxStartDate).toBe(new Date(slot.getTime() + DAY_MS - 2_000).toISOString());
		expect(bounds.dayEnd.getTime()).toBe(slot.getTime() + DAY_MS);
	});
});

describe('requêtes Live TV', () => {
	it('construit la requête des chaînes du guide (limite 500, sans programme courant)', () => {
		const request = buildChannelsRequest('user-1');

		expect(request).toMatchObject({
			userId: 'user-1',
			startIndex: 0,
			limit: 500,
			addCurrentProgram: false,
			enableUserData: false,
			enableImageTypes: ['Primary']
		});
	});

	it('construit la requête des programmes avec la fenêtre et les chaînes exactes', () => {
		const start = localDate(20, 0);
		const request = buildGuideProgramsRequest({
			userId: 'user-1',
			channelIds: ['channel-1', 'channel-2'],
			start
		});

		expect(request).toMatchObject({
			userId: 'user-1',
			channelIds: ['channel-1', 'channel-2'],
			minEndDate: new Date(start.getTime() + 1_000).toISOString(),
			maxStartDate: new Date(start.getTime() + DAY_MS - 2_000).toISOString(),
			enableImages: false,
			imageTypeLimit: 1,
			sortBy: ['StartDate'],
			enableTotalRecordCount: false,
			enableUserData: false
		});
	});
});

describe('programmes d’une chaîne', () => {
	const now = localDate(20, 15).getTime();
	const earlier = program({
		Id: 'earlier',
		StartDate: localDate(19, 0).toISOString(),
		EndDate: localDate(20, 0).toISOString()
	});
	const current = program({
		Id: 'current',
		Name: 'Journal',
		StartDate: localDate(20, 0).toISOString(),
		EndDate: localDate(21, 0).toISOString()
	});
	const next = program({
		Id: 'next',
		Name: 'Film du soir',
		StartDate: localDate(21, 0).toISOString(),
		EndDate: localDate(22, 30).toISOString()
	});
	const otherChannel = program({
		Id: 'other',
		ChannelId: 'channel-2',
		StartDate: localDate(20, 0).toISOString(),
		EndDate: localDate(21, 0).toISOString()
	});

	it('trie les programmes d’une chaîne par date de début', () => {
		const items = programsForChannel([next, current, otherChannel, earlier], 'channel-1');

		expect(items.map((item) => item.Id)).toEqual(['earlier', 'current', 'next']);
	});

	it('trouve le programme en cours à l’instant donné', () => {
		expect(currentProgram([earlier, current, next], now)?.Id).toBe('current');
	});

	it('trouve le programme suivant, jamais celui en cours', () => {
		expect(nextProgram([earlier, current, next], now)?.Id).toBe('next');
	});

	it('rend null quand aucun programme ne correspond', () => {
		expect(currentProgram([], now)).toBeNull();
		expect(nextProgram([current], now)).toBeNull();
	});
});

describe('position d’un programme dans la grille', () => {
	const start = localDate(0, 0).getTime();

	it('calcule gauche et largeur en pourcentage de la journée', () => {
		const slot = programSlot(
			{
				StartDate: new Date(start + 2 * 3_600_000).toISOString(),
				EndDate: new Date(start + 3 * 3_600_000).toISOString()
			},
			start
		);

		expect(slot.left).toBeCloseTo((2 / 24) * 100, 5);
		expect(slot.width).toBeCloseTo((1 / 24) * 100, 5);
	});

	it('borne un programme qui commence avant la fenêtre', () => {
		const slot = programSlot(
			{
				StartDate: new Date(start - 3_600_000).toISOString(),
				EndDate: new Date(start + 3_600_000).toISOString()
			},
			start
		);

		expect(slot.left).toBe(0);
		expect(slot.width).toBeCloseTo((1 / 24) * 100, 5);
	});

	it('borne un programme qui finit après la fenêtre', () => {
		const slot = programSlot(
			{
				StartDate: new Date(start + 23 * 3_600_000).toISOString(),
				EndDate: new Date(start + 25 * 3_600_000).toISOString()
			},
			start
		);

		expect(slot.left).toBeCloseTo((23 / 24) * 100, 5);
		expect(slot.left + slot.width).toBeCloseTo(100, 5);
	});

	it('ignore un programme hors fenêtre', () => {
		const slot = programSlot(
			{
				StartDate: new Date(start - 5 * 3_600_000).toISOString(),
				EndDate: new Date(start - 3 * 3_600_000).toISOString()
			},
			start
		);

		expect(slot.width).toBe(0);
	});
});
