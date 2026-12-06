#!/usr/bin/env bun
// Serveur de mesure de performance (issue #75).
//
// Sert le build statique (`build/`) sous `/web/` et répond aux quelques
// endpoints Jellyfin nécessaires aux trois écrans mesurés (accueil, détail,
// lecture). C'est un serveur de **mesure**, pas la porte de parité : les
// fixtures sont celles des tests e2e (réutilisées, jamais recopiées) et aucune
// requête ne sort de la machine.
//
// Pas de compression : le nginx de la stack de parité (`qa/parity/docker/`)
// n'active pas gzip, la comparaison avec `jellyfin-web` se fait donc dans les
// mêmes conditions. Pour changer, `--gzip` ajoute `Content-Encoding: gzip`.
//
// Usage :
//   bun qa/perf/server.mjs --port 8099 [--root build] [--gzip]
//   /__perf/seed?to=home|details|video  → sème la session puis redirige
//   /__perf/health                      → readiness
//
// La page `/__perf/seed` existe pour Lighthouse : il lance son propre Chrome
// et ne peut pas exécuter d'`addInitScript` Playwright. Le seed et le client
// sont sur la même origine, donc le `localStorage` est partagé et la
// redirection vers `/web/#/...` voit la session.

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

import {
	DEMO_SERVER_ID,
	DEMO_USER_ID,
	latestForView,
	librariesResponse,
	nextUpResponse,
	publicSystemInfoResponse,
	resumeResponse,
	userResponse
} from '../../tests/fixtures/api/index.ts';
import { MATRIX_ID, movie } from '../../tests/e2e/details.ts';

function parseArgs(argv) {
	const args = { port: 8099, root: 'build', gzip: false, media: 'small' };
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index];
		if (token === '--port') args.port = Number(argv[++index]);
		else if (token === '--root') args.root = argv[++index];
		else if (token === '--gzip') args.gzip = true;
		else if (token === '--media') args.media = argv[++index];
	}
	return args;
}

const args = parseArgs(process.argv.slice(2));
const ROOT = normalize(join(process.cwd(), args.root));
const ARTWORK = join(process.cwd(), 'qa/fixtures/artwork/e2e');
const ADMIN_USER = { ...userResponse, Policy: { ...userResponse.Policy, IsAdministrator: true } };

/** Film 4K direct : `tests/fixtures/media/4k-uhd.mp4` (4 s, 3840×2160 H.264). */
const DIRECT_4K = {
	Id: 'ms-4k',
	Protocol: 'File',
	Type: 'Default',
	Container: 'mp4',
	ETag: 'etag-4k',
	IsRemote: false,
	SupportsDirectPlay: true,
	SupportsDirectStream: true,
	SupportsTranscoding: true,
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	DefaultSubtitleStreamIndex: null,
	RunTimeTicks: 40_000_000,
	MediaStreams: [
		{ Codec: 'h264', Type: 'Video', Index: 0, IsDefault: true, Width: 3840, Height: 2160 },
		{
			Codec: 'aac',
			Type: 'Audio',
			Index: 1,
			Language: 'eng',
			Channels: 2,
			IsDefault: true,
			DisplayTitle: 'English - AAC - Stereo'
		}
	]
};

const ARTWORK_BY_ITEM = {
	[MATRIX_ID]: 'the-matrix.png',
	'3f2b1a4c5d6e7f8091a2b3c4d5e6f708': 'dune-part-two.png',
	'5e4d3c2b1a09182736455463728190a1': 'severance.png',
	d1c2b3a495867768594a3b2c1d0e9f8a: 'random-access-memories.png'
};

const CONTENT_TYPES = {
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.html': 'text/html; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain; charset=utf-8',
	'.wasm': 'application/wasm'
};

function sendJson(response, body, status = 200) {
	const payload = Buffer.from(JSON.stringify(body));
	response.writeHead(status, {
		'Content-Type': CONTENT_TYPES['.json'],
		'Content-Length': payload.length,
		'Cache-Control': 'no-store'
	});
	response.end(payload);
}

