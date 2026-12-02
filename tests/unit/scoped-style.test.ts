import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import StyledWitness from '../fixtures/StyledWitness.svelte';

describe('composant avec <style> scoped', () => {
	it('se rend sous bun test malgré le CSS neutralisé', () => {
		const view = render(StyledWitness, { props: { label: 'scoped' } });

		expect(view.getByText('scoped')).toBeInTheDocument();
		expect(view.getByText('scoped').className).toContain('witness');
	});
});
