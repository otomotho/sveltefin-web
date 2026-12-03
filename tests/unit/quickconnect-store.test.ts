import { describe, expect, it } from 'bun:test';

import {
	ApiRequestError,
	type AuthenticationResult,
	type JellyfinApiClient
} from '#lib/api/index.js';
import {
	QUICK_CONNECT_CODE_LIFETIME_MS,
	QUICK_CONNECT_MAX_POLL_FAILURES,
	QUICK_CONNECT_POLL_INTERVAL_MS,
	QuickConnectStore,
	type QuickConnectScheduler
} from '#lib/quickconnect/store.svelte.js';

const SECRET = 'secret-abc';
const CODE = '482913';

/** Ordonnanceur manuel : chaque palier du polling est déclenché par le test. */
class ManualScheduler implements QuickConnectScheduler {
	#queue: Array<{ handle: symbol; callback: () => void; delayMs: number }> = [];

	get pending(): number {
		return this.#queue.length;
	}

	get delays(): number[] {
		return this.#queue.map((entry) => entry.delayMs);
	}

	set(callback: () => void, delayMs: number): unknown {
		const handle = Symbol('timer');
		this.#queue.push({ handle, callback, delayMs });
		return handle;
	}

	clear(handle: unknown): void {
		this.#queue = this.#queue.filter((entry) => entry.handle !== handle);
	}

