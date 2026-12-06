/**
 * Réception des commandes de télécommande (issue 216, côté cible).
 *
 * La référence applique les messages WebSocket `GeneralCommand` et `Playstate`
 * (`src/scripts/serverNotifications.js`) à `playbackManager` et `inputManager`.
 * Ici, le même flux passe par ce module : il choisit le lecteur local qui
 * possède la sortie (`PlaybackSession.active`), y applique la commande et
 * retourne ce qu'il a réellement fait.
 *
 * Frontière de sécurité : le serveur envoie chaque commande sur le socket de la
 * session visée. Quand le message porte malgré tout un `DeviceId` (ou un
 * `SessionId` quand on le connaît), une valeur qui n'est pas la nôtre fait
 * refuser la commande — jamais d'action sur une commande destinée à un autre
 * appareil. Sans ces champs, le ciblage par socket reste la garantie.
 *
 * Aucun média n'est créé ici : seuls des contrôles sont appelés.
 */
import type { GeneralCommand, PlaystateRequest } from '#lib/api/index.js';
import {
	getPlaybackSession,
	type PlaybackSessionKind
} from '#lib/playback/playback-session.svelte.js';

export type RemotePlayerKind = 'video' | 'audio';

/** Résultat explicite d'une commande reçue, pour les tests et le diagnostic. */
export type RemoteCommandOutcome =
	'applied' | 'no-player' | 'other-device' | 'unsupported' | 'malformed';

/** Contrôles minimaux qu'un lecteur local expose à la télécommande. */
export interface RemotePlayer {
	readonly kind: RemotePlayerKind;
	pause(): void;
	unpause(): void;
	stop(): void;
	seek(positionTicks: number): void;
	next?(): void;
	previous?(): void;
	getPositionTicks(): number;
	isPlaying(): boolean;
	getVolume?(): number;
	setVolume?(volume: number): void;
	getMuted?(): boolean;
	setMuted?(muted: boolean): void;
	toggleMute?(): void;
}

/** Identité de cette session, pour refuser une commande adressée ailleurs. */
export interface RemoteTargetIdentity {
	readonly deviceId?: string | null;
	readonly sessionId?: string | null;
}

/**
 * Champs d'adressage facultatifs ajoutés par certains serveurs/proxys au corps
 * du message. Le message Jellyfin standard n'en porte pas : le ciblage se fait
 * alors par la connexion WebSocket de la session.
 */
export type AddressedCommand<T> = T & {
	readonly DeviceId?: string;
	readonly SessionId?: string;
};

/** Message à afficher sur ce client (`DisplayMessage`). */
export interface RemoteDisplayMessage {
	readonly header: string;
	readonly text: string;
	/** Délai avant fermeture automatique ; `null` sans valeur fournie. */
	readonly timeoutMs: number | null;
}

export interface RemoteReceiverOptions {
	/** Type de sortie locale active ; `PlaybackSession` par défaut. */
	readonly getActiveKind?: () => PlaybackSessionKind | null;
}

interface PayloadIdentity {
	readonly deviceId?: string;
	readonly sessionId?: string;
}

function payloadIdentity(data: unknown): PayloadIdentity {
	if (typeof data !== 'object' || data === null) return {};
	const record = data as { DeviceId?: unknown; SessionId?: unknown };
	return {
		deviceId:
			typeof record.DeviceId === 'string' && record.DeviceId.length > 0
				? record.DeviceId
				: undefined,
		sessionId:
			typeof record.SessionId === 'string' && record.SessionId.length > 0
				? record.SessionId
				: undefined
	};
}

function isForAnotherClient(data: unknown, identity: RemoteTargetIdentity): boolean {
	const payload = payloadIdentity(data);
	if (payload.deviceId && identity.deviceId && payload.deviceId !== identity.deviceId) {
		return true;
	}
	if (payload.sessionId && identity.sessionId && payload.sessionId !== identity.sessionId) {
		return true;
	}
	return false;
}

function finiteVolume(value: number | undefined): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value)) return null;
	return Math.min(1, Math.max(0, value));
}

export class RemoteReceiver {
	readonly #players = new Map<RemotePlayerKind, RemotePlayer>();
	readonly #getActiveKind: () => PlaybackSessionKind | null;

	constructor(options: RemoteReceiverOptions = {}) {
		this.#getActiveKind = options.getActiveKind ?? (() => getPlaybackSession().active);
	}

