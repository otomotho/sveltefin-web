import { render } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import MediaFetcher from '../../src/lib/MediaFetcher.svelte';

const server = setupServer(
  http.get('http://jellyfin.test/Items', () =>
    HttpResponse.json({
      Items: [
        { Id: '1', Name: 'Alpha' },
        { Id: '2', Name: 'Bravo' }
      ]
    })
  )
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('MSW interception', () => {
  it('renders the mocked Jellyfin payload (no real server exists)', async () => {
    const { findAllByTestId } = render(MediaFetcher, {
      props: { url: 'http://jellyfin.test/Items' }
    });
    const cards = await findAllByTestId('remote-card');
    expect(cards.map((card) => card.textContent)).toEqual(['Alpha', 'Bravo']);
  });

  it('fails an undeclared request instead of hitting the network', async () => {
    const { findByRole, queryAllByTestId } = render(MediaFetcher, {
      props: { url: 'http://jellyfin.test/Undeclared' }
    });
    const alert = await findByRole('alert');
    expect(alert.textContent).toMatch(/MSW|not handled|Cannot bypass|unhandled/i);
    expect(queryAllByTestId('remote-card')).toHaveLength(0);
  });
});
