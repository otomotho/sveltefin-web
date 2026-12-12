import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { MINIMUM_VERSION } from '@jellyfin/sdk/lib/versions';
import { http, HttpResponse } from 'msw';
import { ApiRequestError } from '../../src/lib/api/index.js';
import {
	ConnectionMode,
	MIN_SERVER_VERSION,
	ServerValidationError,
	getLastUsedServer,
	readCredentials,
	resolveServers,
	sameOriginAddress,
	switchServer,
	validateServer,
	type ServerCandidate
} from '../../src/lib/connection/index.js';
import { server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ALPHA = 'http://alpha.test';
const BETA = 'http://beta.test';
const GAMMA = 'http://gamma.test';
const DELTA = 'http://delta.test';
const OLD = 'http://old.test';
const HTML = 'http://html.test';
const MISSING = 'http://missing.test';
const DOWN = 'http://down.test';
const NOSCHEME = 'noscheme.test';

function publicInfo(Id: string, ServerName: string, Version = '10.11.6', LocalAddress?: string) {
	return { Id, ServerName, Version, ...(LocalAddress ? { LocalAddress } : {}) };
}

function serveInfo(origin: string, response: Record<string, unknown>) {
	return http.get(`${origin}/System/Info/Public`, () => HttpResponse.json(response));
}

function candidate(
	source: ServerCandidate['source'],
	url: string,
	extra: Partial<ServerCandidate> = {}
): ServerCandidate {
	return { source, url, ...extra };
}

function configOf(...urls: string[]) {
	return () =>
		urls.map((url) =>
			candidate('config', url, { mode: ConnectionMode.Manual, manualAddressOnly: true })
		);
}

afterEach(() => {
	server.resetHandlers();
});

describe('résolution — version minimale', () => {
	it('suit MINIMUM_VERSION du SDK au lieu d’un littéral local', () => {
		expect(MIN_SERVER_VERSION).toBe(MINIMUM_VERSION);
	});
});

describe('résolution — ordre config → NativeShell → manuel', () => {
	it('rend les serveurs validés dans l’ordre des sources', async () => {
		server.use(
			serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha')),
			serveInfo(BETA, publicInfo('id-beta', 'Beta')),
			serveInfo(GAMMA, publicInfo('id-gamma', 'Gamma')),
			serveInfo(DELTA, publicInfo('id-delta', 'Delta'))
		);

		const result = await resolveServers({
			configLoader: configOf(ALPHA, BETA),
			nativeCandidates: () => [candidate('native', GAMMA, { id: 'id-gamma', mode: 0 })],
			manualUrls: [DELTA]
		});

		expect(result.servers.map((entry) => entry.address)).toEqual([ALPHA, BETA, GAMMA, DELTA]);
		expect(result.servers.map((entry) => entry.source)).toEqual([
			'config',
			'config',
			'native',
			'manual'
		]);
		expect(result.failures).toEqual([]);
		expect(result.sources).toEqual({
			config: { ok: true, count: 2 },
			native: { ok: true, count: 1 },
			'same-origin': { ok: true, count: 0 },
			manual: { ok: true, count: 1 }
		});
	});

	it('déduplique une même URL trouvée par plusieurs sources (la première gagne)', async () => {
		server.use(serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha')));

		const result = await resolveServers({
			configLoader: configOf(ALPHA),
			nativeCandidates: () => [candidate('native', ALPHA)],
			manualUrls: [ALPHA]
		});

		expect(result.servers).toHaveLength(1);
		expect(result.servers[0].source).toBe('config');
		expect(result.sources.native).toEqual({ ok: true, count: 1 });
	});

	it('tolère une config.json vide ou absente sans échec', async () => {
		server.use(serveInfo(DELTA, publicInfo('id-delta', 'Delta')));

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			manualUrls: [DELTA]
		});

		expect(result.servers.map((entry) => entry.server.Id)).toEqual(['id-delta']);
		expect(result.failures).toEqual([]);
		expect(result.sources.config).toEqual({ ok: true, count: 0 });
		expect(result.sources.native).toEqual({ ok: true, count: 0 });
	});
});

