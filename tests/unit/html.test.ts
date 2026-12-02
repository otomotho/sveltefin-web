import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import {
	connectedState,
	createConnectionStore,
	disconnectedState
} from '#lib/session/connection.svelte.js';
import Page from '../../src/routes/+page.svelte';
import GuardHarness from '../fixtures/GuardHarness.svelte';
import ShellHarness from '../fixtures/ShellHarness.svelte';
import { messagesOf, validateRenderedDocument } from '../helpers/html';

async function expectValid(markup: string): Promise<void> {
	const report = await validateRenderedDocument(markup);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

describe('HTML rendu', () => {
	it('ne produit aucune erreur html-validate sur la page d’accueil', async () => {
		const { container } = render(Page);
		await expectValid(container.innerHTML);
	});

	it('valide le shell desktop et la navigation', async () => {
		const { container } = render(ShellHarness, { props: { layout: 'desktop' } });
		await expectValid(container.innerHTML);
	});

	it('valide le drawer mobile ouvert', async () => {
		const view = render(ShellHarness, { props: { layout: 'mobile' } });
		await fireEvent.click(view.getByRole('button', { name: /ouvrir le menu/i }));

		await expectValid(view.container.innerHTML);
	});

	it('valide les trois états de la garde d’accès', async () => {
		const states = [
			undefined,
			disconnectedState(),
			connectedState({ id: 'u', name: 'Ada', isAdmin: false })
		];

		for (const state of states) {
			const view = render(GuardHarness, {
				props: { access: 'user', store: createConnectionStore(state) }
			});
			await expectValid(view.container.innerHTML);
			view.unmount();
		}
	});
});
