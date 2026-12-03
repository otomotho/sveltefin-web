/**
 * État des écrans plugins (#60).
 *
 * Deux chargements indépendants : les plugins installés et le catalogue des
 * dépôts. Un serveur sans accès réseau aux dépôts renvoie une erreur sur
 * `/Packages` alors que `/Plugins` répond : l'écran garde donc les plugins
 * installés utilisables et n'affiche le catalogue qu'en avertissement.
 */
import type {
	ConfigurationPageInfo,
	JellyfinApiClient,
	PackageInfo,
	PluginInfo,
	RepositoryInfo,
	VersionInfo
} from '#lib/api/index.js';

import {
	isValidRepositoryUrl,
	mergePluginEntries,
	type PluginEntry,
	type PluginStatusOption
} from './model.js';

export type PluginsApi = Pick<
	JellyfinApiClient,
	| 'getPlugins'
	| 'getPackages'
	| 'getConfigurationPages'
	| 'getRepositories'
	| 'setRepositories'
	| 'installPackage'
	| 'uninstallPlugin'
	| 'enablePlugin'
	| 'disablePlugin'
>;

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type RepositoryResult = 'ok' | 'invalid' | 'missing-name' | 'duplicate' | 'error';

export interface CreatePluginsStoreOptions {
	readonly client: PluginsApi | null;
}

export class PluginsStore {
	readonly #client: PluginsApi | null;

	#plugins = $state.raw<PluginInfo[]>([]);
	#packages = $state.raw<PackageInfo[]>([]);
	#configurationPages = $state.raw<ConfigurationPageInfo[]>([]);
	#repositories = $state.raw<RepositoryInfo[]>([]);

	#pluginsStatus = $state.raw<LoadStatus>('idle');
	#catalogStatus = $state.raw<LoadStatus>('idle');
	#repositoriesStatus = $state.raw<LoadStatus>('idle');

	#pluginsError = $state.raw<unknown>(null);
	#catalogError = $state.raw<unknown>(null);
	#repositoriesError = $state.raw<unknown>(null);

	#busy = $state.raw(false);
	#actionError = $state.raw<unknown>(null);

	constructor(options: CreatePluginsStoreOptions) {
		this.#client = options.client;
	}

	get pluginsStatus(): LoadStatus {
		return this.#pluginsStatus;
	}

	get catalogStatus(): LoadStatus {
		return this.#catalogStatus;
	}

	get repositoriesStatus(): LoadStatus {
		return this.#repositoriesStatus;
	}

	get pluginsError(): unknown {
		return this.#pluginsError;
	}

	get catalogError(): unknown {
		return this.#catalogError;
	}

	get repositoriesError(): unknown {
		return this.#repositoriesError;
	}