describe('résolution — échecs de source non bloquants', () => {
	it('un pont NativeShell en rejet n’empêche pas l’URL manuelle', async () => {
		server.use(serveInfo(DELTA, publicInfo('id-delta', 'Delta')));

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => Promise.reject(new Error('pont indisponible')),
			manualUrls: [DELTA]
		});

		expect(result.servers.map((entry) => entry.server.Id)).toEqual(['id-delta']);
		expect(result.sources.native).toEqual({
			ok: false,
			count: 0,
			reason: 'unavailable'
		});
	});

	it('un config.json illisible n’empêche pas les autres sources', async () => {
		server.use(serveInfo(BETA, publicInfo('id-beta', 'Beta')));

		const result = await resolveServers({
			configLoader: () => Promise.reject(new Error('config illisible')),
			nativeCandidates: () => [candidate('native', BETA)],
			manualUrls: []
		});

		expect(result.servers.map((entry) => entry.server.Id)).toEqual(['id-beta']);
		expect(result.sources.config).toEqual({
			ok: false,
			count: 0,
			reason: 'unavailable'
		});
	});

	it('un serveur injoignable ne bloque pas l’ajout d’un autre', async () => {
		server.use(
			http.get(`${ALPHA}/System/Info/Public`, () => HttpResponse.error()),
			serveInfo(BETA, publicInfo('id-beta', 'Beta'))
		);

		const result = await resolveServers({
			configLoader: configOf(ALPHA, BETA)
		});

		expect(result.servers.map((entry) => entry.address)).toEqual([BETA]);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0].candidate.url).toBe(ALPHA);
		expect(result.failures[0].error.kind).toBe('unreachable');
		expect(readCredentials().Servers.map((saved) => saved.Id)).toEqual(['id-beta']);
	});
});

describe('résolution — erreurs de validation distinctes', () => {
	it('distingue injoignable, non-Jellyfin et version trop ancienne', async () => {
		server.use(
			http.get(`${DOWN}/System/Info/Public`, () => HttpResponse.error()),
			http.get(
				`${HTML}/System/Info/Public`,
				() =>
					new HttpResponse('<html><body>pas jellyfin</body></html>', {
						status: 200,
						headers: { 'content-type': 'text/html' }
					})
			),
			http.get(`${MISSING}/System/Info/Public`, () => new HttpResponse(null, { status: 404 })),
			serveInfo(OLD, publicInfo('id-old', 'Old', '10.9.9'))
		);

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			manualUrls: [DOWN, HTML, MISSING, OLD]
		});

		expect(result.servers).toEqual([]);
		expect(result.failures.map((failure) => failure.error.kind)).toEqual([
			'unreachable',
			'not-jellyfin',
			'not-jellyfin',
			'version-too-old'
		]);
		expect(result.failures[3].error).toBeInstanceOf(ServerValidationError);
		expect(result.failures[3].error.version).toBe('10.9.9');
	});

	it('classe un refus de certificat TLS comme certificate, pas unreachable', async () => {
		const certificateProbe = () =>
			Promise.reject(
				new ApiRequestError('network', '/System/Info/Public', {
					causeText: 'self-signed certificate in certificate chain'
				})
			);
		await expect(validateServer(ALPHA, certificateProbe)).rejects.toMatchObject({
			kind: 'certificate',
			url: ALPHA
		});

		// Les erreurs natives portent un code TLS plutôt qu'un texte lisible.
		const codeProbe = () =>
			Promise.reject(
				Object.assign(new Error('write EPROTO'), { code: 'ERR_CERT_AUTHORITY_INVALID' })
			);
		await expect(validateServer(ALPHA, codeProbe)).rejects.toMatchObject({
			kind: 'certificate'
		});
	});

	it('une panne réseau ordinaire reste unreachable', async () => {
		const networkProbe = () =>
			Promise.reject(
				new ApiRequestError('network', '/System/Info/Public', { causeText: 'Network Error' })
			);
		await expect(validateServer(ALPHA, networkProbe)).rejects.toMatchObject({
			kind: 'unreachable'
		});
	});

	it('accepte exactement la version minimale du SDK', async () => {
		server.use(serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha', MIN_SERVER_VERSION)));

		await expect(validateServer(ALPHA)).resolves.toMatchObject({
			Id: 'id-alpha',
			Version: MIN_SERVER_VERSION
		});
	});

	it('refuse un serveur dont l’Id diffère de celui annoncé par la découverte', async () => {
		server.use(serveInfo(ALPHA, publicInfo('id-reel', 'Alpha')));

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [
				candidate('native', ALPHA, { id: 'id-attendu', mode: ConnectionMode.Local })
			],
			manualUrls: []
		});

		expect(result.servers).toEqual([]);
		expect(result.failures[0].error.kind).toBe('id-mismatch');
	});

	it('essaie https puis http quand l’URL manuelle n’a pas de protocole', async () => {
		server.use(
			http.get(`https://${NOSCHEME}/System/Info/Public`, () => HttpResponse.error()),
			serveInfo(`http://${NOSCHEME}`, publicInfo('id-noscheme', 'Sans schéma'))
		);

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			manualUrls: [NOSCHEME]
		});

		expect(result.failures[0].error.kind).toBe('unreachable');
		expect(result.servers).toHaveLength(1);
		expect(result.servers[0].address).toBe(`http://${NOSCHEME}`);
		expect(result.servers[0].server.LastConnectionMode).toBe(ConnectionMode.Manual);
	});
});

