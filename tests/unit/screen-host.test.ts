import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import type { MatchedResolution } from '../../src/lib/router/match.js';
import type { ScreenEntry } from '../../src/lib/router/screens.js';
import ScreenHost from '../../src/lib/router/ScreenHost.svelte';
import ScreenStub from '../fixtures/ScreenStub.svelte';

const resolution = {
	kind: 'route',
	route: { id: 'home', path: 'home' },
	params: {},
	path: 'home',
	rawQuery: new URLSearchParams(),
	query: {},
	normalizedHash: '#/home',
	canonicalHash: '#/home',
	defaulted: false
} as unknown as MatchedResolution;

async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('ScreenHost — chargement de chunk, échec et reprise', () => {
	it('affiche un état d’attente pendant le chargement du chunk', () => {
		const view = render(ScreenHost, {
			props: { entry: { load: () => new Promise<never>(() => {}) }, resolution, scrollTarget: 0 }
		});

		expect(view.getByTestId('screen-pending')).toBeInTheDocument();
		expect(view.getByRole('status')).toBeInTheDocument();
	});

	it('affiche ErrorState sur un import en échec, puis recharge au réessai', async () => {
		let attempts = 0;
		const entry: ScreenEntry = {
			load: async () => {
				attempts += 1;
				if (attempts === 1) throw new Error('chunk introuvable');
				return { default: ScreenStub };
			},
			props: () => ({ label: 'Écran rechargé' })
		};

		const view = render(ScreenHost, { props: { entry, resolution, scrollTarget: 0 } });
		await settle();

		expect(view.getByRole('alert')).toHaveTextContent('Une erreur est survenue');
		// Le message brut de l'import ne doit jamais atteindre l'interface.
		expect(view.getByRole('alert')).not.toHaveTextContent('chunk introuvable');

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		await settle();

		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		expect(view.getByTestId('screen-stub')).toHaveTextContent('Écran rechargé');
		expect(attempts).toBe(2);
	});

	it('rend l’écran et ses props quand le chunk est disponible', async () => {
		const entry: ScreenEntry = {
			load: async () => ({ default: ScreenStub }),
			props: () => ({ label: 'Écran prêt' })
		};

		const view = render(ScreenHost, { props: { entry, resolution, scrollTarget: 0 } });
		await settle();

		expect(view.getByTestId('screen-stub')).toHaveTextContent('Écran prêt');
		expect(view.queryByRole('status')).not.toBeInTheDocument();
	});
});