	/** Déclenche le prochain palier et laisse ses promesses se résoudre. */
	async runNext(): Promise<void> {
		const next = this.#queue.shift();
		if (!next) throw new Error('Aucun timer en attente.');
		next.callback();
		await flush();
	}
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

interface FakeClient {
	initiate: number;
	polls: Array<string | undefined>;
	exchanges: string[];
	initiateQuickConnect: () => Promise<{ Secret: string; Code: string; Authenticated: boolean }>;
	getQuickConnectState: (
		secret: string,
		options?: { signal?: AbortSignal }
	) => Promise<{ Secret?: string; Code?: string; Authenticated?: boolean }>;
	authenticateWithQuickConnect: (secret: string) => Promise<AuthenticationResult>;
}

function fakeClient(overrides: Partial<FakeClient> = {}): {
	client: FakeClient;
	api: JellyfinApiClient;
} {
	const client: FakeClient = {
		initiate: 0,
		polls: [],
		exchanges: [],
		async initiateQuickConnect() {
			client.initiate += 1;
			return { Secret: SECRET, Code: CODE, Authenticated: false };
		},
		async getQuickConnectState(secret) {
			client.polls.push(secret);
			return { Secret: SECRET, Code: CODE, Authenticated: false };
		},
		async authenticateWithQuickConnect(secret) {
			client.exchanges.push(secret);
			return {
				AccessToken: 'token-from-quick-connect',
				ServerId: 'server-1',
				User: { Id: 'user-1', Name: 'thomas' }
			};
		},
		...overrides
	};

	return { client, api: client as unknown as JellyfinApiClient };
}

interface HarnessOptions {
	readonly scheduler?: ManualScheduler;
	readonly now?: () => number;
	readonly onApproved?: (result: AuthenticationResult) => void | Promise<void>;
}

function createStore(api: JellyfinApiClient | null, options: HarnessOptions = {}) {
	const scheduler = options.scheduler ?? new ManualScheduler();
	const store = new QuickConnectStore({
		client: api,
		scheduler,
		now: options.now ?? (() => 0),
		onApproved: options.onApproved
	});

	return { store, scheduler };
}

describe('store QuickConnect — initiation', () => {
	it('expose le code à six chiffres et le secret, puis planifie le premier poll', async () => {
		const { api } = fakeClient();
		const { store, scheduler } = createStore(api);

		await store.start();

		expect(store.phase).toBe('waiting');
		expect(store.code).toBe(CODE);
		expect(scheduler.delays).toEqual([QUICK_CONNECT_POLL_INTERVAL_MS]);
		store.dispose();
	});

	it('sans serveur configuré, échoue sans requête et sans timer', async () => {
		const { store, scheduler } = createStore(null);

		await store.start();

		expect(store.phase).toBe('error');
		expect(store.failure).toBe('unavailable');
		expect(scheduler.pending).toBe(0);
	});

	it('un 401 à l’initiation signifie « connexion rapide désactivée »', async () => {
		const { api } = fakeClient({
			async initiateQuickConnect() {
				throw new ApiRequestError('unauthorized', '/QuickConnect/Initiate', { status: 401 });
			}
		});
		const { store, scheduler } = createStore(api);

		await store.start();

		expect(store.phase).toBe('disabled');
		expect(scheduler.pending).toBe(0);
	});

	it('une réponse initiée sans code valide est une erreur, pas un état d’attente', async () => {
		const { api } = fakeClient({
			async initiateQuickConnect() {
				return { Secret: SECRET, Code: '12', Authenticated: false };
			}
		});
		const { store } = createStore(api);

		await store.start();

		expect(store.phase).toBe('error');
		expect(store.code).toBeNull();
	});
});

describe('store QuickConnect — polling borné', () => {
	it('ré-interroge à l’intervalle de la référence tant que rien n’est approuvé', async () => {
		const { client, api } = fakeClient();
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();
		await scheduler.runNext();

		expect(client.polls).toEqual([SECRET, SECRET]);
		expect(scheduler.delays).toEqual([QUICK_CONNECT_POLL_INTERVAL_MS]);
		expect(store.phase).toBe('waiting');
		store.dispose();
	});

	it('s’arrête à la durée de vie du code (10 min) sans attendre le 404 du serveur', async () => {
		const { client, api } = fakeClient();
		let now = 0;
		const { store, scheduler } = createStore(api, { now: () => now });
		await store.start();

		now = QUICK_CONNECT_CODE_LIFETIME_MS + 1;
		await scheduler.runNext();

		expect(store.phase).toBe('expired');
		expect(scheduler.pending).toBe(0);
		expect(client.polls).toEqual([]);
	});

	it('un 404 pendant le polling est une expiration immédiate, sans nouvel appel', async () => {
		const { api } = fakeClient({
			async getQuickConnectState() {
				throw new ApiRequestError('notFound', '/QuickConnect/Connect', { status: 404 });
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();

		expect(store.phase).toBe('expired');
		expect(scheduler.pending).toBe(0);
	});

	it('un 401 pendant le polling arrête tout : connexion rapide désactivée', async () => {
		const { api } = fakeClient({
			async getQuickConnectState() {
				throw new ApiRequestError('unauthorized', '/QuickConnect/Connect', { status: 401 });
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();

		expect(store.phase).toBe('disabled');
		expect(scheduler.pending).toBe(0);
	});

	it('ne boucle pas sur un 5xx : trois échecs consécutifs puis arrêt', async () => {
		const { client, api } = fakeClient({
			async getQuickConnectState(secret) {
				client.polls.push(secret);
				throw new ApiRequestError('server', '/QuickConnect/Connect', { status: 503 });
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		for (let attempt = 0; attempt < QUICK_CONNECT_MAX_POLL_FAILURES; attempt += 1) {
			await scheduler.runNext();
		}

		expect(client.polls).toHaveLength(QUICK_CONNECT_MAX_POLL_FAILURES);
		expect(store.phase).toBe('error');
		expect(store.failure).toBe('network');
		expect(scheduler.pending).toBe(0);
	});

	it('un succès après un échec remet le compteur à zéro', async () => {
		let failing = true;
		const { client, api } = fakeClient({
			async getQuickConnectState(secret) {
				client.polls.push(secret);
				if (failing) throw new ApiRequestError('server', '/QuickConnect/Connect', { status: 500 });
				return { Secret: SECRET, Code: CODE, Authenticated: false };
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();
		failing = false;
		await scheduler.runNext();

		expect(store.phase).toBe('waiting');
		expect(scheduler.delays).toEqual([QUICK_CONNECT_POLL_INTERVAL_MS]);
		store.dispose();
	});
});

describe('store QuickConnect — succès et refus', () => {
	it('approuvé : échange le secret, notifie l’appelant une seule fois, sans timer résiduel', async () => {
		const { client, api } = fakeClient({
			async getQuickConnectState(secret) {
				client.polls.push(secret);
				return { Secret: SECRET, Code: CODE, Authenticated: true };
			}
		});
		const approved: AuthenticationResult[] = [];
		const { store, scheduler } = createStore(api, {
			onApproved: (result) => {
				approved.push(result);
			}
		});
		await store.start();

		await scheduler.runNext();

		expect(client.polls).toEqual([SECRET]);
		expect(client.exchanges).toEqual([SECRET]);
		expect(approved).toHaveLength(1);
		expect(approved[0]?.AccessToken).toBe('token-from-quick-connect');
		expect(store.phase).toBe('success');
		expect(scheduler.pending).toBe(0);
	});

	it('un 403 à l’échange est un refus explicite, sans nouvel appel', async () => {
		const { api } = fakeClient({
			async getQuickConnectState() {
				return { Secret: SECRET, Code: CODE, Authenticated: true };
			},
			async authenticateWithQuickConnect() {
				throw new ApiRequestError('server', '/Users/AuthenticateWithQuickConnect', { status: 403 });
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();

		expect(store.phase).toBe('refused');
		expect(scheduler.pending).toBe(0);
	});

	it('un 404 à l’échange est une expiration (secret déjà retiré)', async () => {
		const { api } = fakeClient({
			async getQuickConnectState() {
				return { Secret: SECRET, Code: CODE, Authenticated: true };
			},
			async authenticateWithQuickConnect() {
				throw new ApiRequestError('notFound', '/Users/AuthenticateWithQuickConnect', {
					status: 404
				});
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();

		await scheduler.runNext();

		expect(store.phase).toBe('expired');
		expect(scheduler.pending).toBe(0);
	});
});

describe('store QuickConnect — annulation au démontage', () => {
	it('dispose annule le poll planifié', async () => {
		const { api } = fakeClient();
		const { store, scheduler } = createStore(api);
		await store.start();
		expect(scheduler.pending).toBe(1);

		store.dispose();

		expect(scheduler.pending).toBe(0);
	});

	it('dispose interrompt la requête en cours', async () => {
		let signal: AbortSignal | undefined;
		const { api } = fakeClient();
		const scheduler = new ManualScheduler();

		const store = new QuickConnectStore({
			client: {
				...api,
				initiateQuickConnect: async () => ({ Secret: SECRET, Code: CODE }),
				getQuickConnectState: (_secret: string, options?: { signal?: AbortSignal }) => {
					signal = options?.signal;
					return new Promise((_resolve, reject) => {
						options?.signal?.addEventListener('abort', () =>
							reject(new ApiRequestError('aborted', '/QuickConnect/Connect'))
						);
					});
				}
			} as unknown as JellyfinApiClient,
			scheduler,
			now: () => 0
		});

		await store.start();
		const poll = scheduler.runNext();
		await Promise.resolve();

		store.dispose();

		expect(signal?.aborted).toBe(true);
		expect(store.phase).toBe('waiting');
		expect(scheduler.pending).toBe(0);
		await poll;
	});

	it('cancel arrête le polling et rend la main à l’écran', async () => {
		const { api } = fakeClient();
		const { store, scheduler } = createStore(api);
		await store.start();

		store.cancel();

		expect(store.phase).toBe('cancelled');
		expect(scheduler.pending).toBe(0);
	});

	it('un démarrage après expiration repart sur un nouveau code', async () => {
		let code = '111111';
		const { client, api } = fakeClient({
			async initiateQuickConnect() {
				client.initiate += 1;
				return { Secret: SECRET, Code: code, Authenticated: false };
			},
			async getQuickConnectState() {
				throw new ApiRequestError('notFound', '/QuickConnect/Connect', { status: 404 });
			}
		});
		const { store, scheduler } = createStore(api);
		await store.start();
		await scheduler.runNext();
		expect(store.phase).toBe('expired');

		code = '222222';
		await store.start();

		expect(client.initiate).toBe(2);
		expect(store.phase).toBe('waiting');
		expect(store.code).toBe('222222');
		store.dispose();
	});
});
