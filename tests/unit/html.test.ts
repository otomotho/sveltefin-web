import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import Page from '../../src/routes/+page.svelte';
import { messagesOf, validateRenderedDocument } from '../helpers/html';

describe('HTML rendu', () => {
	it('ne produit aucune erreur html-validate', async () => {
		const { container } = render(Page);
		const report = await validateRenderedDocument(container.innerHTML);

		expect(messagesOf(report)).toEqual([]);
		expect(report.valid).toBe(true);
	});
});
