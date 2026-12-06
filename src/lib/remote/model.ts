/**
 * Modèle de la télécommande distante (issue 216).
 *
 * La référence (`jellyfin-web@4be956d`) monte `components/remotecontrol` sur
 * `#/queue` et pilote `playbackManager` ; le serveur ne décrit pas de « session
 * distante » à part : c'est `GET /Sessions` qui donne l'état réel. Ici, tout
 * l'état affiché vient de ce DTO — aucune bascule optimiste locale.
 *
 * Une session est pilotable quand :
 * - le serveur la déclare `SupportsRemoteControl` ;
 * - ce n'est **pas** notre propre session (même `DeviceId`) ;
 * - elle porte un `Id` exploitable.
 *
 * Les commandes de navigation sont celles de `GeneralCommandType` que la
 * référence envoie (`MoveUp`, `Select`, `Back`…) ; `SupportedCommands` de la
 * session dit lesquelles accepter, comme `updateSupportedCommands` côté
 * référence.
 */
import type { SessionInfoDto } from '#lib/api/index.js';
import { formatRuntimeTicks } from '#lib/media-list/format.js';

/** Délai d'affichage d'un message, identique à `DeviceCard` de la référence. */
export const REMOTE_MESSAGE_TIMEOUT_MS = 5_000;

/** Pas des boutons de retour/avance, en secondes (référence : 10 s / 30 s). */
export const REMOTE_REWIND_SECONDS = 10;
export const REMOTE_FORWARD_SECONDS = 30;

/** 1 seconde = 10 000 000 ticks Jellyfin. */
export const TICKS_PER_SECOND = 10_000_000;

/** Nombre de crans du curseur de position (précision au millième). */
export const SEEK_STEPS = 1_000;

export interface RemoteTarget {
	readonly id: string;
	readonly deviceName: string;
	readonly clientLabel: string;
	readonly userName: string;
	/** Libellé d'une ligne du sélecteur : « Salon — Thomas ». */
	readonly label: string;
	readonly serverId: string;
	readonly mediaTitle: string;
	readonly mediaSubtitle: string;
	readonly hasMedia: boolean;
	readonly paused: boolean;
	readonly canSeek: boolean;
	readonly positionTicks: number | null;
	readonly durationTicks: number | null;
	readonly progressPermille: number;
	readonly supportedCommands: readonly string[];
}

function deviceLabel(session: SessionInfoDto): string {
	return session.DeviceName?.trim() || session.Client?.trim() || '';
}

export function targetLabel(session: SessionInfoDto): string {
	const parts = [deviceLabel(session), session.UserName?.trim()].filter((part): part is string =>
		Boolean(part)
	);
	return parts.join(' — ');
}

function mediaTitle(session: SessionInfoDto): string {
	const item = session.NowPlayingItem;
	return item?.Name ?? item?.SeriesName ?? item?.Album ?? '';
}

function mediaSubtitle(session: SessionInfoDto): string {
	const item = session.NowPlayingItem;
	if (!item) return '';

	const parts = [
		item.SeriesName ?? item.Album ?? item.Artists?.[0],
		item.IndexNumber != null ? String(item.IndexNumber) : undefined
	].filter((part): part is string => Boolean(part));

	return parts.join(' · ');
}

function finiteTicks(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Millième de progression, borné à [0, 1000] ; 0 sans durée connue. */
export function progressPermille(
	position: number | null | undefined,
	duration: number | null | undefined
): number {
	if (!duration || duration <= 0 || position == null || position < 0) return 0;
	return Math.min(SEEK_STEPS, Math.max(0, Math.round((position / duration) * SEEK_STEPS)));
}

/**
 * `true` si la session est une cible légitime : le serveur autorise la
 * télécommande et ce n'est pas notre propre appareil.
 */
export function isRemoteTarget(
	session: SessionInfoDto,
	ownDeviceId: string | null | undefined
): boolean {
	if (!session.Id) return false;
	if (session.SupportsRemoteControl !== true) return false;
	if (ownDeviceId && session.DeviceId === ownDeviceId) return false;
	return true;
}

export function toRemoteTarget(session: SessionInfoDto): RemoteTarget {
	const item = session.NowPlayingItem;
	const positionTicks = finiteTicks(session.PlayState?.PositionTicks);
	const durationTicks = finiteTicks(item?.RunTimeTicks);

	return {
		id: session.Id ?? '',
		deviceName: deviceLabel(session),
		clientLabel: [session.Client, session.ApplicationVersion].filter(Boolean).join(' '),
		userName: session.UserName?.trim() ?? '',
		label: targetLabel(session),
		serverId: session.ServerId ?? '',
		mediaTitle: mediaTitle(session),
		mediaSubtitle: mediaSubtitle(session),
		hasMedia: Boolean(item),
		paused: session.PlayState?.IsPaused === true,
		canSeek:
			session.PlayState?.CanSeek === true &&
			positionTicks !== null &&
			durationTicks !== null &&
			durationTicks > 0,
		positionTicks,
		durationTicks,
		progressPermille: progressPermille(positionTicks, durationTicks),
		supportedCommands: session.SupportedCommands ?? []
	};
}

const STATE_RANK = (target: RemoteTarget): number => {
	if (!target.hasMedia) return 2;
	return target.paused ? 1 : 0;
};

/** Cibles normalisées, les lectures en cours d'abord (comme le dashboard). */
export function buildRemoteTargets(
	sessions: readonly SessionInfoDto[] = [],
	ownDeviceId: string | null | undefined = null
): readonly RemoteTarget[] {
	return sessions
		.filter((session) => isRemoteTarget(session, ownDeviceId))
		.map(toRemoteTarget)
		.sort(
			(left, right) =>
				STATE_RANK(left) - STATE_RANK(right) ||
				left.label.localeCompare(right.label) ||
				left.id.localeCompare(right.id)
		);
}

/**
 * Sélection stable : on garde la session choisie tant qu'elle existe, sinon on
 * retombe sur la première cible (lecture en cours prioritaire).
 */
export function resolveTarget(
	targets: readonly RemoteTarget[],
	selectedId: string | null | undefined
): RemoteTarget | null {
	if (targets.length === 0) return null;
	return targets.find((target) => target.id === selectedId) ?? targets[0];
}

/** Une commande de navigation n'est proposée que si la session l'annonce. */
export function supportsCommand(target: RemoteTarget | null, command: string): boolean {
	return target?.supportedCommands.includes(command) === true;
}

export function positionLabel(target: RemoteTarget | null): string {
	return formatRuntimeTicks(target?.positionTicks ?? null);
}

export function durationLabel(target: RemoteTarget | null): string {
	return formatRuntimeTicks(target?.durationTicks ?? null);
}

/** Ticks après un déplacement relatif borné à la durée du média. */
export function shiftedTicks(target: RemoteTarget | null, seconds: number): number | null {
	if (!target || target.positionTicks === null || target.durationTicks === null) return null;
	const shifted = target.positionTicks + seconds * TICKS_PER_SECOND;
	return Math.min(target.durationTicks, Math.max(0, Math.round(shifted)));
}

/** Ticks correspondant au cran du curseur (millième). */
export function ticksFromPermille(target: RemoteTarget | null, permille: number): number | null {
	if (!target || target.durationTicks === null || target.durationTicks <= 0) return null;
	const clamped = Math.min(SEEK_STEPS, Math.max(0, permille));
	return Math.round((clamped / SEEK_STEPS) * target.durationTicks);
}
