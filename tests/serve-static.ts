#!/usr/bin/env -S node
/**
 * Serveur statique concurrent du harnais e2e.
 *
 * Raison d'être (#139) : `python3 -m http.server` traite une requête à la fois.
 * Sous parallélisme maximal, son backlog sature et les navigateurs Playwright
 * reçoivent des `ERR_CONNECTION_REFUSED` (17 tests d'un coup, tous verts en
 * isolation). Un `node:http` mono-processus ne bloque jamais l'event loop
 * (lectures de fichiers asynchrones), donc il sert les workers en concurrence.
 *
 * Chaque worktree publie son identité sur `/__e2e/ready` : la config Playwright
 * ne réutilise un serveur que si c'est celui du même worktree (les ports
 * 4173/4174 sont partagés par tous les worktrees). Le mode `--check` est lancé
 * avant le build : si le port est déjà pris, il dit par qui et sort en 1.
 *
 * Usage :
 *   node tests/serve-static.ts --check --port 4173
 *   node tests/serve-static.ts --root .e2e-site --port 4173
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Racine du worktree (ce fichier vit dans `<worktree>/tests/`). */
const WORKTREE_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** Identité stable du worktree, embarquée dans l'URL de readiness. */
const IDENTITY = createHash('sha256').update(WORKTREE_ROOT).digest('hex').slice(0, 16);

const MIME = new Map<string, string>(
	Object.entries({
		'.html': 'text/html; charset=utf-8',
		'.js': 'text/javascript; charset=utf-8',
		'.mjs': 'text/javascript; charset=utf-8',
		'.css': 'text/css; charset=utf-8',
		'.json': 'application/json; charset=utf-8',
		'.webmanifest': 'application/manifest+json; charset=utf-8',
		'.map': 'application/json; charset=utf-8',
		'.txt': 'text/plain; charset=utf-8',
		'.svg': 'image/svg+xml',
		'.png': 'image/png',
		'.jpg': 'image/jpeg',
		'.jpeg': 'image/jpeg',
		'.gif': 'image/gif',
		'.webp': 'image/webp',
		'.ico': 'image/x-icon',
		'.woff': 'font/woff',
		'.woff2': 'font/woff2',
		'.ttf': 'font/ttf',
		'.otf': 'font/otf',
		'.wasm': 'application/wasm',
		'.mp4': 'video/mp4',
		'.webm': 'video/webm',
		'.mp3': 'audio/mpeg',
		'.wav': 'audio/wav',
		'.ogg': 'audio/ogg',
		'.m3u8': 'application/vnd.apple.mpegurl',
		'.ts': 'video/mp2t',
		'.pdf': 'application/pdf',
		'.epub': 'application/epub+zip',
		'.cbz': 'application/vnd.comicbook+zip'
	})
);

interface ServeArgs {
	root: string;
	port: number;
	host: string;
	check: boolean;
}

function parseArgs(argv: readonly string[]): ServeArgs {
	const args: ServeArgs = { root: '.e2e-site', port: 4173, host: '127.0.0.1', check: false };

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index]!;
		if (arg === '--check') {
			args.check = true;
			continue;
		}

		const [name, inline] = arg.split('=', 2);
		const value = inline ?? argv[(index += 1)];
		if (value === undefined) throw new Error(`Valeur manquante pour ${arg}.`);

		if (name === '--root') args.root = value;
		else if (name === '--port') args.port = Number(value);
		else if (name === '--host') args.host = value;
		else throw new Error(`Argument inconnu : ${arg}`);
	}

	return args;
}

function log(message: string): void {
	process.stderr.write(`[e2e ${new Date().toISOString()}] ${message}\n`);
}

function statusPage(
	res: ServerResponse,
	status: number,
	message: string,
	extraHeaders: Record<string, string> = {}
): void {
	if (res.destroyed || res.writableEnded) return;
	res.writeHead(status, {
		'content-type': 'text/plain; charset=utf-8',
		'cache-control': 'no-store',
		...extraHeaders
	});
	res.end(`${message}\n`);
}

function codeOf(error: unknown): string | undefined {
	return (error as NodeJS.ErrnoException | undefined)?.code;
}

/**
 * État de la copie servie : absente ou plus ancienne que `build/`. Dans les deux
 * cas la readiness échoue pour que Playwright relance le build au lieu de
 * réutiliser un serveur périmé.
 */
