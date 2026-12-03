/**
 * SyncPlay — lecture synchronisée en groupe (#41).
 *
 * Comportement de référence : `jellyfin-web@6d967b1`, `src/plugins/syncPlay/`.
 * Ce module reprend la machine d'état, l'horloge et la correction de dérive sans
 * copier le code JSX/JS de la référence ; il est piloté par un transport
 * injectable (l'adaptateur API vit dans `syncplay-transport.ts`) et par un pont
 * lecteur (la page vidéo branche `<video>` dessus).
 *
 * ## Horloge
 *
 * Une mesure est un aller-retour `requestSent → requestReceived` côté serveur
 * puis `responseSent → responseReceived` côté client. L'offset et le RTT sont
 * ceux de `TimeSync.js:37-52` :
 *
 * - `offset = ((requestReceived - requestSent) + (responseSent - responseReceived)) / 2`
 * - `rtt = (responseReceived - requestSent) - (responseSent - requestReceived)`
 *
 * La mesure au plus faible RTT parmi les huit dernières est retenue
 * (`TimeSync.js:11,100-107`) : un aller-retour lent fausse l'offset.
 *
 * ## Dérive
 *
 * Seuil de recalage par seek : `minDelaySkipToSync` = **400 ms**, valeur par
 * défaut de la référence (`PlaybackCore.js:60`). Le cooldown entre deux seeks
 * vaut `maxDelaySpeedToSync / 2` = 1500 ms (`PlaybackCore.js:54,584`). En
 * dessous du seuil, rien n'est touché ; après un seek, aucun nouveau seek n'est
 * émis avant la fin du cooldown — jamais de boucle.
 *
 * ## Commandes
 *
 * Une commande reçue est appliquée **une seule fois** : clé
 * `command|when|positionTicks|playlistItemId` mémorisée. Avant que l'horloge
 * soit prête, la dernière commande est mise en file (`Manager.js:255-280`) puis
 * rejouée au premier échange d'horloge réussi.
 */

/** Ticks Jellyfin par milliseconde (`Helper.TicksPerMillisecond`). */
export const TICKS_PER_MILLISECOND = 10_000;

/**
 * Seuil de recalage par seek, en ms.
 * `jellyfin-web@6d967b1/src/plugins/syncPlay/core/PlaybackCore.js:60` :
 * `this.minDelaySkipToSync = toFloat(getSetting('minDelaySkipToSync'), 400.0);`
 */
export const SYNC_PLAY_SKIP_TO_SYNC_MS = 400;

/**
 * `maxDelaySpeedToSync` par défaut, en ms (`PlaybackCore.js:54`). Le cooldown
 * de correction vaut sa moitié (`PlaybackCore.js:584`).
 */
export const SYNC_PLAY_MAX_DELAY_MS = 3_000;

/** Cooldown entre deux recalages, en ms (`maxDelaySpeedToSync / 2`). */
export const SYNC_PLAY_SYNC_COOLDOWN_MS = SYNC_PLAY_MAX_DELAY_MS / 2;

/** Nombre de mesures conservées (`TimeSync.js:11`). */
export const SYNC_PLAY_TRACKED_MEASUREMENTS = 8;

/** Cadence des trois premiers pings (`TimeSync.js:12-14`). */
export const SYNC_PLAY_GREEDY_INTERVAL_MS = 1_000;
export const SYNC_PLAY_IDLE_INTERVAL_MS = 60_000;
export const SYNC_PLAY_GREEDY_PING_COUNT = 3;

/** Fenêtre pendant laquelle un événement média est attribué à une commande distante. */
const REMOTE_ECHO_SUPPRESSION_MS = 500;

/** Nombre maximal de commandes mémorisées pour la déduplication. */
const APPLIED_COMMAND_MEMORY = 64;

export type SyncPlayState = 'outOfGroup' | 'list' | 'joined' | 'ready';

export type SyncPlayGroupState = 'Idle' | 'Waiting' | 'Paused' | 'Playing';

export type SyncPlayCommandType = 'Pause' | 'Unpause' | 'Seek' | 'Stop' | 'Next';

