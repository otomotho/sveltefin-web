import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import {
	connectedState,
	createConnectionStore,
	disconnectedState
} from '#lib/session/connection.svelte.js';
import ShellHarness from '../fixtures/ShellHarness.svelte';

const DESKTOP_NAV = ['Accueil', 'Films', 'Séries', 'Musiques', 'Rechercher'];

function renderShell(
	layout: 'mobile' | 'desktop' | 'tv',
	connection = createConnectionStore(disconnectedState())
) {
	return render(ShellHarness, { props: { layout, connection } });
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.location.hash = '';
});

describe('AppShell — structure', () => {
	it('rend la sidebar, la navigation principale et la zone de contenu', () => {
		const view = renderShell('desktop');

		// Desktop/TV : plus de bandeau, la marque et les contrôles vivent dans la sidebar.
		expect(view.queryByRole('banner')).not.toBeInTheDocument();
		expect(view.container.querySelector('.sidebar')).not.toBeNull();
		expect(view.getByRole('main')).toHaveTextContent('Contenu de test');

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		expect(
			within(nav)
				.getAllByRole('link')
				.map((link) => link.textContent?.trim())
		).toEqual(DESKTOP_NAV);
	});

	it('expose la marque, le bouton de thème et la zone utilisateur', () => {
		const view = renderShell('desktop');

		expect(view.getByRole('link', { name: /sveltefin/i })).toHaveAttribute('href', '#/home');
		expect(view.getByRole('button', { name: /thème/i })).toBeInTheDocument();
		expect(view.getByRole('link', { name: /se connecter/i })).toHaveAttribute('href', '#/login');
	});

	it('affiche une icône utilisateur nommée quand l’état de connexion est inconnu', () => {
		const view = renderShell('desktop', createConnectionStore());

		expect(view.getByRole('img', { name: /état de connexion inconnu/i })).toBeInTheDocument();
	});

	it('n’affiche le déclencheur du drawer qu’en mobile', () => {
		const mobile = renderShell('mobile');
		expect(mobile.getByRole('button', { name: /ouvrir le menu/i })).toBeInTheDocument();
		mobile.unmount();

		const desktop = renderShell('desktop');
		expect(desktop.queryByRole('button', { name: /ouvrir le menu/i })).not.toBeInTheDocument();
	});

	it('masque bandeau et tiroir sur un écran autonome déclaré au registre', () => {
		window.location.hash = '#/video?id=movie-1';
		const view = renderShell('desktop');

		expect(view.queryByRole('banner')).not.toBeInTheDocument();
		expect(view.container.querySelector('[data-standalone]')).toHaveAttribute(
			'data-standalone',
			'true'
		);
	});

	it('garde la coquille sur un écran non autonome', () => {
		window.location.hash = '#/home';
		const view = renderShell('desktop');

		expect(view.getByRole('navigation', { name: /navigation principale/i })).toBeInTheDocument();
		expect(view.container.querySelector('[data-standalone]')).toHaveAttribute(
			'data-standalone',
			'false'
		);
	});
});

describe('AppShell — breakpoints', () => {
	for (const layout of ['mobile', 'desktop', 'tv'] as const) {
		it(`rend le mode ${layout} sans erreur`, () => {
			const view = renderShell(layout);
			const shell = view.container.querySelector('[data-layout]');

			expect(shell).toHaveAttribute('data-layout', layout);
			expect(view.getByRole('main')).toHaveTextContent('Contenu de test');
		});
	}

	it('réserve la navigation du bandeau au desktop et à la TV', () => {
		const desktop = renderShell('desktop');
		expect(desktop.getByRole('navigation', { name: /navigation principale/i })).toBeInTheDocument();
		desktop.unmount();

		const tv = renderShell('tv');
		expect(tv.getByRole('navigation', { name: /navigation principale/i })).toBeInTheDocument();
		tv.unmount();

		const mobile = renderShell('mobile');
		expect(
			mobile.queryByRole('navigation', { name: /navigation principale/i })
		).not.toBeInTheDocument();
	});
});

