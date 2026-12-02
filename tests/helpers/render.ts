/**
 * Rendu Svelte 5 avec les providers globaux des tests.
 *
 * Le thème est réellement appliqué (`data-theme` sur `<html>`), comme le fait
 * l'application. L'i18n est installée en français par le préload (`tests/bun-preload.ts`) ;
 * `beforeRender` reste le point d'extension typé pour un contexte local (routeur, autre
 * locale) sans changer la signature de `renderWithProviders`.
 */
import { render } from '@testing-library/svelte';
import type {
	Component,
	ComponentImport,
	ComponentOptions
} from '@testing-library/svelte-core/types';
import type { ComponentProps } from 'svelte';
import { applyTheme, type Theme } from '#lib/theme.js';

export interface RenderProviders {
	/** Thème posé avant le rendu ; `dark` par défaut, comme l'application. */
	theme?: Theme;
	/**
	 * Hooks exécutés dans l'ordre avant `render`. À utiliser pour installer un
	 * contexte global (routeur, locale i18n, feature flags). Un hook peut être
	 * asynchrone.
	 */
	beforeRender?: Array<() => void | Promise<void>>;
}

export interface RenderWithProvidersOptions<C extends Component> {
	/** Props du composant, typées depuis le composant lui-même. */
	props?: ComponentProps<C>;
	providers?: RenderProviders;
}

/**
 * Rend `component` après avoir appliqué le thème et les hooks de providers.
 * Retourne le résultat de Testing Library (queries `getByRole`, `findByText`, …).
 */
export async function renderWithProviders<C extends Component>(
	component: C,
	options: RenderWithProvidersOptions<C> = {}
) {
	const { props, providers = {} } = options;

	applyTheme(providers.theme ?? 'dark');
	for (const setup of providers.beforeRender ?? []) {
		await setup();
	}

	// `ComponentImport<C>` / `ComponentOptions<C>` sont les types d'entrée exacts
	// de Testing Library ; les casts contournent l'évaluation des conditional
	// types de Svelte sur un composant générique.
	return render(
		component as ComponentImport<C>,
		(props === undefined ? {} : { props }) as ComponentOptions<C>
	);
}