async function copyState(root: string): Promise<'ready' | 'stale' | 'missing'> {
	const served = join(root, 'web', 'index.html');
	const source = join(WORKTREE_ROOT, 'build', 'index.html');

	try {
		const servedInfo = await stat(served);
		const sourceInfo = await stat(source).catch(() => null);
		if (sourceInfo && sourceInfo.mtimeMs > servedInfo.mtimeMs + 1_000) return 'stale';
		return 'ready';
	} catch {
		return 'missing';
	}
}

async function handleHealth(res: ServerResponse, url: URL, root: string): Promise<void> {
	const expected = url.searchParams.get('worktree');
	if (expected !== IDENTITY) {
		statusPage(
			res,
			409,
			`Ce serveur appartient au worktree ${WORKTREE_ROOT} (identité ${IDENTITY}), ` +
				`pas à celui qui demande ${expected ?? 'sans identité'}.`
		);
		return;
	}

	const state = await copyState(root);
	if (state === 'missing') {
		statusPage(res, 503, `Copie statique absente : ${join(root, 'web')} n'existe pas encore.`);
		return;
	}
	if (state === 'stale') {
		statusPage(
			res,
			503,
			'La copie servie est plus ancienne que build/ : relance le serveur pour la rafraîchir.'
		);
		return;
	}

	statusPage(res, 200, `ready ${IDENTITY}`);
}

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string): Promise<void> {
	const info = await stat(file);
	if (info.isDirectory()) return sendFile(req, res, join(file, 'index.html'));

	res.writeHead(200, {
		'content-type': MIME.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
		'content-length': info.size,
		'cache-control': 'no-store',
		'last-modified': info.mtime.toUTCString()
	});

	if (req.method === 'HEAD') {
		res.end();
		return;
	}

	const stream = createReadStream(file);
	stream.on('error', () => res.destroy());
	res.once('close', () => stream.destroy());
	stream.pipe(res);
}

async function handleRequest(
	req: IncomingMessage,
	res: ServerResponse,
	root: string
): Promise<void> {
	if (req.method !== 'GET' && req.method !== 'HEAD') {
		statusPage(res, 405, 'Méthode non autorisée.', { allow: 'GET, HEAD' });
		return;
	}

	let url: URL;
	let pathname: string;
	try {
		url = new URL(req.url ?? '/', 'http://e2e');
		pathname = decodeURIComponent(url.pathname);
	} catch {
		statusPage(res, 400, 'URL invalide.');
		return;
	}

	if (pathname === '/__e2e/ready') {
		await handleHealth(res, url, root);
		return;
	}
	if (pathname === '/__e2e/info') {
		res.writeHead(200, {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store'
		});
		res.end(
			JSON.stringify({
				worktree: WORKTREE_ROOT,
				identity: IDENTITY,
				root,
				pid: process.pid
			})
		);
		return;
	}
	if (pathname.startsWith('/__e2e/')) {
		statusPage(res, 404, `Route interne inconnue : ${pathname}`);
		return;
	}

	// Répertoire → index.html (comme `python3 -m http.server`), mais une
	// arborescence reste un 404 explicite : aucun fallback SPA silencieux.
	const candidate = resolve(root, `.${pathname}`);
	if (candidate !== root && !candidate.startsWith(root + sep)) {
		statusPage(res, 403, 'Chemin hors de la racine servie.');
		return;
	}

	const file = pathname.endsWith('/') ? join(candidate, 'index.html') : candidate;

	try {
		await sendFile(req, res, file);
	} catch (error) {
		const code = codeOf(error);
		if (code === 'ENOENT' || code === 'ENOTDIR') {
			statusPage(res, 404, `Fichier introuvable : ${pathname}`);
			return;
		}
		if (code === 'EACCES') {
			statusPage(res, 403, `Accès refusé : ${pathname}`);
			return;
		}
		log(`erreur sur ${pathname} : ${error instanceof Error ? error.message : String(error)}`);
		if (!res.headersSent) statusPage(res, 500, 'Erreur interne du serveur.');
		else res.destroy();
	}
}