describe('AppShell — navigation active', () => {
	it('marque la route courante avec aria-current', () => {
		window.location.hash = '#/movies';
		const view = renderShell('desktop');

		expect(view.getByRole('link', { name: 'Films' })).toHaveAttribute('aria-current', 'page');
		expect(view.getByRole('link', { name: 'Accueil' })).not.toHaveAttribute('aria-current');
		expect(view.getByRole('link', { name: 'Séries' })).not.toHaveAttribute('aria-current');
	});

	it('considère la racine comme l’accueil', () => {
		window.location.hash = '';
		const view = renderShell('desktop');

		expect(view.getByRole('link', { name: 'Accueil' })).toHaveAttribute('aria-current', 'page');
	});

	it('suit les changements de hash', async () => {
		const view = renderShell('desktop');

		window.location.hash = '#/music';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await tick();

		expect(view.getByRole('link', { name: 'Musiques' })).toHaveAttribute('aria-current', 'page');
	});
});

describe('AppShell — drawer mobile', () => {
	it('ouvre un dialogue modal et piège le focus', async () => {
		const view = renderShell('mobile');
		const trigger = view.getByRole('button', { name: /ouvrir le menu/i });

		await fireEvent.click(trigger);
		const dialog = view.getByRole('dialog', { name: /menu principal/i });
		expect(trigger).toHaveAttribute('aria-expanded', 'true');

		const nav = within(dialog).getByRole('navigation', { name: /navigation principale/i });
		expect(
			within(nav)
				.getAllByRole('link')
				.map((link) => link.textContent?.trim())
		).toEqual(DESKTOP_NAV);

		await settle();
		const close = within(dialog).getByRole('button', { name: /fermer le menu/i });
		expect(close).toHaveFocus();

		const last = within(dialog).getAllByRole('link').at(-1)!;
		last.focus();
		await fireEvent.keyDown(dialog, { key: 'Tab' });
		expect(close).toHaveFocus();

		close.focus();
		await fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
		expect(last).toHaveFocus();
	});

	it('se ferme à Échap et rend le focus au déclencheur', async () => {
		const view = renderShell('mobile');
		const trigger = view.getByRole('button', { name: /ouvrir le menu/i });

		await fireEvent.click(trigger);
		const dialog = view.getByRole('dialog', { name: /menu principal/i });
		await fireEvent.keyDown(dialog, { key: 'Escape' });
		await settle();

		expect(view.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
	});

	it('se ferme au clic sur le fond et rend le focus au déclencheur', async () => {
		const view = renderShell('mobile');
		const trigger = view.getByRole('button', { name: /ouvrir le menu/i });

		await fireEvent.click(trigger);
		await fireEvent.click(view.getByTestId('drawer-scrim'));
		await settle();

		expect(view.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
	});

	it('affiche l’utilisateur connecté dans la zone utilisateur', async () => {
		const connection = createConnectionStore(
			connectedState({ id: 'user-1', name: 'Ada Lovelace', isAdmin: false })
		);
		const view = renderShell('mobile', connection);

		await fireEvent.click(view.getByRole('button', { name: /ouvrir le menu/i }));

		expect(view.getByText('Ada Lovelace')).toBeInTheDocument();
	});
});

describe('AppShell — thème', () => {
	it('bascule de thème depuis le bandeau et persiste le choix', async () => {
		const view = renderShell('desktop');
		const toggle = view.getByRole('button', { name: /thème/i });

		expect(document.documentElement.dataset.theme).toBe('dark');
		await fireEvent.click(toggle);

		expect(document.documentElement.dataset.theme).toBe('light');
		expect(localStorage.getItem('appTheme')).toBe('light');
		expect(toggle).toHaveAccessibleName(/thème sombre/i);
	});
});

describe('AppShell — mode TV', () => {
	it('publie `layout-tv` sur le document et le retire au démontage', () => {
		const view = renderShell('tv');

		expect(document.documentElement.classList.contains('layout-tv')).toBe(true);
		expect(document.documentElement.classList.contains('layout-desktop')).toBe(false);

		view.unmount();
		expect(document.documentElement.classList.contains('layout-tv')).toBe(false);
	});

	it('ne publie la classe TV qu’en mode TV', () => {
		const view = renderShell('desktop');
		expect(document.documentElement.classList.contains('layout-tv')).toBe(false);
		expect(document.documentElement.classList.contains('layout-desktop')).toBe(true);
		view.unmount();
	});
});
