import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import DashboardPage from '#lib/dashboard/DashboardPage.svelte';
import { resetDashboardNavState } from '#lib/dashboard/nav-state.svelte.js';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';

function dashboardOf(hash: string): MatchedResolution {
	const resolution = resolveLocation(hash);
	expect(resolution.kind, `route attendue pour ${hash}`).toBe('route');
	if (resolution.kind !== 'route') throw new Error('route attendue');
	return resolution;
}

function renderDashboard(hash: string) {
	return render(DashboardPage, { props: { resolution: dashboardOf(hash) } });
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.location.hash = '';
	window.innerWidth = 1024;
	resetDashboardNavState();
});

describe('page conteneur du dashboard — cadre', () => {
	it('rend le titre, le fil d’Ariane et la navigation au niveau racine', () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard');

		expect(view.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeInTheDocument();
		expect(view.getByRole('navigation', { name: /fil d’ariane/i })).toBeInTheDocument();
		const navigation = view.getByRole('navigation', { name: /navigation de l’administration/i });
		expect(
			within(navigation).getByRole('link', { name: 'Tableau de bord' })
		).toHaveAttribute('aria-current', 'page');
		expect(view.getByRole('link', { name: /quitter l’administration/i })).toHaveAttribute(
			'href',
			'#/home'
		);
		expect(view.getByRole('heading', { level: 2, name: /écran en préparation/i })).toBeInTheDocument();
	});

	it('suit l’URL sur une page enfant et marque la section active', () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard/users');

		expect(view.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeInTheDocument();
		const navigation = view.getByRole('navigation', { name: /navigation de l’administration/i });
		const users = within(navigation).getByRole('link', { name: 'Utilisateurs' });

		expect(users).toHaveAttribute('aria-current', 'page');
		expect(within(navigation).getByRole('link', { name: 'Tableau de bord' })).not.toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	it('affiche le fil d’Ariane et la sous-navigation d’une page de groupe', () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard/libraries/display');
		const breadcrumb = view.getByRole('navigation', { name: /fil d’ariane/i });

		expect(within(breadcrumb).getByRole('link', { name: 'Tableau de bord' })).toHaveAttribute(
			'href',
			'#/dashboard'
		);
		expect(within(breadcrumb).getByRole('link', { name: 'Médiathèques' })).toHaveAttribute(
			'href',
			'#/dashboard/libraries'
		);
		expect(within(breadcrumb).getByText('Affichage')).toHaveAttribute('aria-current', 'page');

		const tabs = view.getByRole('navigation', { name: /sous-navigation/i });
		expect(within(tabs).getAllByRole('link')).toHaveLength(4);
		expect(within(tabs).getByRole('link', { name: 'Affichage' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(within(tabs).getByRole('link', { name: 'Médiathèques' })).not.toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	it('n’affiche pas de sous-navigation hors groupe', () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard/networking');

		expect(view.queryByRole('navigation', { name: /sous-navigation/i })).not.toBeInTheDocument();
	});
});

describe('page conteneur du dashboard — sous-sections repliables', () => {
	it('replie les sous-sections par défaut et les déplie au clic', async () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard');
		const navigation = view.getByRole('navigation', { name: /navigation de l’administration/i });
		const libraries = within(navigation).getByRole('button', { name: 'Médiathèques' });
		const playback = within(navigation).getByRole('button', { name: 'Lecture' });

		expect(libraries).toHaveAttribute('aria-expanded', 'false');
		expect(playback).toHaveAttribute('aria-expanded', 'false');
		expect(within(navigation).queryByRole('link', { name: 'Affichage' })).not.toBeInTheDocument();
		expect(
			within(navigation).queryByRole('link', { name: 'Transcodage' })
		).not.toBeInTheDocument();

		await fireEvent.click(libraries);

		expect(libraries).toHaveAttribute('aria-expanded', 'true');
		expect(within(navigation).getByRole('link', { name: 'Affichage' })).toBeInTheDocument();
		expect(playback).toHaveAttribute('aria-expanded', 'false');

		await fireEvent.click(within(navigation).getByTestId('group-chevron-playback'));

		expect(playback).toHaveAttribute('aria-expanded', 'true');
		expect(within(navigation).getByRole('link', { name: 'Transcodage' })).toBeInTheDocument();

		await fireEvent.click(libraries);

		expect(libraries).toHaveAttribute('aria-expanded', 'false');
		expect(within(navigation).queryByRole('link', { name: 'Affichage' })).not.toBeInTheDocument();
	});

	it('ouvre automatiquement la section de la route courante', () => {
		window.innerWidth = 1440;
		const view = renderDashboard('#/dashboard/libraries/display');
		const navigation = view.getByRole('navigation', { name: /navigation de l’administration/i });
		const libraries = within(navigation).getByRole('button', { name: 'Médiathèques' });

		expect(libraries).toHaveAttribute('aria-expanded', 'true');
		expect(within(navigation).getByRole('link', { name: 'Affichage' })).toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	it('garde la section ouverte en naviguant à l’intérieur', () => {
		window.innerWidth = 1440;
		const first = renderDashboard('#/dashboard/libraries/display');
		first.unmount();

		const second = renderDashboard('#/dashboard/libraries/nfo');
		const navigation = second.getByRole('navigation', {
			name: /navigation de l’administration/i
		});

		expect(within(navigation).getByRole('button', { name: 'Médiathèques' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		expect(within(navigation).getByRole('link', { name: 'Paramètres NFO' })).toHaveAttribute(
			'aria-current',
			'page'
		);
	});
});

describe('page conteneur du dashboard — mobile', () => {
	it('ouvre le tiroir, piège le focus, se ferme à Échap et le rend au déclencheur', async () => {
		window.innerWidth = 390;
		const view = renderDashboard('#/dashboard/users');
		await settle();

		expect(
			view.queryByRole('navigation', { name: /navigation de l’administration/i })
		).not.toBeInTheDocument();
		const trigger = view.getByRole('button', {
			name: /ouvrir la navigation d’administration/i
		});
		await fireEvent.click(trigger);

		const dialog = view.getByRole('dialog', { name: /navigation de l’administration/i });
		expect(dialog).toBeInTheDocument();
		expect(trigger).toHaveAttribute('aria-expanded', 'true');

		const close = within(dialog).getByRole('button', {
			name: /fermer la navigation d’administration/i
		});
		await tick();
		expect(close).toHaveFocus();

		const links = within(dialog).getAllByRole('link');
		links[links.length - 1].focus();
		await fireEvent.keyDown(dialog, { key: 'Tab' });
		expect(close).toHaveFocus();

		await fireEvent.keyDown(dialog, { key: 'Escape' });
		expect(
			view.queryByRole('dialog', { name: /navigation de l’administration/i })
		).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
	});

	it('ferme le tiroir après une navigation', async () => {
		window.innerWidth = 390;
		const view = renderDashboard('#/dashboard');
		await settle();

		await fireEvent.click(
			view.getByRole('button', { name: /ouvrir la navigation d’administration/i })
		);
		const dialog = view.getByRole('dialog', { name: /navigation de l’administration/i });
		await fireEvent.click(within(dialog).getByRole('link', { name: 'Utilisateurs' }));

		expect(
			view.queryByRole('dialog', { name: /navigation de l’administration/i })
		).not.toBeInTheDocument();
	});
});
