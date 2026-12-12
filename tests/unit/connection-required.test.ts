import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import {
	UNKNOWN_CONNECTION,
	connectedState,
	createConnectionStore,
	disconnectedState,
	unavailableState
} from '#lib/session/connection.svelte.js';
import GuardHarness from '../fixtures/GuardHarness.svelte';

const USER = { id: 'user-1', name: 'Ada', isAdmin: false };
const ADMIN = { id: 'admin-1', name: 'Grace', isAdmin: true };

function renderGuard(
	access: 'public' | 'user' | 'admin',
	state = UNKNOWN_CONNECTION,
	onRetry?: () => void | Promise<void>
) {
	return render(GuardHarness, {
		props: { access, store: createConnectionStore(state), onRetry }
	});
}

describe('ConnectionRequired — accès public', () => {
	it('rend le contenu sans attendre la connexion', () => {
		const view = renderGuard('public');

		expect(view.getByTestId('guarded-content')).toBeInTheDocument();
		expect(view.queryByRole('status')).not.toBeInTheDocument();
	});
});

describe('ConnectionRequired — état inconnu', () => {
	it('affiche un chargement dédié pour user et admin', () => {
		for (const access of ['user', 'admin'] as const) {
			const view = renderGuard(access);

			expect(view.getByRole('status')).toHaveAccessibleName(/session/i);
			expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
			view.unmount();
		}
	});
});

describe('ConnectionRequired — non connecté', () => {
	it('affiche l’écran « connexion requise » avec un lien de connexion', () => {
		for (const access of ['user', 'admin'] as const) {
			const view = renderGuard(access, disconnectedState());

			expect(
				view.getByRole('heading', { level: 1, name: /connexion requise/i })
			).toBeInTheDocument();
			expect(view.getByRole('link', { name: /se connecter/i })).toHaveAttribute('href', '#/login');
			expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
			view.unmount();
		}
	});
});

describe('ConnectionRequired — serveur indisponible', () => {
	it('affiche un écran traduit avec reprise et choix d’un autre serveur', () => {
		for (const access of ['user', 'admin'] as const) {
			const view = renderGuard(access, unavailableState(), () => {});

			expect(
				view.getByRole('heading', { level: 1, name: /serveur indisponible/i })
			).toBeInTheDocument();
			expect(view.getByRole('button', { name: /réessayer/i })).toBeInTheDocument();
			expect(view.getByRole('link', { name: /choisir un autre serveur/i })).toHaveAttribute(
				'href',
				'#/selectserver'
			);
			expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
			expect(view.queryByText(/connexion requise/i)).not.toBeInTheDocument();
			view.unmount();
		}
	});

	it('le bouton « Réessayer » relance la session', async () => {
		let retries = 0;
		const view = renderGuard('user', unavailableState(), () => {
			retries += 1;
		});

		view.getByRole('button', { name: /réessayer/i }).click();

		expect(retries).toBe(1);
	});
});

describe('ConnectionRequired — session ouverte', () => {
	it('rend le contenu pour un utilisateur standard', () => {
		const view = renderGuard('user', connectedState(USER));

		expect(view.getByTestId('guarded-content')).toBeInTheDocument();
	});

	it('réserve les routes admin et affiche « accès réservé »', () => {
		const view = renderGuard('admin', connectedState(USER));

		expect(view.getByRole('heading', { level: 1, name: /accès réservé/i })).toBeInTheDocument();
		expect(view.getByRole('link', { name: /retour à l’accueil/i })).toHaveAttribute(
			'href',
			'#/home'
		);
		expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
	});

	it('laisse passer un administrateur', () => {
		const view = renderGuard('admin', connectedState(ADMIN));

		expect(view.getByTestId('guarded-content')).toBeInTheDocument();
	});
});