	get busy(): boolean {
		return this.#busy;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	get entries(): PluginEntry[] {
		// Sans la liste installée, on ne peut pas distinguer un plugin déjà
		// installé d'une entrée de catalogue : mieux vaut ne rien afficher que
		// proposer une installation en double.
		if (this.#pluginsStatus === 'error') return [];
		return mergePluginEntries(this.#plugins, this.#packages, this.#configurationPages);
	}

	get repositories(): readonly RepositoryInfo[] {
		return this.#repositories;
	}

	/** Vrai dès qu'un plugin attend un redémarrage du serveur. */
	get restartRequired(): boolean {
		return this.entries.some((entry) => entry.status === 'Restart');
	}

	/** Charge installés, catalogue, pages de configuration puis les dépôts. */
	async load(): Promise<void> {
		await Promise.all([this.loadPlugins(), this.loadRepositories()]);
	}

	async loadPlugins(): Promise<void> {
		const client = this.#client;
		if (!client) {
			this.#pluginsStatus = 'error';
			this.#catalogStatus = 'error';
			this.#pluginsError = new Error('Client API indisponible');
			this.#catalogError = this.#pluginsError;
			return;
		}

		this.#pluginsStatus = 'loading';
		this.#catalogStatus = 'loading';

		const [plugins, packages, pages] = await Promise.allSettled([
			client.getPlugins(),
			client.getPackages(),
			client.getConfigurationPages()
		]);

		if (plugins.status === 'fulfilled') {
			this.#plugins = plugins.value;
			this.#pluginsStatus = 'ready';
			this.#pluginsError = null;
		} else {
			this.#pluginsStatus = 'error';
			this.#pluginsError = plugins.reason;
		}

		if (packages.status === 'fulfilled') {
			this.#packages = packages.value;
			this.#catalogStatus = 'ready';
			this.#catalogError = null;
		} else {
			this.#catalogStatus = 'error';
			this.#catalogError = packages.reason;
		}

		// Une page de configuration manquante ne condamne pas l'écran : le détail
		// reste consultable, seul le lien « Configurer » disparaît.
		this.#configurationPages = pages.status === 'fulfilled' ? pages.value : [];
	}

	async loadRepositories(): Promise<void> {
		const client = this.#client;
		if (!client) {
			this.#repositoriesStatus = 'error';
			this.#repositoriesError = new Error('Client API indisponible');
			return;
		}

		this.#repositoriesStatus = 'loading';
		try {
			this.#repositories = await client.getRepositories();
			this.#repositoriesStatus = 'ready';
			this.#repositoriesError = null;
		} catch (error) {
			this.#repositoriesStatus = 'error';
			this.#repositoriesError = error;
		}
	}

	/** Installe une version (dernière par défaut) puis rafraîchit l'état serveur. */
	async install(entry: PluginEntry, version?: VersionInfo): Promise<boolean> {
		const target = version ?? entry.latestVersion ?? entry.version;
		if (!this.#client || !target?.version) return false;

		return this.#act(() =>
			this.#client!.installPackage({
				name: entry.name,
				assemblyGuid: entry.id,
				version: target.version,
				repositoryUrl: target.repositoryUrl ?? undefined
			})
		);
	}

	/** Désinstalle la version installée du plugin. */
	async uninstall(entry: PluginEntry): Promise<boolean> {
		const version = entry.installedVersion ?? entry.version?.version;
		if (!this.#client || !version) return false;

		return this.#act(() => this.#client!.uninstallPlugin(entry.id, version));
	}

	async setEnabled(entry: PluginEntry, enabled: boolean): Promise<boolean> {
		const version = entry.installedVersion ?? entry.version?.version;
		if (!this.#client || !version) return false;

		return this.#act(() =>
			enabled
				? this.#client!.enablePlugin(entry.id, version)
				: this.#client!.disablePlugin(entry.id, version)
		);
	}

	/**
	 * Ajoute un dépôt après validation locale (URL http(s), nom requis, doublon).
	 * L'API serveur remplace la liste complète : on envoie donc l'ancienne + le
	 * nouveau, jamais une requête unitaire inventée.
	 */
	async addRepository(name: string, url: string): Promise<RepositoryResult> {
		const trimmedName = name.trim();
		if (!trimmedName) return 'missing-name';
		if (!isValidRepositoryUrl(url)) return 'invalid';
		if (this.#repositories.some((repository) => repository.Url === url)) return 'duplicate';
		if (!this.#client) return 'error';

		const next = [...this.#repositories, { Name: trimmedName, Url: url, Enabled: true }];
		try {
			await this.#client.setRepositories(next);
			this.#repositories = next;
			this.#actionError = null;
			return 'ok';
		} catch (error) {
			this.#actionError = error;
			return 'error';
		}
	}

	async removeRepository(url: string): Promise<boolean> {
		if (!this.#client) return false;

		const next = this.#repositories.filter((repository) => repository.Url !== url);
		this.#busy = true;
		this.#actionError = null;
		try {
			await this.#client.setRepositories(next);
			this.#repositories = next;
			return true;
		} catch (error) {
			this.#actionError = error;
			return false;
		} finally {
			this.#busy = false;
		}
	}

	async #act(action: () => Promise<void>): Promise<boolean> {
		this.#busy = true;
		this.#actionError = null;
		try {
			await action();
			await this.loadPlugins();
			return true;
		} catch (error) {
			this.#actionError = error;
			return false;
		} finally {
			this.#busy = false;
		}
	}
}

/** Filtre exposé pour les pages : garde le type `PluginStatusOption` unique. */
export type { PluginStatusOption };
