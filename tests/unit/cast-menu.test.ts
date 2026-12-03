import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';

import CastButton from '../../src/lib/playback/CastButton.svelte';
import CastMenu from '../../src/lib/playback/CastMenu.svelte';
import type { CastController, CastSnapshot } from '../../src/lib/playback/cast.js';
import { renderWithProviders } from '../helpers/render';

function snapshot(overrides: Partial<CastSnapshot> = {}): CastSnapshot {
	return {
		sdk: 'ready',
		connection: 'disconnected',
		receiverAvailable: false,
		deviceName: null,
		media: 'none',
		positionTicks: 0,
		durationTicks: null,
		error: null,
		...overrides
	};
}

function stubController(initial: CastSnapshot) {
	let current = initial;
	const listeners = new Set<(value: CastSnapshot) => void>();
	const calls: string[] = [];

	function emit(): void {
		for (const listener of listeners) listener(current);
	}

	const controller = {
		get snapshot(): CastSnapshot {
			return current;
		},
		subscribe(listener: (value: CastSnapshot) => void) {
			listeners.add(listener);
			listener(current);
			return () => listeners.delete(listener);
		},
		open(): Promise<CastSnapshot> {
			calls.push('open');
			return Promise.resolve(current);
		},
		connect(): Promise<CastSnapshot> {
			calls.push('connect');
			current = { ...current, connection: 'connected', deviceName: 'Salon' };
			emit();
			return Promise.resolve(current);
		},
		play(): void {
			calls.push('play');
		},
		pause(): void {
			calls.push('pause');
		},
		seek(positionTicks: number): void {
			calls.push(`seek:${positionTicks}`);
		},
		stop(): void {
			calls.push('stop');
		},
		disconnect(): Promise<number> {
			calls.push('disconnect');
			return Promise.resolve(current.positionTicks);
		}
	} as unknown as CastController;

	return {
		controller,
		calls,
		update(next: Partial<CastSnapshot>) {
			current = { ...current, ...next };
			emit();
		}
	};
}

describe('CastButton — entrée du menu', () => {
	it('rend un bouton accessible et signale l’état actif', async () => {
		let clicks = 0;
		const view = await renderWithProviders(CastButton, {
			props: { onclick: () => (clicks += 1) }
		});

		const button = view.getByTestId('cast-button');
		expect(button).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(button);
		expect(clicks).toBe(1);

		await view.rerender({ active: true });
		expect(view.getByTestId('cast-button')).toHaveAttribute('aria-pressed', 'true');
	});
});

describe('CastMenu — états honnêtes sans matériel', () => {
	it('ne charge le SDK qu’à l’ouverture du menu', async () => {
		const stub = stubController(snapshot({ sdk: 'idle' }));
		const view = await renderWithProviders(CastMenu, {
			props: { controller: stub.controller, open: false }
		});

		expect(view.queryByTestId('cast-menu')).toBeNull();
		expect(stub.calls).not.toContain('open');

		await view.rerender({ controller: stub.controller, open: true });
		await waitFor(() => expect(stub.calls).toContain('open'));
	});

	it('affiche la recherche puis l’absence d’appareil', async () => {
		const stub = stubController(snapshot({ sdk: 'loading' }));
		const view = await renderWithProviders(CastMenu, {
			props: { controller: stub.controller, open: true }
		});

		expect(view.getByTestId('cast-searching')).toBeVisible();

		stub.update({ sdk: 'ready', receiverAvailable: false });
		await waitFor(() => expect(view.getByTestId('cast-no-devices')).toBeVisible());
		expect(view.getByText('Aucun appareil détecté.')).toBeVisible();
	});

	it('affiche une erreur SDK bloqué et le repli local', async () => {
		const stub = stubController(
			snapshot({ sdk: 'unavailable', error: { kind: 'sdk-blocked' } })
		);
		const view = await renderWithProviders(CastMenu, {
			props: { controller: stub.controller, open: true }
		});

		const error = view.getByTestId('cast-error');
		expect(error).toHaveAttribute('data-kind', 'sdk-blocked');
		expect(view.getByText('La lecture continue sur cet appareil.')).toBeVisible();
	});

	it('liste l’appareil annoncé, connecte puis charge le média', async () => {
		const stub = stubController(snapshot({ receiverAvailable: true }));
		let loads = 0;
		const view = await renderWithProviders(CastMenu, {
			props: {
				controller: stub.controller,
				open: true,
				onConnect: () => {
					loads += 1;
				}
			}
		});

		const device = view.getByTestId('cast-device');
		expect(device).toHaveTextContent('Google Cast');
		expect(device).toHaveTextContent('Disponible');

		await fireEvent.click(device);
		await waitFor(() => expect(stub.calls).toEqual(['open', 'connect']));
		expect(loads).toBe(1);
	});

	it('affiche la session en lecture, la position et les commandes', async () => {
		const stub = stubController(
			snapshot({
				connection: 'connected',
				deviceName: 'Salon',
				media: 'playing',
				positionTicks: 125_000_000,
				durationTicks: 1_200_000_000
			})
		);
		const stopped: number[] = [];
		const view = await renderWithProviders(CastMenu, {
			props: {
				controller: stub.controller,
				open: true,
				title: 'Harbor Lights',
				seekBackSeconds: 10,
				seekForwardSeconds: 30,
				onStop: (positionTicks: number) => {
					stopped.push(positionTicks);
				}
			}
		});

		expect(view.getByTestId('cast-device-name')).toHaveTextContent('Salon');
		expect(view.getByTestId('cast-now-playing')).toHaveTextContent('Harbor Lights');
		expect(view.getByTestId('cast-position')).toHaveTextContent('0:12');

		await fireEvent.click(view.getByTestId('cast-pause'));
		expect(stub.calls).toContain('pause');

		await fireEvent.click(view.getByTestId('cast-forward'));
		expect(stub.calls).toContain('seek:425000000');

		await fireEvent.click(view.getByTestId('cast-stop'));
		await waitFor(() => expect(stub.calls).toContain('disconnect'));
		expect(stub.calls).toContain('stop');
		expect(stopped).toEqual([125_000_000]);
	});

	it('propose de reprendre la lecture quand elle est terminée sur le receiver', async () => {
		const stub = stubController(
			snapshot({
				connection: 'connected',
				deviceName: 'Salon',
				media: 'ended',
				positionTicks: 600_000_000,
				durationTicks: 600_000_000
			})
		);
		const view = await renderWithProviders(CastMenu, {
			props: { controller: stub.controller, open: true }
		});

		expect(view.getByTestId('cast-ended')).toBeVisible();
		expect(view.getByTestId('cast-play')).toBeVisible();
	});
});
