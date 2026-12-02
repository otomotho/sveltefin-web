import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import MediaGrid from '../../src/lib/MediaGrid.svelte';
import { items } from '../../src/lib/items';

afterEach(() => cleanup());

describe('MediaGrid', () => {
  it('renders every item and the visible count', () => {
    const { container, getByTestId } = render(MediaGrid, { props: { items } });
    expect(getByTestId('count').textContent).toContain('12 of 12');
    expect(container.querySelectorAll('[data-testid="card"]').length).toBe(12);
  });

  it('filters as the user types', async () => {
    const { container, getByLabelText, getByTestId } = render(MediaGrid, { props: { items } });
    const input = getByLabelText('filter') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'star' } });
    await tick();
    expect(getByTestId('count').textContent).toContain('3 of 12');
    expect(container.querySelectorAll('[data-testid="card"]').length).toBe(3);
  });

  it('sorts by rating descending on the first sort click', async () => {
    const { container, getByText } = render(MediaGrid, { props: { items } });
    const first = (): string => container.querySelector('[data-testid="card"]')?.textContent ?? '';
    expect(first()).toContain('Alpha Dawn');
    await fireEvent.click(getByText(/sort:/));
    await tick();
    expect(first()).toContain('India Wave');
  });
});