export interface SyncPlayGroupInfo {
	readonly groupId: string;
	readonly groupName: string;
	readonly state: SyncPlayGroupState;
	readonly participants: readonly string[];
	/** Heure serveur de la dernière mise à jour du groupe, en ms epoch. */
	readonly lastUpdatedAt: number | null;
}

export interface SyncPlayClockSample {
	readonly requestSent: number;
	readonly requestReceived: number;
	readonly responseSent: number;
	readonly responseReceived: number;
}

export interface SyncPlayCommand {
	readonly command: SyncPlayCommandType;
	/** Heure serveur d'exécution, en ms epoch. */
	readonly when: number;
	/** Heure serveur d'émission, en ms epoch. */
	readonly emittedAt?: number | null;
	readonly positionTicks?: number | null;
	readonly playlistItemId?: string | null;
}

export interface SyncPlayPlaybackStatus {
	readonly playing: boolean;
	readonly positionTicks: number;
	/** Heure serveur à laquelle `positionTicks` était vrai ; maintenant par défaut. */
	readonly when?: number | null;
	readonly playlistItemId?: string | null;
}

export interface SyncPlayPlayer {
	pause(): void;
	unpause(): void;
	seek(positionTicks: number): void;
	next(): void;
	stop(): void;
	getPositionTicks?(): number;
	isPlaying?(): boolean;
}

export interface SyncPlayScheduler {
	setTimeout(callback: () => void, delayMs: number): unknown;
	clearTimeout(handle: unknown): void;
	now(): number;
}