	/** Enregistre un lecteur local ; retourne le désabonnement. */
	register(player: RemotePlayer): () => void {
		this.#players.set(player.kind, player);

		return () => {
			if (this.#players.get(player.kind) === player) this.#players.delete(player.kind);
		};
	}

	/** Lecteur qui possède la sortie locale, `null` si rien ne joue. */
	active(): RemotePlayer | null {
		const kind = this.#getActiveKind();
		if (kind !== 'video' && kind !== 'audio') return null;
		return this.#players.get(kind) ?? null;
	}

	/** Applique un message `Playstate` (pause, reprise, seek, arrêt…). */
	applyPlaystate(
		request: AddressedCommand<PlaystateRequest> | null | undefined,
		identity: RemoteTargetIdentity
	): RemoteCommandOutcome {
		if (!request) return 'malformed';
		if (isForAnotherClient(request, identity)) return 'other-device';

		const command = request.Command;
		if (!command) return 'malformed';

		const player = this.active();
		if (!player) return 'no-player';

		switch (command) {
			case 'Pause':
				player.pause();
				return 'applied';
			case 'Unpause':
				player.unpause();
				return 'applied';
			case 'PlayPause':
				if (player.isPlaying()) player.pause();
				else player.unpause();
				return 'applied';
			case 'Stop':
				player.stop();
				return 'applied';
			case 'Seek': {
				const ticks = request.SeekPositionTicks;
				if (typeof ticks !== 'number' || !Number.isFinite(ticks) || ticks < 0) {
					return 'malformed';
				}
				player.seek(Math.round(ticks));
				return 'applied';
			}
			case 'NextTrack':
				if (!player.next) return 'unsupported';
				player.next();
				return 'applied';
			case 'PreviousTrack':
				if (!player.previous) return 'unsupported';
				player.previous();
				return 'applied';
			// `Rewind`/`FastForward` dépendent du modèle de volume et de saut de
			// l'écran cible (la référence passe par `inputManager`) : non appliqués.
			case 'Rewind':
			case 'FastForward':
			default:
				return 'unsupported';
		}
	}

	/**
	 * Applique un message `GeneralCommand`. `onMessage` reçoit les demandes
	 * `DisplayMessage` (affichage possible même sans lecture en cours).
	 */
	applyGeneralCommand(
		command: AddressedCommand<GeneralCommand> | null | undefined,
		identity: RemoteTargetIdentity,
		onMessage?: (message: RemoteDisplayMessage) => void
	): RemoteCommandOutcome {
		if (!command) return 'malformed';
		if (isForAnotherClient(command, identity)) return 'other-device';

		const name = command.Name as string;
		if (!name) return 'malformed';
		const args = command.Arguments ?? {};

		if (name === 'DisplayMessage') {
			const text = (args.Text ?? '').trim();
			if (!text) return 'malformed';
			const header = (args.Header ?? '').trim();
			const parsedTimeout = Number.parseInt(args.TimeoutMs ?? '', 10);
			const timeoutMs =
				Number.isFinite(parsedTimeout) && parsedTimeout > 0
					? Math.min(parsedTimeout, 60_000)
					: null;
			onMessage?.({ header, text, timeoutMs });
			return 'applied';
		}

		const player = this.active();
		if (!player) return 'no-player';

		switch (name) {
			case 'Play':
				player.unpause();
				return 'applied';
			// Noms non annoncés par `GeneralCommandType` mais parfois poussés par
			// les proxys : même sémantique que `Playstate`.
			case 'Pause':
				player.pause();
				return 'applied';
			case 'Unpause':
				player.unpause();
				return 'applied';
			case 'Stop':
				player.stop();
				return 'applied';
			case 'ToggleMute':
				if (player.toggleMute) {
					player.toggleMute();
					return 'applied';
				}
				if (player.setMuted && player.getMuted) {
					player.setMuted(!player.getMuted());
					return 'applied';
				}
				return 'unsupported';
			case 'Mute':
			case 'Unmute': {
				if (!player.setMuted) return 'unsupported';
				player.setMuted(name === 'Mute');
				return 'applied';
			}
			case 'SetVolume': {
				const percent = Number.parseInt(args.Volume ?? '', 10);
				if (!Number.isFinite(percent)) return 'malformed';
				if (!player.setVolume) return 'unsupported';
				player.setVolume(Math.min(1, Math.max(0, percent / 100)));
				return 'applied';
			}
			case 'VolumeUp':
			case 'VolumeDown': {
				if (!player.setVolume || !player.getVolume) return 'unsupported';
				const current = finiteVolume(player.getVolume());
				if (current === null) return 'unsupported';
				const delta = name === 'VolumeUp' ? 0.1 : -0.1;
				player.setVolume(Math.min(1, Math.max(0, current + delta)));
				return 'applied';
			}
			// Pas de cible de saisie fiable sur un écran TV (la référence écrit dans
			// `focusManager`) : la commande est reçue, jamais appliquée à moitié.
			case 'SendString':
			default:
				return 'unsupported';
		}
	}
}

let singleton: RemoteReceiver | null = null;

/** Instance partagée par les lecteurs locaux et le canal WebSocket. */
export function getRemoteReceiver(): RemoteReceiver {
	singleton ??= new RemoteReceiver();
	return singleton;
}

/** Remplace l'instance partagée (tests) ; `null` réinitialise. */
export function setRemoteReceiver(receiver: RemoteReceiver | null): void {
	singleton = receiver;
}