function createStaticServer(root: string): Server {
	const server = createServer((req, res) => {
		// Un navigateur qui annule une navigation coupe la socket : sans ces
		// écouteurs, l'erreur `ECONNRESET` est non gérée et tue le serveur.
		req.on('error', () => {});
		res.on('error', () => {});
		void handleRequest(req, res, root).catch((error) => {
			log(
				`requête non gérée : ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
			);
			if (!res.headersSent) statusPage(res, 500, 'Erreur interne du serveur.');
			else res.destroy();
		});
	});

	server.on('clientError', (_error, socket) => socket.destroy());
	// Garde les sockets keep-alive plus longtemps que Chrome : fermer une
	// connexion inactive pendant que le navigateur la réutilise produit des
	// erreurs de connexion en rafale sous charge.
	server.keepAliveTimeout = 60_000;
	server.headersTimeout = 65_000;
	return server;
}

interface Holder {
	info?: { worktree: string; identity: string; root: string; pid: number };
	status?: number;
}

async function describeHolder(port: number, host: string): Promise<Holder> {
	try {
		const response = await fetch(`http://${host}:${port}/__e2e/info`, {
			signal: AbortSignal.timeout(1_000)
		});
		if (response.ok) return { info: (await response.json()) as Holder['info'] };
		return { status: response.status };
	} catch {
		return {};
	}
}

async function reportConflict(port: number, host: string): Promise<void> {
	const holder = await describeHolder(port, host);

	log(
		`port ${port} déjà utilisé — impossible de démarrer l'instance du worktree ${WORKTREE_ROOT}.`
	);
	if (holder.info) {
		log(
			`il est tenu par le worktree ${holder.info.worktree} (pid ${holder.info.pid}, ` +
				`identité ${holder.info.identity}).`
		);
		log('deux worktrees ne partagent pas un port : chaque suite e2e a son propre serveur.');
		log(`arrête-le : kill ${holder.info.pid} (ou lsof -nP -iTCP:${port} -sTCP:LISTEN).`);
	} else {
		log(
			`aucun serveur e2e identifiable n'y répond (statut ${holder.status ?? 'aucune réponse'}) : ` +
				'autre outil ou serveur périmé.'
		);
		log(`identifie-le : lsof -nP -iTCP:${port} -sTCP:LISTEN puis kill <pid>.`);
	}
}

function checkPort(port: number, host: string): void {
	const probe = createServer();
	probe.once('error', (error) => {
		if (codeOf(error) === 'EADDRINUSE') {
			void reportConflict(port, host).then(() => process.exit(1));
			return;
		}
		log(`échec de la vérification du port ${port} : ${error.message}`);
		process.exit(1);
	});
	probe.listen(port, host, () => {
		log(`port ${port} libre.`);
		probe.close(() => process.exit(0));
	});
}

function serve(port: number, host: string, root: string): void {
	// Un processus de test ne doit pas emporter la suite : les erreurs de socket
	// d'un client qui annule une navigation sont journalisées, pas fatales.
	process.on('uncaughtException', (error) => {
		log(`exception non gérée (serveur maintenu) : ${error.stack ?? error.message}`);
	});
	process.on('unhandledRejection', (reason) => {
		log(`rejet non géré (serveur maintenu) : ${String(reason)}`);
	});
	process.on('exit', (code) => log(`arrêt du serveur (code ${code}).`));

	const server = createStaticServer(root);

	server.on('error', (error) => {
		if (codeOf(error) === 'EADDRINUSE') {
			void reportConflict(port, host).then(() => process.exit(1));
			return;
		}
		// EMFILE/ENFILE transitoires : Node réessaie l'accept, on ne tue pas le serveur.
		log(`erreur du serveur (maintenu) : ${error.message}`);
	});

	server.listen(port, host, () => {
		log(`build servi sur http://${host}:${port}/web/ (worktree ${WORKTREE_ROOT}).`);
	});

	const shutdown = (signal: string) => {
		log(`signal ${signal} reçu, arrêt.`);
		server.close(() => process.exit(0));
	};
	process.once('SIGINT', () => shutdown('SIGINT'));
	// Sur une machine partagée, un autre worktree peut tuer tout ce qui tient
	// le port (nettoyage de son propre conflit). Un SIGTERM externe ne doit pas
	// couper la suite en cours : Playwright termine par SIGKILL après son délai
	// de gracefulShutdown.
	process.on('SIGTERM', () => {
		log('SIGTERM ignoré (processus de test partagé) ; utiliser kill -9 pour arrêter.');
	});
}

const args = parseArgs(process.argv.slice(2));
const root = resolve(WORKTREE_ROOT, args.root);

if (args.check) checkPort(args.port, args.host);
else serve(args.port, args.host, root);
