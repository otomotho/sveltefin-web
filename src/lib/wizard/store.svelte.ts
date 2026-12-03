/**
 * Store partagé de l'assistant de premier lancement.
 *
 * Un seul store par onglet : les six routes montent des composants distincts,
 * mais l'état saisi (et non encore validé) doit survivre aux allers-retours
 * sans repasser par le serveur. Le store garde donc les données en mémoire,
 * puis les recharge depuis `Startup/*` uniquement quand il est encore vierge
 * (premier montage ou rechargement de page).
 */

import {
	isApiError,
	type CollectionTypeOptions,
	type CountryInfo,
	type CultureDto,
	type JellyfinApiClient,
	type LocalizationOption,
	type VirtualFolderInfo
} from '../api/index.js';
import {
	EMPTY_WIZARD_DATA,
	canEnterStep,
	emptyLibraryDraft,
	isStepComplete,
	redirectTarget,
	validateLibraryDraft,
	validateSettings,
	validateStart,
	validateUser,
	type LibraryDraft,
	type WizardData,
	type WizardFieldErrors
} from './model.js';
import type { WizardStepId } from './steps.js';

export type WizardStatus = 'idle' | 'loading' | 'ready' | 'error';

export type WizardErrorKind = 'validation' | 'no-server' | 'forbidden' | 'request' | 'unknown';

export class WizardError extends Error {
	readonly kind: WizardErrorKind;
	readonly fields: WizardFieldErrors;

	constructor(kind: WizardErrorKind, message?: string, fields: WizardFieldErrors = {}) {
		super(message ?? describeWizardError(kind));
		this.name = 'WizardError';
		this.kind = kind;
		this.fields = fields;
	}
}

export function isWizardError(value: unknown): value is WizardError {
	return value instanceof WizardError;
}

function describeWizardError(kind: WizardErrorKind): string {
	switch (kind) {
		case 'validation':
			return 'Cette étape contient des champs invalides.';
		case 'no-server':
			return 'Aucun serveur n’est configuré.';
		case 'forbidden':
			return 'Cette étape ne peut plus être modifiée.';
		case 'request':
			return 'Impossible de joindre le serveur.';
		case 'unknown':
			return 'Échec de l’assistant.';
	}
}

function cloneData(): WizardData {
	return { ...EMPTY_WIZARD_DATA, libraryDraft: emptyLibraryDraft() };
}

function toWizardError(caught: unknown): WizardError {
	if (isWizardError(caught)) return caught;

	if (isApiError(caught)) {
		if (caught.status === 403) return new WizardError('forbidden', caught.message);
		return new WizardError('request', caught.message);
	}

	return new WizardError(
		'unknown',
		caught instanceof Error ? caught.message : String(caught)
	);
}

function throwValidation(fields: WizardFieldErrors): void {
	if (Object.keys(fields).length > 0) {
		throw new WizardError('validation', undefined, fields);
	}
}

export class WizardStore {
	#data = $state<WizardData>(cloneData());
	#completed = $state.raw<readonly WizardStepId[]>([]);
	#status = $state.raw<WizardStatus>('idle');
	#error = $state.raw<unknown>(null);
	#languages = $state.raw<readonly LocalizationOption[]>([]);
	#cultures = $state.raw<readonly CultureDto[]>([]);
	#countries = $state.raw<readonly CountryInfo[]>([]);
	#libraries = $state.raw<readonly VirtualFolderInfo[]>([]);
	#hydratePromise: Promise<void> | null = null;

	get data(): WizardData {
		return this.#data;
	}

	get completed(): readonly WizardStepId[] {
		return this.#completed;
	}

	get status(): WizardStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get languages(): readonly LocalizationOption[] {
		return this.#languages;
	}

	get cultures(): readonly CultureDto[] {
		return this.#cultures;
	}

	get countries(): readonly CountryInfo[] {
		return this.#countries;
	}

	get libraries(): readonly VirtualFolderInfo[] {
		return this.#libraries;
	}

	patch(partial: Partial<WizardData>): void {
		this.#data = {
			...this.#data,
			...partial,
			libraryDraft: partial.libraryDraft
				? { ...this.#data.libraryDraft, ...partial.libraryDraft }
				: this.#data.libraryDraft
		};
	}

