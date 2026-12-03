import { describe, expect, it } from 'bun:test';

import {
	DASHBOARD_ROUTE_IDS,
	dashboardBreadcrumb,
	dashboardRouteMeta,
	dashboardTabs,
	dashboardTitleKey,
	isDashboardNavGroupActive,
	isDashboardNavLinkActive,
	isDashboardPath,
	isNavigationGroup,
	type DashboardNavGroup,
	type DashboardNavLink
} from '#lib/dashboard/navigation.js';
import { getScreenEntry } from '#lib/router/screens.js';
import { resolveLocation } from '#lib/router/match.js';
import { AUXILIARY_ROUTES, SCREEN_ROUTES } from '#lib/router/routes.js';

function navLink(path: string, prefix = false): DashboardNavLink {
	return { id: path, labelKey: 'TabDashboard', href: `#/${path}`, path, prefix };
}

function navGroup(path: string, children: DashboardNavLink[]): DashboardNavGroup {
	return { id: path, labelKey: 'TabDashboard', href: `#/${path}`, path, children };
}

function matched(hash: string) {
	const resolution = resolveLocation(hash);
	expect(resolution.kind, `route attendue pour ${hash}`).toBe('route');
	if (resolution.kind !== 'route') throw new Error('route attendue');
	return resolution;
}

describe('navigation admin — sections du tiroir', () => {
	it('reprend les sections et l’ordre de la référence', () => {
		expect(DASHBOARD_ROUTE_IDS).toContain('dashboard');
		expect(DASHBOARD_ROUTE_IDS).toContain('dashboard-users');
		expect(DASHBOARD_ROUTE_IDS).toContain('dashboard-livetv-tuner');
	});

	it('déclare une entrée de registre pour chaque route du dashboard', () => {
		const dashboardRoutes = [...SCREEN_ROUTES, ...AUXILIARY_ROUTES].filter(
			(route) => route.id === 'dashboard' || route.group.startsWith('dashboard')
		);

		expect(dashboardRoutes).toHaveLength(DASHBOARD_ROUTE_IDS.length);
		for (const route of dashboardRoutes) {
			expect(route.access, route.id).toBe('admin');
			expect(getScreenEntry(route.id), route.id).not.toBeNull();
		}
	});

	it('distingue les chemins du dashboard du reste de l’application', () => {
		expect(isDashboardPath('dashboard')).toBe(true);
		expect(isDashboardPath('dashboard/users')).toBe(true);
		expect(isDashboardPath('dashboardish')).toBe(false);
		expect(isDashboardPath('home')).toBe(false);
	});
});

describe('navigation admin — section active', () => {
	it('marque la sous-page active sans activer ses voisines', () => {
		const resolution = matched('#/dashboard/libraries/display');
		const libraries = dashboardRouteMeta(resolution.route.id)?.tabs;
		const group = navGroup('dashboard/libraries', [
			navLink('dashboard/libraries'),
			navLink('dashboard/libraries/display'),
			navLink('dashboard/libraries/metadata'),
			navLink('dashboard/libraries/nfo')
		]);

		expect(isDashboardNavLinkActive(group.children[1], resolution.path)).toBe(true);
		expect(isDashboardNavLinkActive(group.children[0], resolution.path)).toBe(false);
		expect(isDashboardNavGroupActive(group, resolution.path)).toBe(true);
		expect(libraries).toBe('libraries');
	});

	it('marque l’entrée Utilisateurs active sur une sous-page paramétrée', () => {
		const resolution = matched('#/dashboard/users/user-1/display');
		const users = navLink('dashboard/users', true);

		expect(isDashboardNavLinkActive(users, resolution.path)).toBe(true);
		expect(isDashboardNavLinkActive(users, 'dashboard/users-add')).toBe(false);
	});

	it('n’active aucune entrée de groupe hors de son préfixe', () => {
		const group = navGroup('dashboard/playback', [
			navLink('dashboard/playback/transcoding')
		]);

		expect(isDashboardNavGroupActive(group, 'dashboard/networking')).toBe(false);
		expect(isDashboardNavLinkActive(group.children[0], 'dashboard/networking')).toBe(false);
	});
});

describe('navigation admin — fil d’Ariane et titres', () => {
	it('construit le fil d’Ariane d’une page imbriquée', () => {
		const crumbs = dashboardBreadcrumb(matched('#/dashboard/libraries/display'));

		expect(crumbs.map((crumb) => crumb.labelKey)).toEqual([
			'TabDashboard',
			'HeaderLibraries',
			'Display'
		]);
		expect(crumbs[0].href).toBe('#/dashboard');
		expect(crumbs[1].href).toBe('#/dashboard/libraries');
		expect(crumbs[2].href).toBeUndefined();
	});

	it('garde le tableau de bord racine sur un seul niveau', () => {
		expect(dashboardBreadcrumb(matched('#/dashboard'))).toEqual([
			{ labelKey: 'TabDashboard' }
		]);
	});

	it('nomme chaque page avec une clé i18n', () => {
		expect(dashboardTitleKey(matched('#/dashboard'))).toBe('TabDashboard');
		expect(dashboardTitleKey(matched('#/dashboard/settings'))).toBe('General');
		expect(dashboardTitleKey(matched('#/dashboard/logs/server.log'))).toBe('App.AdminLogFile');
		expect(dashboardTitleKey(matched('#/dashboard/plugins/repositories'))).toBe(
			'App.AdminPluginRepositories'
		);
	});
});

describe('navigation admin — sous-navigation par page', () => {
	it('expose les quatre onglets des médiathèques avec l’onglet actif', () => {
		const tabs = dashboardTabs(matched('#/dashboard/libraries/metadata'));

		expect(tabs.map((tab) => tab.href)).toEqual([
			'#/dashboard/libraries',
			'#/dashboard/libraries/display',
			'#/dashboard/libraries/metadata',
			'#/dashboard/libraries/nfo'
		]);
		expect(tabs.filter((tab) => isDashboardNavLinkActive(tab, 'dashboard/libraries/metadata'))).toHaveLength(1);
	});

	it('expose les onglets de lecture et de plugins', () => {
		expect(dashboardTabs(matched('#/dashboard/playback/transcoding')).map((tab) => tab.href)).toEqual([
			'#/dashboard/playback/transcoding',
			'#/dashboard/playback/resume',
			'#/dashboard/playback/streaming',
			'#/dashboard/playback/trickplay'
		]);
		expect(dashboardTabs(matched('#/dashboard/plugins/demo')).map((tab) => tab.href)).toEqual([
			'#/dashboard/plugins',
			'#/dashboard/plugins/repositories'
		]);
	});

	it('ne rend aucune sous-navigation hors des groupes', () => {
		expect(dashboardTabs(matched('#/dashboard/networking'))).toEqual([]);
		expect(dashboardTabs(matched('#/dashboard'))).toEqual([]);
	});

	it('reconnaît les groupes de navigation', () => {
		const tabs = dashboardTabs(matched('#/dashboard/libraries'));
		expect(isNavigationGroup(navGroup('x', [...tabs]))).toBe(true);
		expect(isNavigationGroup(navLink('x'))).toBe(false);
	});
});

describe('404 du dashboard', () => {
	it('retombe sur le fallback explicite, sans cadre admin', () => {
		const resolution = resolveLocation('#/dashboard/inconnu');

		expect(resolution.kind).toBe('fallback');
		expect(dashboardRouteMeta('dashboard-inconnu')).toBeNull();
		expect(dashboardTabs(resolution as never)).toEqual([]);
	});
});
