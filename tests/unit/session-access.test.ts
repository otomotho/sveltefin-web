import { describe, expect, it } from 'bun:test';

import { guardAccessForHash } from '#lib/session/access.js';

describe('garde de route du shell', () => {
	it('laisse les écrans publics accessibles sans session', () => {
		expect(guardAccessForHash('#/login')).toBe('public');
		expect(guardAccessForHash('#/forgotpassword')).toBe('public');
		expect(guardAccessForHash('#/addserver')).toBe('public');
	});

	it('exige une session pour les écrans utilisateur', () => {
		expect(guardAccessForHash('')).toBe('user');
		expect(guardAccessForHash('#/home')).toBe('user');
		expect(guardAccessForHash('#/movies')).toBe('user');
		expect(guardAccessForHash('#/details?id=abc')).toBe('user');
	});

	it('réserve le tableau de bord aux administrateurs', () => {
		expect(guardAccessForHash('#/dashboard')).toBe('admin');
		expect(guardAccessForHash('#/dashboard/users')).toBe('admin');
		expect(guardAccessForHash('#/dashboard/settings')).toBe('admin');
	});

	it('traite l’assistant de premier lancement comme public', () => {
		expect(guardAccessForHash('#/wizard/start')).toBe('public');
	});

	it('garde les routes inconnues accessibles (placeholder existant)', () => {
		expect(guardAccessForHash('#/route-inconnue')).toBe('public');
	});
});