export const defaultSyncPlayScheduler: SyncPlayScheduler = {
	setTimeout(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clearTimeout(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	},
	now() {
		return Date.now();
	}
};

export type SyncPlayGroupUpdate =
	| { readonly type: 'GroupJoined'; readonly group: SyncPlayGroupInfo }
	| { readonly type: 'GroupLeft' }
	| { readonly type: 'NotInGroup' }
	| { readonly type: 'UserJoined'; readonly participant: string }
	| { readonly type: 'UserLeft'; readonly participant: string }
	| {
			readonly type: 'StateUpdate';
			readonly state?: SyncPlayGroupState | null;
			readonly reason?: string | null;
			readonly snapshot?: SyncPlayPlaybackStatus | null;
	  };

export interface SyncPlayTransportHandlers {
	onCommand?(command: SyncPlayCommand): void;
	onGroupUpdate?(update: SyncPlayGroupUpdate): void;
	onConnectionChange?(connected: boolean): void;
	onError?(error: unknown): void;
}

export interface SyncPlayTransport {
	listGroups(): Promise<readonly SyncPlayGroupInfo[]>;
	createGroup(groupName: string): Promise<SyncPlayGroupInfo>;
	joinGroup(groupId: string): Promise<SyncPlayGroupInfo>;
	leaveGroup(): Promise<void>;
	getGroup(groupId: string): Promise<SyncPlayGroupInfo>;
	ping(): Promise<SyncPlayClockSample>;
	sendPing(ping: number): Promise<void>;
	ready(status: SyncPlayPlaybackStatus): Promise<void>;
	pause(): Promise<void>;
	unpause(): Promise<void>;
	seek(positionTicks: number): Promise<void>;
	next(playlistItemId: string | null): Promise<void>;
	stop(): Promise<void>;
	subscribe(handlers: SyncPlayTransportHandlers): () => void;
}

export interface SyncPlaySnapshot {
	readonly state: SyncPlayState;
	readonly groups: readonly SyncPlayGroupInfo[];
	readonly group: SyncPlayGroupInfo | null;
	readonly participants: readonly string[];
	readonly ready: boolean;
	readonly connected: boolean;
	readonly clockOffset: number;
	readonly rtt: number;
	readonly driftMs: number;
	readonly lastCommand: SyncPlayCommand | null;
	readonly error: string | null;
}

export interface SyncPlayMachineOptions {
	readonly transport: SyncPlayTransport;
	readonly player?: SyncPlayPlayer;
	readonly scheduler?: SyncPlayScheduler;
	readonly now?: () => number;
	readonly skipToSyncMs?: number;
	readonly cooldownMs?: number;
	/** Désactive le polling automatique de l'horloge (tests, appel manuel). */
	readonly autoPing?: boolean;
}

const NO_OP_PLAYER: SyncPlayPlayer = {
	pause() {},
	unpause() {},
	seek() {},
	next() {},
	stop() {}
};

interface Measurement {
	readonly requestSent: number;
	readonly requestReceived: number;
	readonly responseSent: number;
	readonly responseReceived: number;
	readonly offset: number;
	readonly delay: number;
}

/**
 * Horloge client ↔ serveur : choix de la mesure au plus faible RTT.
 */
export class SyncPlayClock {
	#measurements: Measurement[] = [];
	#current: Measurement | null = null;

	get hasSample(): boolean {
		return this.#current !== null;
	}

	/** `remote - local`, en ms (`TimeSync.js:37-39`). */
	get offset(): number {
		return this.#current?.offset ?? 0;
	}

	/** Aller-retour complet, en ms (`TimeSync.js:44-46`). */
	get rtt(): number {
		return this.#current?.delay ?? 0;
	}

	/** Demi-aller-retour, arrondi (`TimeSync.js:51-53`). */
	get ping(): number {
		return Math.round(this.rtt / 2);
	}

	sample(sample: SyncPlayClockSample): void {
		const offset =
			(sample.requestReceived - sample.requestSent +
				(sample.responseSent - sample.responseReceived)) /
			2;
		const delay =
			sample.responseReceived - sample.requestSent -
			(sample.responseSent - sample.requestReceived);

		const measurement: Measurement = { ...sample, offset, delay };
		this.#measurements.push(measurement);
		if (this.#measurements.length > SYNC_PLAY_TRACKED_MEASUREMENTS) {
			this.#measurements.shift();
		}

		this.#current = [...this.#measurements].sort((a, b) => a.delay - b.delay)[0] ?? null;
	}

	/** Heure serveur vers heure locale (`remote - offset`). */
	remoteToLocal(remoteMs: number): number {
		return remoteMs - this.offset;
	}

	/** Heure locale vers heure serveur (`local + offset`). */
	localToRemote(localMs: number): number {
		return localMs + this.offset;
	}

	reset(): void {
		this.#measurements = [];
		this.#current = null;
	}
}

/**
 * Machine d'état SyncPlay. Une instance par page de lecture (ou par onglet) ;
 * `dispose()` détache le transport et arrête l'horloge.
 */
export class SyncPlayMachine {
	readonly #transport: SyncPlayTransport;
	readonly #player: SyncPlayPlayer;
	readonly #scheduler: SyncPlayScheduler;
	readonly #now: () => number;
	readonly #skipToSyncMs: number;
	readonly #cooldownMs: number;
	readonly #autoPing: boolean;

	readonly clock = new SyncPlayClock();

	#state: SyncPlayState = 'outOfGroup';
	#groups: readonly SyncPlayGroupInfo[] = [];
	#group: SyncPlayGroupInfo | null = null;
	#connected = true;
	#driftMs = 0;
	#error: string | null = null;
	#lastCommand: SyncPlayCommand | null = null;
	#queuedCommand: SyncPlayCommand | null = null;
	#appliedKeys: string[] = [];

	#localPlaying = true;
	#nextCorrectionAt = 0;
	#suppressLocalUntil = 0;
	#suppressedCommand: SyncPlayCommandType | null = null;

	#clockHandle: unknown = null;
	#commandHandle: unknown = null;
	#pings = 0;
	#pollingInterval = SYNC_PLAY_GREEDY_INTERVAL_MS;

	#unsubscribe: (() => void) | null = null;
	#listeners = new Set<() => void>();

	constructor(options: SyncPlayMachineOptions) {
		this.#transport = options.transport;
		this.#player = options.player ?? NO_OP_PLAYER;
		this.#scheduler = options.scheduler ?? defaultSyncPlayScheduler;
		this.#now = options.now ?? (() => this.#scheduler.now());
		this.#skipToSyncMs = options.skipToSyncMs ?? SYNC_PLAY_SKIP_TO_SYNC_MS;
		this.#cooldownMs = options.cooldownMs ?? SYNC_PLAY_SYNC_COOLDOWN_MS;
		this.#autoPing = options.autoPing ?? true;
	}

	get state(): SyncPlayState {
		return this.#state;
	}

	get groups(): readonly SyncPlayGroupInfo[] {
		return this.#groups;
	}

	get group(): SyncPlayGroupInfo | null {
		return this.#group;
	}

	get participants(): readonly string[] {
		return this.#group?.participants ?? [];
	}

	get ready(): boolean {
		return this.#state === 'ready';
	}

	get connected(): boolean {
		return this.#connected;
	}

	get clockOffset(): number {
		return this.clock.offset;
	}

	get rtt(): number {
		return this.clock.rtt;
	}

	get driftMs(): number {
		return this.#driftMs;
	}

	get lastCommand(): SyncPlayCommand | null {
		return this.#lastCommand;
	}

	get error(): string | null {
		return this.#error;
	}

	snapshot(): SyncPlaySnapshot {
		return {
			state: this.#state,
			groups: this.#groups,
			group: this.#group,
			participants: this.participants,
			ready: this.ready,
			connected: this.#connected,
			clockOffset: this.clock.offset,
			rtt: this.clock.rtt,
			driftMs: this.#driftMs,
			lastCommand: this.#lastCommand,
			error: this.#error
		};
	}

	/** Abonnement aux changements de snapshot (UI). */
	onChange(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => {
			this.#listeners.delete(listener);
		};
	}

	async listGroups(): Promise<readonly SyncPlayGroupInfo[]> {
		if (!this.#group) this.#state = 'list';
		this.#emit();

		try {
			this.#groups = await this.#transport.listGroups();
			this.#error = null;
		} catch (error) {
			this.#setError(error);
		}

		this.#emit();
		return this.#groups;
	}

	async createGroup(groupName: string): Promise<SyncPlayGroupInfo> {
		this.#subscribe();
		const group = await this.#transport.createGroup(groupName);
		this.#enterGroup(group);
		return group;
	}

	async joinGroup(groupId: string): Promise<SyncPlayGroupInfo> {
		this.#subscribe();
		const group = await this.#transport.joinGroup(groupId);
		this.#enterGroup(group);
		return group;
	}

	async leaveGroup(): Promise<void> {
		if (this.#group) {
			try {
				await this.#transport.leaveGroup();
			} catch (error) {
				this.#setError(error);
			}
		}
		this.#clearGroup();
		this.#state = 'outOfGroup';
		this.#emit();
	}

	/**
	 * Un échange d'horloge. Passe la machine à `ready` au premier succès et
	 * rejoue la commande mise en file.
	 */
	async pingClock(): Promise<SyncPlayClockSample> {
		try {
			const sample = await this.#transport.ping();
			this.clock.sample(sample);
			this.#connected = true;
			this.#error = null;

			await this.#transport.sendPing(this.clock.ping);

			if (this.#pings >= SYNC_PLAY_GREEDY_PING_COUNT) {
				this.#pollingInterval = SYNC_PLAY_IDLE_INTERVAL_MS;
			} else {
				this.#pings += 1;
			}

			if (this.#group && this.#state === 'joined') {
				this.#state = 'ready';
				const queued = this.#queuedCommand;
				this.#queuedCommand = null;
				if (queued) this.#applyCommand(queued);
			}
			this.#emit();
			return sample;
		} catch (error) {
			this.#connected = false;
			if (this.#state === 'ready') this.#state = 'joined';
			this.#setError(error);
			throw error;
		}
	}

	/**
	 * Initie ou constate l'état de la connexion. Une coupure ne touche jamais à
	 * la lecture locale et ne quitte pas le groupe : le serveur reste la source
	 * de vérité au retour.
	 */
	noteConnection(connected: boolean): void {
		this.#connected = connected;

		if (!connected) {
			if (this.#state === 'ready') this.#state = 'joined';
			this.#emit();
			return;
		}

		this.#emit();
		if (this.#autoPing && this.#group && this.#state === 'joined') {
			void this.pingClock().catch(() => undefined);
		}
	}

	/** Applique une commande reçue du serveur, une seule fois. */
	handleCommand(command: SyncPlayCommand): void {
		if (!this.#group) return;
		if (command.emittedAt != null && this.#group.lastUpdatedAt != null) {
			if (command.emittedAt < this.#group.lastUpdatedAt) return;
		}

		const key = this.#commandKey(command);
		if (this.#appliedKeys.includes(key)) return;
		this.#rememberCommandKey(key);

		if (this.#state !== 'ready') {
			this.#queuedCommand = command;
			this.#emit();
			return;
		}

		this.#applyCommand(command);
	}

	/** Applique l'état de lecture d'un groupe (rejoindre en cours, StateUpdate). */
	applyGroupState(status: SyncPlayPlaybackStatus): void {
		if (!this.#group) return;

		const now = this.#now();
		let positionTicks = status.positionTicks;
		if (status.playing && status.when != null) {
			positionTicks += (this.clock.localToRemote(now) - status.when) * TICKS_PER_MILLISECOND;
		}
		positionTicks = Math.max(0, Math.round(positionTicks));

		this.#lastCommand = {
			command: status.playing ? 'Unpause' : 'Pause',
			when: this.clock.localToRemote(now),
			positionTicks,
			playlistItemId: status.playlistItemId ?? null
		};

		this.#suppressLocalUntil = now + REMOTE_ECHO_SUPPRESSION_MS;
		this.#suppressedCommand = status.playing ? 'Unpause' : 'Pause';
		this.#player.seek(positionTicks);
		if (status.playing) {
			this.#localPlaying = true;
			this.#player.unpause();
		} else {
			this.#localPlaying = false;
			this.#player.pause();
		}
		this.#emit();
	}

	/** Mise à jour de groupe reçue du serveur. */
	handleGroupUpdate(update: SyncPlayGroupUpdate): void {
		switch (update.type) {
			case 'GroupJoined':
				this.#enterGroup(update.group);
				return;
			case 'GroupLeft':
			case 'NotInGroup':
				this.#clearGroup();
				this.#state = 'outOfGroup';
				break;
			case 'UserJoined':
				this.#setParticipants([
					...(this.#group?.participants ?? []),
					...(this.participants.includes(update.participant) ? [] : [update.participant])
				]);
				break;
			case 'UserLeft':
				this.#setParticipants(
					(this.#group?.participants ?? []).filter((name) => name !== update.participant)
				);
				break;
			case 'StateUpdate':
				if (update.state && this.#group) {
					this.#group = { ...this.#group, state: update.state };
				}
				if (update.snapshot) this.applyGroupState(update.snapshot);
				break;
		}
		this.#emit();
	}

	/**
	 * Progression du lecteur : correction de dérive si le groupe joue.
	 * `positionTicks` est la position locale relevée à `now`.
	 */
	noteTimeUpdate(positionTicks: number, now = this.#now()): void {
		if (this.#state !== 'ready' || !this.#localPlaying) return;

		const last = this.#lastCommand;
		if (!last || last.command !== 'Unpause' || last.positionTicks == null) return;

		const serverTicks =
			last.positionTicks + (this.clock.localToRemote(now) - last.when) * TICKS_PER_MILLISECOND;
		this.#driftMs = (serverTicks - positionTicks) / TICKS_PER_MILLISECOND;

		if (Math.abs(this.#driftMs) < this.#skipToSyncMs) {
			this.#emit();
			return;
		}
		if (now < this.#nextCorrectionAt) {
			this.#emit();
			return;
		}

		this.#nextCorrectionAt = now + this.#cooldownMs;
		this.#suppressLocalUntil = now + REMOTE_ECHO_SUPPRESSION_MS;
		this.#suppressedCommand = 'Seek';
		this.#player.seek(Math.round(serverTicks));
		this.#emit();
	}

	/** Met à jour l'état local sans émettre de commande (pont média). */
	setLocalPlaybackState(playing: boolean, positionTicks?: number): void {
		this.#localPlaying = playing;
		if (typeof positionTicks === 'number') this.noteTimeUpdate(positionTicks);
	}

	/** Envoie une commande locale (action utilisateur). */
	requestPause(): void {
		if (!this.#canEmit()) return;
		const now = this.#now();
		this.#suppressLocalUntil = now + REMOTE_ECHO_SUPPRESSION_MS;
		this.#suppressedCommand = 'Pause';
		this.#localPlaying = false;
		this.#player.pause();
		void this.#call(() => this.#transport.pause());
	}

	requestUnpause(): void {
		if (!this.#canEmit()) return;
		void this.#call(() => this.#transport.unpause());
	}

	requestSeek(positionTicks: number): void {
		if (!this.#canEmit()) return;
		void this.#call(() => this.#transport.seek(positionTicks));
	}

	requestNext(playlistItemId?: string | null): void {
		if (!this.#canEmit()) return;
		const id = playlistItemId ?? this.#lastCommand?.playlistItemId ?? null;
		void this.#call(() => this.#transport.next(id));
	}

	requestStop(): void {
		if (!this.#canEmit()) return;
		void this.#call(() => this.#transport.stop());
	}

	/**
	 * Relaie une commande détectée sur le média local. Ignorée pendant la
	 * fenêtre qui suit une commande distante, pour éviter l'écho en boucle.
	 */
	notifyLocalCommand(command: SyncPlayCommandType, positionTicks?: number | null): void {
		if (!this.#canEmit()) return;
		if (this.#now() < this.#suppressLocalUntil && this.#suppressedCommand === command) return;

		switch (command) {
			case 'Pause':
				this.#localPlaying = false;
				void this.#call(() => this.#transport.pause());
				break;
			case 'Unpause':
				this.#localPlaying = true;
				void this.#call(() => this.#transport.unpause());
				break;
			case 'Seek':
				if (typeof positionTicks === 'number') {
					void this.#call(() => this.#transport.seek(positionTicks));
				}
				break;
			case 'Next':
				this.requestNext();
				break;
			case 'Stop':
				void this.#call(() => this.#transport.stop());
				break;
		}
	}

	startClock(): void {
		if (this.#clockHandle !== null) return;
		this.#pings = 0;
		this.#pollingInterval = SYNC_PLAY_GREEDY_INTERVAL_MS;
		this.#schedulePing(0);
	}

	stopClock(): void {
		if (this.#clockHandle !== null) {
			this.#scheduler.clearTimeout(this.#clockHandle);
			this.#clockHandle = null;
		}
	}

	dispose(): void {
		this.stopClock();
		if (this.#commandHandle !== null) {
			this.#scheduler.clearTimeout(this.#commandHandle);
			this.#commandHandle = null;
		}
		this.#unsubscribe?.();
		this.#unsubscribe = null;
		this.#listeners.clear();
	}

	/** Ouvre le WebSocket SyncPlay au premier engagement seulement : un simple
	 * écran de lecture sans groupe n'ouvre pas de socket (aucun bruit console). */
	#subscribe(): void {
		if (this.#unsubscribe) return;
		this.#unsubscribe = this.#transport.subscribe({
			onCommand: (command) => this.handleCommand(command),
			onGroupUpdate: (update) => this.handleGroupUpdate(update),
			onConnectionChange: (connected) => this.noteConnection(connected),
			onError: (error) => this.#setError(error)
		});
	}

	#canEmit(): boolean {
		return this.#group !== null && this.#state === 'ready';
	}

	async #call(operation: () => Promise<void>): Promise<void> {
		try {
			await operation();
			this.#error = null;
		} catch (error) {
			this.#setError(error);
		}
	}

	#enterGroup(group: SyncPlayGroupInfo): void {
		// Le serveur renvoie `GroupJoined` pour le groupe déjà rejoint : ne pas
		// réinitialiser l'horloge ni la commande en file (`Manager.js:enableSyncPlay`
		// sort tôt quand l'identifiant est identique).
		if (this.#group?.groupId === group.groupId) {
			const ready = this.#state === 'ready';
			this.#group = group;
			this.#state = ready ? 'ready' : 'joined';
			this.#emit();
			return;
		}

		this.#group = group;
		this.#state = 'joined';
		this.#error = null;
		this.#connected = true;
		this.#queuedCommand = null;
		this.#lastCommand = null;
		this.#driftMs = 0;
		this.#appliedKeys = [];
		this.#nextCorrectionAt = 0;

		this.#emit();
		if (this.#autoPing) {
			this.stopClock();
			this.startClock();
		}
	}

	#clearGroup(): void {
		this.stopClock();
		this.#unsubscribe?.();
		this.#unsubscribe = null;
		if (this.#commandHandle !== null) {
			this.#scheduler.clearTimeout(this.#commandHandle);
			this.#commandHandle = null;
		}
		this.#group = null;
		this.#groups = [];
		this.#state = 'outOfGroup';
		this.#lastCommand = null;
		this.#queuedCommand = null;
		this.#appliedKeys = [];
		this.#driftMs = 0;
		this.#nextCorrectionAt = 0;
	}

	#setParticipants(participants: readonly string[]): void {
		if (!this.#group) return;
		this.#group = { ...this.#group, participants };
	}

	#commandKey(command: SyncPlayCommand): string {
		return [
			command.command,
			command.when,
			command.positionTicks ?? '',
			command.playlistItemId ?? ''
		].join('|');
	}

	#rememberCommandKey(key: string): void {
		this.#appliedKeys.push(key);
		if (this.#appliedKeys.length > APPLIED_COMMAND_MEMORY) this.#appliedKeys.shift();
	}

	#applyCommand(command: SyncPlayCommand): void {
		if (this.#commandHandle !== null) {
			this.#scheduler.clearTimeout(this.#commandHandle);
			this.#commandHandle = null;
		}

		this.#lastCommand = command;
		const whenLocal = this.clock.remoteToLocal(command.when);
		const delay = Math.max(0, whenLocal - this.#now());

		this.#commandHandle = this.#scheduler.setTimeout(() => {
			this.#commandHandle = null;
			this.#execute(command);
		}, delay);

		this.#emit();
	}

	#execute(command: SyncPlayCommand): void {
		const now = this.#now();
		this.#suppressLocalUntil = now + REMOTE_ECHO_SUPPRESSION_MS;
		this.#suppressedCommand = command.command;

		switch (command.command) {
			case 'Pause': {
				this.#localPlaying = false;
				this.#player.pause();
				if (command.positionTicks != null) {
					const current = this.#player.getPositionTicks?.() ?? 0;
					if (
						Math.abs(current - command.positionTicks) >=
						this.#skipToSyncMs * TICKS_PER_MILLISECOND
					) {
						this.#player.seek(command.positionTicks);
					}
				}
				break;
			}
			case 'Unpause': {
				this.#localPlaying = true;
				const target =
					command.positionTicks != null
						? command.positionTicks +
							(this.clock.localToRemote(now) - command.when) * TICKS_PER_MILLISECOND
						: null;
				if (target != null) {
					const current = this.#player.getPositionTicks?.() ?? 0;
					if (
						Math.abs(target - current) >=
						this.#skipToSyncMs * TICKS_PER_MILLISECOND
					) {
						this.#player.seek(Math.round(target));
					}
				}
				this.#player.unpause();
				break;
			}
			case 'Seek': {
				if (command.positionTicks != null) {
					this.#localPlaying = false;
					this.#player.pause();
					this.#player.seek(command.positionTicks);
				}
				break;
			}
			case 'Stop':
				this.#localPlaying = false;
				this.#player.stop();
				break;
			case 'Next':
				this.#player.next();
				break;
		}

		this.#emit();
	}

	#schedulePing(delayMs: number): void {
		this.#clockHandle = this.#scheduler.setTimeout(() => {
			this.#clockHandle = null;
			void this.pingClock()
				.catch(() => undefined)
				.finally(() => {
					if (this.#group && this.#state !== 'outOfGroup') {
						this.#schedulePing(this.#pollingInterval);
					}
				});
		}, delayMs);
	}

	#setError(error: unknown): void {
		this.#error = error instanceof Error ? error.message : String(error);
		this.#emit();
	}

	#emit(): void {
		for (const listener of this.#listeners) {
			try {
				listener();
			} catch {
				// Un listener d'UI ne doit jamais casser la machine.
			}
		}
	}
}
