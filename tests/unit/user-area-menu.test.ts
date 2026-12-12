import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { tick } from 'svelte';

import UserArea from '#lib/layout/UserArea.svelte';
import {
	connectedState,
	createConnectionStore
} from '#lib/session/connection.svelte.js';
import { SessionStore, setSessionStore } from '#lib/session/session.svelte.js';

function renderUserArea(isAdmin = false) {
	const store = createConnectionStore(
		connectedState({ id: 'user-1', name: 'Ada Lovelace', isAdmin })
	);
	return render(UserArea, { props: { store } });
}

async function openMenu(view: ReturnType<typeof renderUserArea>) {
	await fireEvent.click(view.getByRole('button', { name: /menu utilisateur/i }));
	await tick();
	return view.getByRole('menu');
}

afterEach(() => {
	document.body.innerHTML = '';
	setSessionStore(null);
});

describe('UserArea — menu utilisateur', () => {
	it('ouvre le menu et expose Profil, Paramètres et Déconnexion', async () => {
		const view = renderUserArea();
		const menu = await openMenu(view);

		expect(menu).toBeInTheDocument();
		expect(within(menu).getByRole('menuitem', { name: 'Profil' })).toHaveAttribute(
			'href',
			'#/userprofile?userId=user-1'
		);
		expect(within(menu).getByRole('menuitem', { name: 'Paramètres' })).toHaveAttribute(
			'href',
			'#/mypreferencesmenu'
		);
		expect(
			within(menu).getByRole('menuitem', { name: 'Se déconnecter' })
		).toBeInTheDocument();
	});

	it('ne rend pas les entrées admin pour un utilisateur standard', async () => {
		const view = renderUserArea(false);
		const menu = await openMenu(view);

		expect(within(menu).queryByRole('menuitem', { name: 'Tableau de bord' })).toBeNull();
		expect(
			within(menu).queryByRole('menuitem', { name: 'Gestionnaire de métadonnées' })
		).toBeNull();
	});

	it('rend Tableau de bord mais pas le lien de métadonnées cassé pour un admin', async () => {
		const view = renderUserArea(true);
		const menu = await openMenu(view);

		expect(within(menu).getByRole('menuitem', { name: 'Tableau de bord' })).toHaveAttribute(
			'href',
			'#/dashboard'
		);
		// `#/metadata` sans `id` n'affiche qu'un état vide : l'entrée reste
		// retirée tant que la navigation bibliothèque → items n'existe pas.
		expect(
			within(menu).queryByRole('menuitem', { name: 'Gestionnaire de métadonnées' })
		).toBeNull();
	});

	it('expose Cast et SyncPlay pour tous les utilisateurs', async () => {
		const view = renderUserArea();
		const menu = await openMenu(view);

		expect(within(menu).getByTestId('user-menu-cast')).toHaveTextContent(/diffuser sur l.appareil/i);
		expect(within(menu).getByTestId('user-menu-syncplay')).toHaveTextContent('SyncPlay');
	});

	it('ouvre le menu Cast, piège le focus et ferme avec Échap', async () => {
		setSessionStore(new SessionStore());
		const view = renderUserArea();
		const trigger = view.getByRole('button', { name: /menu utilisateur/i });
		await openMenu(view);

		await fireEvent.click(view.getByTestId('user-menu-cast'));

		expect(await view.findByTestId('cast-menu')).toBeInTheDocument();
		expect(view.queryByRole('menu')).toBeNull();
		expect(view.getByTestId('cast-no-controller')).toBeInTheDocument();

		await fireEvent.keyDown(document.activeElement ?? trigger, { key: 'Escape' });
		await waitFor(() => expect(view.queryByTestId('cast-menu')).toBeNull());
		expect(document.activeElement).toBe(trigger);
	});

	it('ouvre SyncPlay depuis le menu et rend le focus au bouton à la fermeture', async () => {
		setSessionStore(new SessionStore());
		const view = renderUserArea();
		const trigger = view.getByRole('button', { name: /menu utilisateur/i });
		await openMenu(view);

		await fireEvent.click(view.getByTestId('user-menu-syncplay'));

		const panel = await view.findByTestId('syncplay-panel');
		expect(panel).toBeInTheDocument();
		expect(view.queryByRole('menu')).toBeNull();

		await fireEvent.keyDown(document.activeElement ?? trigger, { key: 'Escape' });
		await waitFor(() => expect(view.queryByTestId('syncplay-panel')).toBeNull());
		expect(document.activeElement).toBe(trigger);
	});


	it('ferme le menu avec Échap et rend le focus au bouton', async () => {
		const view = renderUserArea();
		const trigger = view.getByRole('button', { name: /menu utilisateur/i });
		await openMenu(view);

		await fireEvent.keyDown(trigger, { key: 'Escape' });
		await tick();

		expect(view.queryByRole('menu')).toBeNull();
		expect(document.activeElement).toBe(trigger);
	});

	it('ferme le menu sur un clic extérieur', async () => {
		const view = renderUserArea();
		await openMenu(view);

		await fireEvent.pointerDown(document.body);
		await tick();

		expect(view.queryByRole('menu')).toBeNull();
	});

	it('déconnecte la session et ferme le menu', async () => {
		const session = new SessionStore();
		const logout = spyOn(session, 'logout').mockImplementation(async () => {});
		setSessionStore(session);
		const view = renderUserArea();
		await openMenu(view);

		await fireEvent.click(view.getByRole('menuitem', { name: 'Se déconnecter' }));
		await tick();

		expect(logout).toHaveBeenCalledTimes(1);
		expect(view.queryByRole('menu')).toBeNull();
	});
});