function sendFile(response, path, { cached = true } = {}) {
	if (!existsSync(path) || !statSync(path).isFile()) {
		response.writeHead(404, { 'Content-Type': 'text/plain' });
		response.end('not found');
		return;
	}

	const type = CONTENT_TYPES[extname(path)] ?? 'application/octet-stream';
	const headers = { 'Content-Type': type, 'Cache-Control': cached ? 'public, max-age=3600' : 'no-store' };

	if (args.gzip && /^(text\/|application\/(json|javascript))/.test(type)) {
		const body = gzipSync(readFileSync(path), { level: 9 });
		response.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': body.length });
		response.end(body);
		return;
	}

	response.writeHead(200, { ...headers, 'Content-Length': statSync(path).size });
	createReadStream(path).pipe(response);
}

function sendBytes(response, body, type) {
	response.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length });
	response.end(body);
}

function seedPage(to) {
	const targets = {
		home: '/web/#/home',
		details: `/web/#/details?id=${MATRIX_ID}`,
		video: '/web/#/video?id=3f2b1a4c5d6e7f8091a2b3c4d5e6f708'
	};
	const target = targets[to] ?? targets.home;
	const credentials = {
		Servers: [
			{
				Id: DEMO_SERVER_ID,
				Name: 'guinness',
				// Renseigné dans la page : le seed et le client partagent l'origine.
				ManualAddress: '__ORIGIN__',
				LastConnectionMode: 2,
				DateLastAccessed: 1,
				AccessToken: 'perf-session-token',
				UserId: DEMO_USER_ID
			}
		]
	};
	const serialized = JSON.stringify(JSON.stringify(credentials)).replace(
		'__ORIGIN__',
		`" + location.origin + "`
	);

	return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>seed</title></head><body>
<script>
localStorage.setItem('jellyfin_credentials', ${serialized});
localStorage.setItem('language', 'fr');
localStorage.setItem('enableAutoLogin', 'true');
localStorage.setItem('appTheme', 'dark');
localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
localStorage.setItem('maxbitrate-Video-true', '140000000');
location.replace(${JSON.stringify(target)});
</script></body></html>`;
}

function api(url, request, response) {
	const path = url.pathname;

	if (path === '/Users/Me' || /^\/Users\/[^/]+$/.test(path)) return sendJson(response, ADMIN_USER);
	if (path === '/Users' && url.searchParams.has('userId')) return sendJson(response, ADMIN_USER);
	if (path === '/UserViews' || /^\/Users\/[^/]+\/Views$/.test(path))
		return sendJson(response, librariesResponse);
	if (path === '/UserItems/Resume') {
		const mediaTypes = url.searchParams.getAll('mediaTypes').join(',');
		const body = mediaTypes.includes('Audio') || mediaTypes.includes('Book') ? null : resumeResponse;
		return sendJson(response, body ?? { Items: [], TotalRecordCount: 0 });
	}
	if (path === '/Shows/NextUp') return sendJson(response, nextUpResponse);
	if (path === '/Items/Latest')
		return sendJson(response, latestForView(url.searchParams.get('parentId') ?? ''));
	if (path === '/System/Info/Public') return sendJson(response, publicSystemInfoResponse);
	if (path === '/System/Info') return sendJson(response, { ServerName: 'guinness', Version: '12.4.0' });
	if (path === '/Branding/Configuration') return sendJson(response, { LoginDisclaimer: '', CustomCss: '' });
	if (path === '/QuickConnect/Enabled') return sendJson(response, false);
	if (/^\/Items\/[^/]+\/Images\/[^/]+$/.test(path)) {
		const itemId = path.split('/')[2] ?? '';
		const file = ARTWORK_BY_ITEM[itemId];
		if (!file) {
			response.writeHead(404, { 'Content-Type': 'text/plain' });
			response.end('no image');
			return;
		}
		return sendFile(response, join(ARTWORK, file));
	}
	if (path === `/Items/${MATRIX_ID}`) return sendJson(response, movie);
	if (/^\/Items\/[^/]+$/.test(path)) {
		const id = path.split('/')[2] ?? MATRIX_ID;
		return sendJson(response, { ...movie, Id: id });
	}
	if (/^\/Items\/[^/]+\/LocalTrailers$/.test(path)) return sendJson(response, []);
	if (/^\/Items\/[^/]+\/Similar$/.test(path))
		return sendJson(response, { Items: [], TotalRecordCount: 0, StartIndex: 0 });
	if (/^\/Items\/[^/]+\/PlaybackInfo$/.test(path))
		return sendJson(response, { MediaSources: [DIRECT_4K], PlaySessionId: 'perf-4k' });
	if (path === '/Items') return sendJson(response, { Items: [], TotalRecordCount: 0, StartIndex: 0 });
	if (path === '/Playback/BitrateTest') {
		const size = Number(url.searchParams.get('size') ?? '500000');
		return sendBytes(response, Buffer.alloc(size), 'application/octet-stream');
	}
	if (/\/Videos\/[^/]+\/stream\.mp4$/.test(path)) {
		// `--media 4k` sert la fixture 3840×2160 (mesure de frames) ; par défaut
		// le petit clip H.264 : Lighthouse mesure la page, pas le décodage.
		const file = args.media === '4k' ? '4k-uhd.mp4' : 'direct-play.mp4';
		return sendBytes(response, readFileSync(`tests/fixtures/media/${file}`), 'video/mp4');
	}
	if (/^\/Sessions\/Playing/.test(path)) {
		response.writeHead(204);
		response.end();
		return;
	}

	// Endpoint non simulé : 404 explicite, comme le serveur statique des e2e.
	return sendJson(response, { message: 'not mocked' }, 404);
}

function staticFile(url, response) {
	const relative = decodeURIComponent(url.pathname.replace(/^\/web\/?/, ''));
	const candidate = normalize(join(ROOT, relative));
	// Interdit toute sortie du build.
	if (!candidate.startsWith(ROOT + sep) && candidate !== ROOT) {
		response.writeHead(403);
		response.end();
		return;
	}

	if (relative === '' || !existsSync(candidate) || statSync(candidate).isDirectory()) {
		return sendFile(response, join(ROOT, 'index.html'), { cached: false });
	}
	// `paths.relative` : index.html et les chunks sont servis depuis /web/.
	return sendFile(response, candidate);
}

const server = createServer((request, response) => {
	const url = new URL(request.url ?? '/', `http://127.0.0.1:${args.port}`);
	if (url.pathname === '/__perf/health') {
		response.writeHead(200, { 'Content-Type': 'text/plain' });
		response.end('ok');
		return;
	}
	if (url.pathname === '/__perf/seed') {
		const body = Buffer.from(seedPage(url.searchParams.get('to') ?? 'home'));
		response.writeHead(200, {
			'Content-Type': CONTENT_TYPES['.html'],
			'Content-Length': body.length,
			'Cache-Control': 'no-store'
		});
		response.end(body);
		return;
	}
	if (url.pathname.startsWith('/web')) return staticFile(url, response);
	return api(url, request, response);
});

// WebSocket `/socket` : la cible de la télécommande s'y abonne dès qu'une
// session est connectée. La mesure n'envoie aucun message, mais accepter la
// poignée de main évite les erreurs console et les tentatives de reconnexion
// pendant la fenêtre Lighthouse.
server.on('upgrade', (request, socket) => {
	const url = new URL(request.url ?? '/', `http://127.0.0.1:${args.port}`);
	const key = request.headers['sec-websocket-key'];
	if (url.pathname !== '/socket' || typeof key !== 'string') {
		socket.destroy();
		return;
	}
	const accept = createHash('sha1')
		.update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
		.digest('base64');
	socket.write(
		'HTTP/1.1 101 Switching Protocols\r\n' +
			'Upgrade: websocket\r\n' +
			'Connection: Upgrade\r\n' +
			`Sec-WebSocket-Accept: ${accept}\r\n\r\n`
	);
	socket.on('data', () => {});
	socket.on('error', () => {});
});

server.listen(args.port, '127.0.0.1', () => {
	console.log(`[perf] build servi sur http://127.0.0.1:${args.port}/web/ (root ${ROOT})`);
});
