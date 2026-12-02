import { describe, expect, it } from 'bun:test';

import {
	ServiceWorkerUpdates,
	type ServiceWorkerContainerLike,
	type ServiceWorkerRegistrationLike,
	type ServiceWorkerWorkerLike
} from '#lib/ui/states/service-worker.svelte.js';

class FakeWorker implements ServiceWorkerWorkerLike {
	state = 'installing';
	#listeners = new Set<() => void>();
	readonly messages: unknown[] = [];

	addEventListener(_type: 'statechange', listener: () => void): void {
		this.#listeners.add(listener);
	}

	postMessage(message: unknown): void {
		this.messages.push(message);
	}

	install(): void {
		this.state = 'installed';
		for (const listener of this.#listeners) listener();
	}
}

class FakeRegistration implements ServiceWorkerRegistrationLike {
	waiting: FakeWorker | null = null;
	installing: FakeWorker | null = null;
	#listeners = new Set<() => void>();

	addEventListener(_type: 'updatefound', listener: () => void): void {
		this.#listeners.add(listener);
	}

	updateFound(): void {
		for (const listener of this.#listeners) listener();
	}
}

class FakeContainer implements ServiceWorkerContainerLike {
	controller: FakeWorker | null = null;
	readonly registrations: Array<{ url: string; options?: { scope?: string } }> = [];
	#listeners = new Set<() => void>();
	#registration = new FakeRegistration();
	failRegistration = false;

	get registration(): FakeRegistration {
		return this.#registration;
	}

	async register(url: string, options?: { scope?: string }): Promise<FakeRegistration> {
		this.registrations.push({ url, options });
		if (this.failRegistration) throw new Error('enregistrement refusé');
		return this.#registration;
	}

	addEventListener(_type: 'controllerchange', listener: () => void): void {
		this.#listeners.add(listener);
	}

	controllerChanged(): void {
		for (const listener of this.#listeners) listener();
	}
}

describe('ServiceWorkerUpdates — mise à jour proposée, jamais forcée', () => {
	it('enregistre une URL absolue et un scope explicite sous /web', async () => {
		const container = new FakeContainer();
		const updates = new ServiceWorkerUpdates({ container, reload: () => {}, baseUrl: '/web/' });

		expect(updates.url).toBe('/web/sw.js');
		expect(updates.scope).toBe('/web/');

		await updates.start();

		expect(container.registrations).toEqual([
			{ url: '/web/sw.js', options: { scope: '/web/' } }
		]);
	});

	it('enregistre /sw.js à la racine quand le client est monté à la racine', async () => {
		const container = new FakeContainer();
		const updates = new ServiceWorkerUpdates({ container, reload: () => {}, baseUrl: '/' });

		await updates.start();

		expect(container.registrations).toEqual([
			{ url: '/sw.js', options: { scope: '/' } }
		]);
	});

	it('ignore la première installation (aucune bannière)', async () => {
		const container = new FakeContainer();
		const updates = new ServiceWorkerUpdates({ container, reload: () => {} });

		container.registration.waiting = new FakeWorker();
		await updates.start();

		expect(updates.status).toBe('idle');
	});

	it('propose la mise à jour quand un nouveau worker attend un client contrôlé', async () => {
		const container = new FakeContainer();
		container.controller = new FakeWorker();
		const updates = new ServiceWorkerUpdates({ container, reload: () => {} });

		await updates.start();
		expect(updates.status).toBe('idle');

		const installing = new FakeWorker();
		container.registration.installing = installing;
		container.registration.updateFound();
		expect(updates.status).toBe('idle');

		installing.install();
		expect(updates.status).toBe('available');
	});

	it('ne recharge qu’après acceptation explicite', async () => {
		const container = new FakeContainer();
		container.controller = new FakeWorker();
		const waiting = new FakeWorker();
		container.registration.waiting = waiting;
		let reloads = 0;
		const updates = new ServiceWorkerUpdates({
			container,
			reload: () => {
				reloads += 1;
			}
		});

		await updates.start();
		expect(updates.status).toBe('available');
		expect(reloads).toBe(0);

		updates.apply();
		expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);
		expect(reloads).toBe(0);

		container.controllerChanged();
		expect(reloads).toBe(1);
	});

	it('reporte la mise à jour sans l’appliquer', async () => {
		const container = new FakeContainer();
		container.controller = new FakeWorker();
		const waiting = new FakeWorker();
		container.registration.waiting = waiting;
		let reloads = 0;
		const updates = new ServiceWorkerUpdates({
			container,
			reload: () => {
				reloads += 1;
			}
		});

		await updates.start();
		updates.dismiss();

		expect(updates.status).toBe('idle');
		expect(waiting.messages).toEqual([]);
		expect(reloads).toBe(0);
	});

	it('reste silencieux si l’enregistrement échoue', async () => {
		const container = new FakeContainer();
		container.failRegistration = true;
		const updates = new ServiceWorkerUpdates({ container, reload: () => {} });

		await updates.start();

		expect(updates.status).toBe('idle');
	});
});