	markComplete(step: WizardStepId): void {
		if (this.#completed.includes(step)) return;
		this.#completed = [...this.#completed, step];
	}

	isComplete(step: WizardStepId): boolean {
		return isStepComplete(step, this.#data, this.#completed);
	}

	canEnter(step: WizardStepId): boolean {
		return canEnterStep(step, this.#data, this.#completed);
	}

	redirectFor(step: WizardStepId): WizardStepId {
		return redirectTarget(step, this.#data, this.#completed);
	}

	/**
	 * Charge l'état minimal de toute étape : configuration et premier
	 * utilisateur. Sans ces deux appels, impossible de savoir si une étape
	 * obligatoire a déjà été franchie (reprise ou accès direct par URL).
	 */
	async hydrateCore(client: JellyfinApiClient): Promise<void> {
		if (this.#status === 'ready') return;
		if (this.#hydratePromise) return this.#hydratePromise;

		this.#status = 'loading';
		this.#error = null;

		this.#hydratePromise = (async () => {
			try {
				const [configuration, user] = await Promise.all([
					client.getStartupConfiguration(),
					client.getStartupUser()
				]);

				this.patch({
					serverName: configuration.ServerName ?? '',
					uiCulture: configuration.UICulture ?? '',
					// `root` est le placeholder du serveur avant la création du compte.
					username: user.Name === 'root' ? '' : (user.Name ?? ''),
					preferredMetadataLanguage: configuration.PreferredMetadataLanguage ?? '',
					metadataCountryCode: configuration.MetadataCountryCode ?? ''
				});

				const completed: WizardStepId[] = [];
				if (isStepComplete('wizard-start', this.#data, completed)) completed.push('wizard-start');
				if (isStepComplete('wizard-user', this.#data, completed)) completed.push('wizard-user');
				if (isStepComplete('wizard-settings', this.#data, completed)) {
					completed.push('wizard-settings');
				}
				this.#completed = completed;
				this.#status = 'ready';
			} catch (caught) {
				this.#error = caught;
				this.#status = 'error';
				throw toWizardError(caught);
			}
		})().finally(() => {
			this.#hydratePromise = null;
		});

		return this.#hydratePromise;
	}

	async loadStartOptions(client: JellyfinApiClient): Promise<void> {
		if (this.#languages.length > 0) return;
		try {
			this.#languages = await client.getLocalizationOptions();
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async loadLibraryData(client: JellyfinApiClient): Promise<void> {
		try {
			const [cultures, libraries] = await Promise.all([
				this.#cultures.length > 0 ? Promise.resolve(this.#cultures) : client.getCultures(),
				client.getVirtualFolders()
			]);
			this.#cultures = cultures;
			this.#libraries = libraries;
			if (libraries.length > 0) this.markComplete('wizard-library');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async loadSettingsOptions(client: JellyfinApiClient): Promise<void> {
		try {
			const [cultures, countries] = await Promise.all([
				this.#cultures.length > 0 ? Promise.resolve(this.#cultures) : client.getCultures(),
				this.#countries.length > 0 ? Promise.resolve(this.#countries) : client.getCountries()
			]);
			this.#cultures = cultures;
			this.#countries = countries;
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async saveStart(client: JellyfinApiClient): Promise<void> {
		throwValidation(validateStart(this.#data));

		try {
			await client.updateStartupConfiguration({
				ServerName: this.#data.serverName.trim(),
				UICulture: this.#data.uiCulture,
				PreferredMetadataLanguage: this.#data.preferredMetadataLanguage,
				MetadataCountryCode: this.#data.metadataCountryCode
			});
			this.patch({ serverName: this.#data.serverName.trim() });
			this.markComplete('wizard-start');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async saveUser(client: JellyfinApiClient): Promise<void> {
		throwValidation(validateUser(this.#data));

		try {
			await client.updateStartupUser({
				Name: this.#data.username.trim(),
				Password: this.#data.password
			});
			this.patch({ username: this.#data.username.trim() });
			this.markComplete('wizard-user');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async addLibrary(client: JellyfinApiClient, draft?: LibraryDraft): Promise<void> {
		const value = draft ?? this.#data.libraryDraft;
		throwValidation(validateLibraryDraft(value));

		const collectionType =
			value.collectionType === 'mixed'
				? undefined
				: (value.collectionType as CollectionTypeOptions);

		try {
			await client.addVirtualFolder({
				name: value.name.trim(),
				collectionType,
				paths: [value.path.trim()],
				refreshLibrary: true,
				options: value.metadataLanguage
					? { PreferredMetadataLanguage: value.metadataLanguage }
					: {}
			});
			this.#libraries = await client.getVirtualFolders();
			if (this.#libraries.length > 0) this.markComplete('wizard-library');
			this.patch({ libraryDraft: emptyLibraryDraft() });
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async saveSettings(client: JellyfinApiClient): Promise<void> {
		throwValidation(validateSettings(this.#data));

		try {
			await client.updateStartupConfiguration({
				ServerName: this.#data.serverName.trim(),
				UICulture: this.#data.uiCulture,
				PreferredMetadataLanguage: this.#data.preferredMetadataLanguage,
				MetadataCountryCode: this.#data.metadataCountryCode
			});
			this.markComplete('wizard-settings');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async saveRemoteAccess(client: JellyfinApiClient): Promise<void> {
		try {
			await client.setStartupRemoteAccess(this.#data.enableRemoteAccess);
			this.markComplete('wizard-remoteaccess');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	async finish(client: JellyfinApiClient): Promise<void> {
		try {
			await client.completeStartup();
			this.markComplete('wizard-finish');
		} catch (caught) {
			throw toWizardError(caught);
		}
	}

	reset(): void {
		this.#data = cloneData();
		this.#completed = [];
		this.#status = 'idle';
		this.#error = null;
		this.#languages = [];
		this.#cultures = [];
		this.#countries = [];
		this.#libraries = [];
		this.#hydratePromise = null;
	}
}

export function createWizardStore(): WizardStore {
	return new WizardStore();
}

let defaultStore: WizardStore | null = null;

export function getWizardStore(): WizardStore {
	defaultStore ??= createWizardStore();
	return defaultStore;
}

export function setWizardStore(store: WizardStore | null): void {
	defaultStore = store;
}
