import { describe, expect, it } from 'bun:test';

import type { DeviceInfoDto } from '#lib/api/index.js';
import {
	DEVICES_PAGE_SIZE,
	deviceApp,
	deviceInitial,
	deviceDisplayName,
	filterDevices,
	hasNameChanged,
	pageOf,
	pageRange
} from '../../src/lib/dashboard/devices/model.js';

const DEVICES: DeviceInfoDto[] = [
	{
		Id: 'device-1',
		Name: 'Chrome',
		CustomName: 'Salon',
		AppName: 'Jellyfin Web',
		AppVersion: '10.11.0',
		LastUserName: 'Alice',
		DateLastActivity: '2026-12-03T10:00:00.0000000Z'
	},
	{
		Id: 'device-2',
		Name: 'Jellyfin Android',
		AppName: 'Jellyfin Android',
		AppVersion: '2.6.0',
		LastUserName: 'Bob',
		DateLastActivity: '2026-11-20T08:30:00.0000000Z'
	}
];

const EMPTY_FILTERS = { name: '', app: '', user: '', from: '', to: '' };

describe('modèle des appareils', () => {
	it('préfère le nom personnalisé au nom technique', () => {
		expect(deviceDisplayName(DEVICES[0]!)).toBe('Salon');
		expect(deviceDisplayName(DEVICES[1]!)).toBe('Jellyfin Android');
		expect(deviceDisplayName({ Name: '  ' })).toBe('');
	});

	it('joint l’application et sa version en ignorant les valeurs absentes', () => {
		expect(deviceApp(DEVICES[0]!)).toBe('Jellyfin Web 10.11.0');
		expect(deviceApp({ AppName: 'Jellyfin Web' })).toBe('Jellyfin Web');
		expect(deviceApp({})).toBe('');
	});

	it('détecte un renommage par rapport au nom affiché', () => {
		expect(hasNameChanged(DEVICES[0]!, 'Salon')).toBe(false);
		expect(hasNameChanged(DEVICES[0]!, '  Salon  ')).toBe(false);
		expect(hasNameChanged(DEVICES[0]!, 'Bureau')).toBe(true);
		expect(hasNameChanged(DEVICES[1]!, 'Jellyfin Android')).toBe(false);
		expect(hasNameChanged(DEVICES[1]!, 'Téléphone')).toBe(true);
		expect(hasNameChanged(DEVICES[1]!, '')).toBe(true);
	});

	it('filtre par nom, application et utilisateur', () => {
		expect(filterDevices(DEVICES, { ...EMPTY_FILTERS, name: 'sal' })).toEqual([DEVICES[0]!]);
		expect(filterDevices(DEVICES, { ...EMPTY_FILTERS, app: 'android' })).toEqual([DEVICES[1]!]);
		expect(filterDevices(DEVICES, { ...EMPTY_FILTERS, user: 'Bob' })).toEqual([DEVICES[1]!]);
		expect(filterDevices(DEVICES, { ...EMPTY_FILTERS, user: 'Alice' })).toEqual([DEVICES[0]!]);
	});

	it('filtre par plage de dernière activité', () => {
		expect(
			filterDevices(DEVICES, { ...EMPTY_FILTERS, from: '2026-12-01T00:00' })
		).toEqual([DEVICES[0]!]);
		expect(filterDevices(DEVICES, { ...EMPTY_FILTERS, to: '2026-11-30T23:59' })).toEqual([
			DEVICES[1]!
		]);
	});

	it('pagine par 25 et calcule les bornes affichées', () => {
		expect(DEVICES_PAGE_SIZE).toBe(25);
		const many = Array.from({ length: 30 }, (_, index) => ({ Id: String(index) }));
		expect(pageOf(many, 0)).toHaveLength(25);
		expect(pageOf(many, 1)).toHaveLength(5);
		expect(pageRange(0, 3, 120)).toEqual({ start: 1, end: 3 });
		expect(pageRange(25, 3, 120)).toEqual({ start: 26, end: 28 });
		expect(pageRange(0, 0, 0)).toEqual({ start: 0, end: 0 });
	});

	it('replie un nom absent sur l’initiale de secours', () => {
		expect(deviceInitial('Alice')).toBe('A');
		expect(deviceInitial('')).toBe('?');
		expect(deviceInitial(undefined)).toBe('?');
	});
});
