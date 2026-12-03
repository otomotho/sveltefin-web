/**
 * Contrôleur commun aux six pages de l'assistant.
 *
 * Il porte le cycle de vie identique de chaque étape : résolution du client,
 * chargement de l'état minimal, garde des prérequis, chargement des options,
 * exécution d'une action avec erreurs typées. Les composants ne gardent que
 * leur formulaire et leur message.
 */

import type { JellyfinApiClient } from '../api/index.js';
import {
	defaultStorage,
	type StorageLike
} from '../connection/index.js';
import { createWizardClient } from './client.js';
import type { WizardFieldErrors } from './model.js';
import { WizardError, isWizardError, type WizardStore } from './store.svelte.js';
import { hashForStep, type WizardStepId } from './steps.js';

export type WizardNavigate = (
	hash: string,
	options?: { readonly replace?: boolean }
) => void;

export type WizardPageErrorKind =
	| 'no-server'
	| 'forbidden'
	| 'request'
	| 'unknown'
	| 'validation';

export interface WizardPageOptions {
	readonly step: WizardStepId;
	readonly store: WizardStore;
	readonly navigate?: WizardNavigate;
	/** Injection de test ; sans valeur, le client est résolu depuis le stockage. */
	readonly client?: JellyfinApiClient | null;
	readonly storage?: StorageLike | null;
}

export function defaultWizardNavigate(
	hash: string,
	options: { readonly replace?: boolean } = {}
): void {
	if (typeof window === 'undefined') return;

	if (options.replace) {
		window.location.replace(hash);
		return;
	}

	window.location.hash = hash;
}

function errorKindOf(error: WizardError): WizardPageErrorKind {
	if (error.kind === 'validation') return 'validation';
	if (error.kind === 'forbidden') return 'forbidden';
	if (error.kind === 'no-server') return 'no-server';
	if (error.kind === 'request') return 'request';
	return 'unknown';
}

export class WizardPageController {
	readonly step: WizardStepId;
	readonly store: WizardStore;
	readonly navigate: WizardNavigate;
	readonly client: JellyfinApiClient | null;

	status = $state<'loading' | 'ready' | 'error'>('loading');
	/** Vrai dès qu'une redirection de garde est demandée : plus rien n'est rendu. */
	redirected = $state(false);
	busy = $state(false);
	errorKind = $state<WizardPageErrorKind | null>(null);
	fieldErrors = $state<WizardFieldErrors>({});

	constructor(options: WizardPageOptions) {
		this.step = options.step;
		this.store = options.store;
		this.navigate = options.navigate ?? defaultWizardNavigate;

		const storage = options.storage === undefined ? defaultStorage() : options.storage;
		this.client =
			options.client !== undefined ? options.client : createWizardClient(storage);
	}

	/**
	 * Charge l'état, applique la garde puis les options propres à l'étape.
	 * Rend `false` quand la page doit rester en chargement/redirection.
	 */
	async boot(
		options: {
			readonly start?: boolean;
			readonly library?: boolean;
			readonly settings?: boolean;
		} = {}
	): Promise<boolean> {
		if (!this.client) {
			this.errorKind = 'no-server';
			this.status = 'error';
			return false;
		}

		try {
			await this.store.hydrateCore(this.client);

			const target = this.store.redirectFor(this.step);
			if (target !== this.step) {
				this.redirected = true;
				this.navigate(hashForStep(target), { replace: true });
				return false;
			}

			if (options.start) await this.store.loadStartOptions(this.client);
			if (options.library) await this.store.loadLibraryData(this.client);
			if (options.settings) await this.store.loadSettingsOptions(this.client);

			this.status = 'ready';
			return true;
		} catch (caught) {
			this.errorKind = isWizardError(caught) ? errorKindOf(caught) : 'unknown';
			this.status = 'error';
			return false;
		}
	}

	/** Efface l'erreur d'un champ dès que l'utilisateur le corrige. */
	clearField(field: string): void {
		if (!(field in this.fieldErrors)) return;

		const next = { ...this.fieldErrors };
		delete next[field];
		this.fieldErrors = next;
		if (Object.keys(next).length === 0 && this.errorKind === 'validation') {
			this.errorKind = null;
		}
	}

	/** Exécute une écriture ; conserve les données et l'erreur sans quitter la page. */
	async run(action: (client: JellyfinApiClient) => Promise<void>): Promise<boolean> {
		if (!this.client || this.busy) return false;

		this.busy = true;
		this.fieldErrors = {};
		this.errorKind = null;

		try {
			await action(this.client);
			return true;
		} catch (caught) {
			if (isWizardError(caught)) {
				this.fieldErrors = caught.fields;
				this.errorKind = errorKindOf(caught);
			} else {
				this.errorKind = 'unknown';
			}
			return false;
		} finally {
			this.busy = false;
		}
	}
}