describe('résolution — persistance compatible jellyfin_credentials', () => {
	it('écrit un serveur avec les clés réellement utilisées', async () => {
		server.use(
			serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha', '10.11.6', 'http://192.168.1.10:8096'))
		);

		await resolveServers({ configLoader: configOf(ALPHA) });

		const credentials = readCredentials();
		expect(credentials.Servers).toHaveLength(1);
		const [saved] = credentials.Servers;
		expect(saved).toMatchObject({
			Id: 'id-alpha',
			Name: 'Alpha',
			ManualAddress: ALPHA,
			LocalAddress: 'http://192.168.1.10:8096',
			LastConnectionMode: ConnectionMode.Manual,
			manualAddressOnly: true
		});
		expect(typeof saved.DateLastAccessed).toBe('number');
		expect(saved.AccessToken).toBeUndefined();
		expect(saved.UserId).toBeUndefined();
		expect(saved.id).toBeUndefined();
	});

	it('classe l’adresse locale ou publique', async () => {
		server.use(
			serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha', '10.11.6', 'http://192.168.1.10:8096')),
			serveInfo('http://192.168.1.10:8096', publicInfo('id-alpha', 'Alpha'))
		);

		const remote = await resolveServers({ configLoader: configOf(ALPHA) });
		expect(remote.servers[0].isLocal).toBe(false);

		localStorage.clear();

		const local = await resolveServers({
			configLoader: configOf('http://192.168.1.10:8096')
		});
		expect(local.servers[0].isLocal).toBe(true);
	});

	it('bascule de serveur sans perdre les credentials des autres', async () => {
		server.use(
			serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha')),
			serveInfo(BETA, publicInfo('id-beta', 'Beta'))
		);

		await resolveServers({ configLoader: configOf(ALPHA, BETA) });
		const before = readCredentials().Servers.find((saved) => saved.Id === 'id-alpha');

		switchServer('id-beta', ConnectionMode.Local);

		const after = readCredentials().Servers.find((saved) => saved.Id === 'id-alpha');
		expect(after).toEqual(before);
		expect(getLastUsedServer(readCredentials())?.Id).toBe('id-beta');
	});
});

