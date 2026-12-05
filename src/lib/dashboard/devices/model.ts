/**
 * Modèle de l'écran `#/dashboard/devices` (#64) : appareils connus du serveur.
 *
 * La référence (`jellyfin-web@6d967b1`) est `routes/devices/index.tsx` +
 * `features/devices` : table `DeviceInfoDto` paginée par 25, colonnes
 * dernière activité / nom (éditable) / application / utilisateur, filtres de
 * colonne côté client, et actions modifier/supprimer.
 */
import type { DeviceInfoDto } from '#lib/api/index.js';

/** Taille de page de la référence (`initialState.pagination.pageSize`). */
export const DEVICES_PAGE_SIZE = 25;

/** Nom affiché : `CustomName` prioritaire, comme l'accesseur de la référence. */
export function deviceDisplayName(device: DeviceInfoDto): string {
	const custom = device.CustomName?.trim();
	if (custom) return custom;

	return device.Name?.trim() ?? '';
}

/** Colonne application : `AppName` et `AppVersion` joints, valeurs absentes ignorées. */
export function deviceApp(device: DeviceInfoDto): string {
	return [device.AppName, device.AppVersion]
		.filter((value): value is string => typeof value === 'string' && value.length > 0)
		.join(' ');
}

/**
 * `hasChanged` de `onEditingRowSave` : compare à `CustomName` quand il existe,
 * sinon au nom technique. Le nom est toujours comparé après `trim()`.
 */
export function hasNameChanged(device: DeviceInfoDto, input: string): boolean {
	const name = input.trim();
	const current = device.CustomName ?? device.Name ?? '';
	return name !== current.trim();
}

/** Valeur envoyée à `updateDevice` : un nom vide efface le nom personnalisé. */
export function customNameFor(input: string): string | undefined {
	const name = input.trim();
	return name.length > 0 ? name : undefined;
}

export interface DeviceFilters {
	readonly name: string;
	readonly app: string;
	readonly user: string;
	readonly from: string;
	readonly to: string;
}

export const EMPTY_DEVICE_FILTERS: DeviceFilters = {
	name: '',
	app: '',
	user: '',
	from: '',
	to: ''
};

function includesText(haystack: string, needle: string): boolean {
	return haystack.toLocaleLowerCase().includes(needle.toLocaleLowerCase());
}

function timestamp(value: string | null | undefined): number | undefined {
	if (!value) return undefined;
	const parsed = Date.parse(value);
	return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Filtres de colonne de la référence, appliqués côté client : nom (`Name`),
 * application (`App`), utilisateur (`multi-select`) et plage de dernière
 * activité (`datetime-range`).
 */
export function filterDevices(
	devices: readonly DeviceInfoDto[],
	filters: DeviceFilters
): DeviceInfoDto[] {
	const name = filters.name.trim();
	const app = filters.app.trim();
	const user = filters.user.trim();
	const from = filters.from ? Date.parse(filters.from) : undefined;
	const to = filters.to ? Date.parse(filters.to) : undefined;

	return devices.filter((device) => {
		if (name && !includesText(deviceDisplayName(device), name)) return false;
		if (app && !includesText(deviceApp(device), app)) return false;
		if (user && device.LastUserName !== user) return false;

		const activity = timestamp(device.DateLastActivity);
		if (from !== undefined && !Number.isNaN(from) && (activity ?? 0) < from) return false;
		if (to !== undefined && !Number.isNaN(to) && (activity ?? 0) > to) return false;

		return true;
	});
}

export function pageOf<T>(items: readonly T[], pageIndex: number): T[] {
	return items.slice(pageIndex * DEVICES_PAGE_SIZE, (pageIndex + 1) * DEVICES_PAGE_SIZE);
}

/** Bornes affichées de la page courante (1-based, vides quand il n'y a rien). */
export function pageRange(
	startIndex: number,
	count: number,
	total: number
): { readonly start: number; readonly end: number } {
	if (count <= 0) return { start: 0, end: 0 };
	return { start: startIndex + 1, end: Math.min(startIndex + count, total) };
}

/** Date `Pp` de la référence, en `Intl` : date moyenne + heure courte. */
export function formatDeviceDate(value: string | undefined, locale: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short'
	}).format(date);
}

/** L'appareil courant ne peut pas être supprimé (action désactivée). */
export function isCurrentDevice(device: DeviceInfoDto, currentDeviceId: string | null): boolean {
	return Boolean(currentDeviceId && device.Id && device.Id === currentDeviceId);
}

/**
 * Clé d'`#each` d'une ligne. `GET /Devices` renvoie **une ligne par session** :
 * un même `DeviceId` (`parity-sveltefin`) apparaît une fois par compte connecté,
 * avec le même `Id`. Une clé sur `Id` seul lève donc `each_key_duplicate` sur un
 * vrai serveur ; la paire (appareil, dernier utilisateur) est unique et l'index
 * départage d'éventuelles sessions identiques.
 */
export function deviceRowKey(device: DeviceInfoDto, index: number): string {
	return `${device.Id ?? ''}|${device.LastUserId ?? ''}|${index}`;
}
