/**
 * Reprise après un déploiement : un chunk dynamique de l'ancien build n'existe
 * plus côté serveur.
 *
 * Le service worker sert l'app shell, mais les écrans sont des `import()`
 * séparés : si l'onglet tourne sur l'ancien index et ouvre une route jamais
 * visitée, son chunk n'est ni en cache ni sur le serveur (404) et l'écran
 * affiche une erreur jusqu'au rechargement. On recharge une fois — en activant
 * d'abord le worker en attente s'il y en a un — au lieu de laisser un
 * « Réessayer » condamné.
 */

const STORAGE_KEY = 'sveltefin:stale-build-reload';
/** Fenêtre anti-boucle : un second échec dans ce délai n'est pas un déploiement. */
const RETRY_WINDOW_MS = 15_000;
/** Délai avant rechargement si l'activation du worker en attente ne répond pas. */
const ACTIVATION_TIMEOUT_MS = 1_500;

interface WaitingWorker {
	postMessage(message: unknown): void;
}

interface WorkerContainer {
	getRegistration(): Promise<{ waiting: WaitingWorker | null } | undefined>;
	addEventListener(type: 'controllerchange', listener: () => void, options?: { once?: boolean }): void;
}

export interface StaleBuildDeps {
	readonly storage?: Storage | null;
	readonly now?: () => number;
	readonly reload?: () => void;
	readonly workerContainer?: WorkerContainer | null;
	readonly setTimer?: (callback: () => void, delay: number) => void;
}

/** Erreur d'import d'un chunk qui n'existe plus (ou dont le CSS manque). */
export function isStaleChunkError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error ?? '');

	return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
		message
	);
}

function browserStorage(): Storage | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null;
	}
}

function browserWorkerContainer(): WorkerContainer | null {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
	return navigator.serviceWorker as unknown as WorkerContainer;
}

/**
 * Programme un rechargement unique après un chunk disparu. Rend `false` quand
 * une reprise a déjà eu lieu dans la fenêtre (le serveur est peut-être
 * réellement cassé : l'écran d'erreur reste affiché).
 */
export function scheduleReloadAfterStaleBuild(deps: StaleBuildDeps = {}): boolean {
	const storage = deps.storage === undefined ? browserStorage() : deps.storage;
	const now = deps.now ?? Date.now;
	const reload = deps.reload ?? (() => location.reload());
	const workerContainer =
		deps.workerContainer === undefined ? browserWorkerContainer() : deps.workerContainer;
	const setTimer = deps.setTimer ?? ((callback, delay) => void setTimeout(callback, delay));

	try {
		const raw = storage?.getItem(STORAGE_KEY) ?? null;
		const previous = raw === null ? null : Number(raw);
		if (previous !== null && Number.isFinite(previous) && now() - previous < RETRY_WINDOW_MS) {
			return false;
		}
		storage?.setItem(STORAGE_KEY, String(now()));
	} catch {
		// Stockage indisponible (mode privé) : on tente une reprise unique.
	}

	if (!workerContainer) {
		reload();
		return true;
	}

	void workerContainer
		.getRegistration()
		.then((registration) => {
			const waiting = registration?.waiting;
			if (!waiting) {
				reload();
				return;
			}

			workerContainer.addEventListener('controllerchange', reload, { once: true });
			waiting.postMessage({ type: 'SKIP_WAITING' });
			// Si l'activation n'aboutit pas, le rechargement réseau suffit (navigation
			// network-first) : on ne laisse pas l'écran bloqué.
			setTimer(reload, ACTIVATION_TIMEOUT_MS);
		})
		.catch(() => reload());

	return true;
}