describe('résolution — candidat same-origin (première visite)', () => {
	const SAME = 'http://maison.test';
	const OLD = 'https://ancien.test';

	it('valide et mémorise le serveur qui sert le document', async () => {
		server.use(serveInfo(SAME, publicInfo('id-same', 'Maison')));

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			sameOrigin: SAME
		});

		expect(result.servers.map((entry) => entry.address)).toEqual([SAME]);
		expect(result.servers.map((entry) => entry.source)).toEqual(['same-origin']);
		expect(result.failures).toEqual([]);
		expect(result.sources['same-origin']).toEqual({ ok: true, count: 1 });
		expect(readCredentials().Servers).toMatchObject([
			{ Id: 'id-same', Name: 'Maison', ManualAddress: SAME }
		]);
	});

	it('ne sonde ni ne réécrit un serveur déjà mémorisé à cette adresse', async () => {
		let probes = 0;
		localStorage.setItem(
			'jellyfin_credentials',
			JSON.stringify({
				Servers: [
					{
						Id: 'id-same',
						Name: 'Mémorisé',
						ManualAddress: SAME,
						AccessToken: 'jeton-conserve',
						UserId: 'user-1',
						DateLastAccessed: 42
					}
				]
			})
		);

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			sameOrigin: SAME,
			probe: () => {
				probes += 1;
				return Promise.resolve(publicInfo('id-same', 'Maison'));
			}
		});

		expect(probes).toBe(0);
		expect(result.servers).toEqual([]);
		expect(result.sources['same-origin']).toEqual({ ok: true, count: 1 });
		expect(readCredentials().Servers).toMatchObject([
			{
				Id: 'id-same',
				Name: 'Mémorisé',
				ManualAddress: SAME,
				AccessToken: 'jeton-conserve',
				DateLastAccessed: 42
			}
		]);
	});

	it('conserve l’entrée existante quand le même serveur est mémorisé sous une autre adresse', async () => {
		localStorage.setItem(
			'jellyfin_credentials',
			JSON.stringify({
				Servers: [
					{
						Id: 'id-same',
						Name: 'Mémorisé',
						ManualAddress: OLD,
						AccessToken: 'jeton-conserve',
						UserId: 'user-1',
						DateLastAccessed: 42
					}
				]
			})
		);
		server.use(serveInfo(SAME, publicInfo('id-same', 'Maison')));

		const result = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			sameOrigin: SAME
		});

		// Le serveur est découvert, mais l'entrée mémorisée n'est ni renommée ni
		// redatée (elle porte le jeton et reste le serveur courant).
		expect(result.servers).toHaveLength(1);
		expect(result.servers[0].address).toBe(SAME);
		expect(result.servers[0].server).toMatchObject({
			Id: 'id-same',
			ManualAddress: OLD,
			AccessToken: 'jeton-conserve',
			DateLastAccessed: 42
		});
		expect(readCredentials().Servers).toMatchObject([
			{ Id: 'id-same', ManualAddress: OLD, DateLastAccessed: 42 }
		]);
	});

	it('accepte une origine explicite et ignore une origine désactivée', async () => {
		server.use(serveInfo(SAME, publicInfo('id-same', 'Maison')));

		const disabled = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			sameOrigin: null
		});
		expect(disabled.servers).toEqual([]);
		expect(disabled.sources['same-origin']).toEqual({ ok: true, count: 0 });

		const explicit = await resolveServers({
			configLoader: () => [],
			nativeCandidates: () => [],
			sameOrigin: () => SAME
		});
		expect(explicit.servers.map((entry) => entry.source)).toEqual(['same-origin']);
	});

	it('sameOriginAddress ne rend une origine que sous le montage /web en HTTP(S)', () => {
		expect(
			sameOriginAddress({ origin: 'https://maison.test', protocol: 'https:', pathname: '/web/' })
		).toBe('https://maison.test');
		expect(
			sameOriginAddress({ origin: 'http://maison.test:8096', protocol: 'http:', pathname: '/web' })
		).toBe('http://maison.test:8096');
		expect(
			sameOriginAddress({ origin: 'http://localhost:5173', protocol: 'http:', pathname: '/' })
		).toBeNull();
		expect(
			sameOriginAddress({
				origin: 'file://',
				protocol: 'file:',
				pathname: '/web/index.html'
			})
		).toBeNull();
		expect(sameOriginAddress(null)).toBeNull();
	});
});

describe('résolution — aucun secret loggé', () => {
	it('ne journalise jamais le jeton stocké', async () => {
		localStorage.setItem(
			'jellyfin_credentials',
			JSON.stringify({
				Servers: [
					{
						Id: 'id-alpha',
						Name: 'Alpha',
						ManualAddress: ALPHA,
						AccessToken: 'jeton-tres-secret',
						UserId: 'user-1',
						DateLastAccessed: 1
					}
				]
			})
		);
		server.use(serveInfo(ALPHA, publicInfo('id-alpha', 'Alpha')));

		const calls: unknown[][] = [];
		const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
		const spies = methods.map((method) =>
			spyOn(console, method).mockImplementation((...args: unknown[]) => {
				calls.push(args);
			})
		);

		try {
			await resolveServers({ configLoader: configOf(ALPHA) });
		} finally {
			for (const spy of spies) spy.mockRestore();
		}

		expect(JSON.stringify(calls)).not.toContain('jeton-tres-secret');
	});
});
