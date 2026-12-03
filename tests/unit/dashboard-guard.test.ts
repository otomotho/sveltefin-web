import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import {
	dashboardRedirectTarget,
	isDashboardResolution
} from '#lib/dashboard/guard.js';
import { resolveLocation, type Resolution } from '#lib/router/match.js';
import { AUXILIARY_ROUTES, SCREEN_ROUTES } from '#lib/router/routes.js';
import {
	connectedState,
	createConnectionStore,
	disconnectedState,
	UNKNOWN_CONNECTION
} from '#lib/session/connection.svelte.js';
import GuardHarness from '../fixtures/GuardHarness.svelte';

const USER = { id: 'user-1', name: 'Ada', isAdmin: false };
const ADMIN = { id: 'admin-1', name: 'Grace', isAdmin: true };

function concretePath(path: string): string {
	return path
		.split('/')
		.map((segment) => (segment.startsWith(':') ? `sample-${segment.slice(1)}` : segment))
		.join('/');
}

const DASHBOARD_ROUTES = [...SCREEN_ROUTES, ...AUXILIARY_ROUTES].filter(
	(route) => route.id === 'dashboard' || route.group.startsWith('dashboard')
);

function routeOf(hash: string): Resolution {
	return resolveLocation(hash);
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
	await tick();
}

afterEach(() => {
	window.location.hash = '';
});

describe('garde admin — redirection de la référence', () => {
	it('redirige un utilisateur standard depuis chaque route du dashboard', () => {
		expect(DASHBOARD_ROUTES.length).toBeGreaterThan(0);

		for (const route of DASHBOARD_ROUTES) {
			const resolution = routeOf(`#/${concretePath(route.path)}`);
			expect(isDashboardResolution(resolution), route.id).toBe(true);
			expect(dashboardRedirectTarget(resolution, connectedState(USER)), route.id).toBe('#/home');
		}
	});

	it('laisse passer un administrateur', () => {
		for (const route of DASHBOARD_ROUTES) {
			const resolution = routeOf(`#/${concretePath(route.path)}`);
			expect(dashboardRedirectTarget(resolution, connectedState(ADMIN)), route.id).toBeNull();
		}
	});

	it('ne redirige ni un visiteur inconnu ni un visiteur déconnecté', () => {
		const resolution = routeOf('#/dashboard/users');

		expect(dashboardRedirectTarget(resolution, UNKNOWN_CONNECTION)).toBeNull();
		expect(dashboardRedirectTarget(resolution, disconnectedState())).toBeNull();
	});

	it('ignore les routes qui ne sont pas sous /dashboard', () => {
		expect(isDashboardResolution(routeOf('#/home'))).toBe(false);
		expect(dashboardRedirectTarget(routeOf('#/home'), connectedState(USER))).toBeNull();
		expect(dashboardRedirectTarget(routeOf('#/metadata?id=x'), connectedState(USER))).toBeNull();
	});
});

describe('garde admin — aucun écran admin rendu', () => {
	it('redirige sans rendre le contenu protégé', async () => {
		const view = render(GuardHarness, {
			props: {
				access: 'admin',
				store: createConnectionStore(connectedState(USER)),
				redirectTo: '#/home'
			}
		});

		await settle();

		expect(window.location.hash).toBe('#/home');
		expect(view.queryByTestId('guarded-content')).not.toBeInTheDocument();
		expect(view.getByRole('status')).toHaveAccessibleName(/redirection/i);
	});

	it('rend le contenu pour un administrateur, même avec une cible de redirection', async () => {
		const view = render(GuardHarness, {
			props: {
				access: 'admin',
				store: createConnectionStore(connectedState(ADMIN)),
				redirectTo: '#/home'
			}
		});

		await settle();

		expect(window.location.hash).toBe('');
		expect(view.getByTestId('guarded-content')).toBeInTheDocument();
	});

	it('conserve l’écran « accès réservé » sans cible de redirection', () => {
		const view = render(GuardHarness, {
			props: { access: 'admin', store: createConnectionStore(connectedState(USER)) }
		});

		expect(view.getByRole('heading', { level: 1, name: /accès réservé/i })).toBeInTheDocument();
	});
});
