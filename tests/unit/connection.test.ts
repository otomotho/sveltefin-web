import { describe, expect, it } from 'bun:test';

import {
	UNKNOWN_CONNECTION,
	canAccess,
	connectedState,
	createConnectionStore,
	disconnectedState,
	getConnectionStore,
	setConnectionStore
} from '#lib/session/connection.svelte.js';

describe('store de connexion', () => {
	it('démarre dans l’état unknown, sans utilisateur', () => {
		const store = createConnectionStore();

		expect(store.state).toEqual({ status: 'unknown', user: null });
		expect(store.state).toBe(UNKNOWN_CONNECTION);
	});

	it('expose un store par défaut remplaçable (injection)', () => {
		const custom = createConnectionStore(
			connectedState({ id: 'user-1', name: 'Ada', isAdmin: true })
		);

		setConnectionStore(custom);

		expect(getConnectionStore()).toBe(custom);
		expect(getConnectionStore().state.user?.name).toBe('Ada');
	});

	it('remplace l’état et revient à unknown au reset', () => {
		const store = createConnectionStore();

		store.set(disconnectedState());
		expect(store.state.status).toBe('disconnected');

		store.reset();
		expect(store.state).toBe(UNKNOWN_CONNECTION);
	});
});

describe('garde d’accès', () => {
	it('laisse passer public quel que soit l’état', () => {
		expect(canAccess('public', UNKNOWN_CONNECTION)).toBe(true);
		expect(canAccess('public', disconnectedState())).toBe(true);
		expect(canAccess('public', connectedState({ id: 'u', name: 'U', isAdmin: false }))).toBe(
			true
		);
	});

	it('refuse user et admin sans session', () => {
		expect(canAccess('user', UNKNOWN_CONNECTION)).toBe(false);
		expect(canAccess('admin', UNKNOWN_CONNECTION)).toBe(false);
		expect(canAccess('user', disconnectedState())).toBe(false);
		expect(canAccess('admin', disconnectedState())).toBe(false);
	});

	it('autorise user dès qu’une session est ouverte', () => {
		expect(canAccess('user', connectedState({ id: 'u', name: 'U', isAdmin: false }))).toBe(true);
	});

	it('réserve admin aux administrateurs', () => {
		expect(canAccess('admin', connectedState({ id: 'u', name: 'U', isAdmin: false }))).toBe(
			false
		);
		expect(canAccess('admin', connectedState({ id: 'a', name: 'A', isAdmin: true }))).toBe(true);
	});
});
