import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';

import type { SessionInfoDto } from '#lib/api/index.js';
import RemoteControl from '../../src/lib/remote/RemoteControl.svelte';
import {
	createRemoteControlStore,
	type RemoteControlApi
} from '../../src/lib/remote/store.svelte.js';
import { createManualTimer } from '../helpers/manual-timer';
import { renderWithProviders } from '../helpers/render';

const TICKS = 10_000_000;
const OWN_DEVICE = 'device-this';

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: 'session-salon',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-salon',
		DeviceName: 'Salon',
		Client: 'Jellyfin Android TV',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		SupportedCommands: ['MoveUp', 'Select', 'Back', 'DisplayMessage', 'SendString'],
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 100 * TICKS },
		PlayState: { PositionTicks: 10 * TICKS, IsPaused: false, CanSeek: true },
		...overrides
	};
}

function harness(options: { sessions?: SessionInfoDto[]; fails?: boolean } = {}) {
	const timer = createManualTimer();
	const calls = {
		messages: [] as Array<{ id: string; header?: string; text: string }>,
		commands: [] as Array<{ id: string; name?: string; arguments?: Record<string, string> }>,
		playstates: [] as Array<{ id: string; command: string; ticks?: number }>
	};

	let sessions = (options.sessions ?? [session()]).map((entry) => ({ ...entry }));

	const client: RemoteControlApi = {
		async getSessions() {
			if (options.fails) throw new Error('serveur injoignable');
			return sessions.map((entry) => ({ ...entry }));
		},
		async sendSessionMessage(id, message) {
			calls.messages.push({
				id,
				header: message.Header ?? undefined,
				text: message.Text ?? ''
			});
		},
		async sendCommand(id, command) {
			calls.commands.push({ id, name: command.Name, arguments: command.Arguments });
		},
		async sendPlayStateCommand(id, command, params) {
			calls.playstates.push({ id, command, ticks: params?.seekPositionTicks ?? undefined });
			sessions = sessions.map((entry) => {
				if (entry.Id !== id) return entry;
				const playState = { ...(entry.PlayState ?? {}) };
				if (command === 'Pause') playState.IsPaused = true;
				if (command === 'Unpause') playState.IsPaused = false;
				return { ...entry, PlayState: playState };
			});
		}
	};

	const store = createRemoteControlStore({ client, ownDeviceId: OWN_DEVICE, timer });

	return { store, timer, calls };
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await tick();
}

async function open(store: ReturnType<typeof harness>['store']) {
	const view = await renderWithProviders(RemoteControl, { props: { store } });
	await fireEvent.click(view.getByTestId('remote-toggle'));
	await flush();
	return view;
}

describe('composant télécommande', () => {
	it('est replié au départ et ne charge rien avant ouverture', async () => {
		const { store } = harness();
		const view = await renderWithProviders(RemoteControl, { props: { store } });

		expect(view.getByTestId('remote-toggle')).toHaveAttribute('aria-expanded', 'false');
		expect(view.queryByTestId('remote-now')).toBeNull();
		expect(store.status).toBe('idle');
	});

	it('ouvre le panneau et affiche la session pilotée telle que le serveur la décrit', async () => {
		const { store } = harness();
		const view = await open(store);

		expect(view.getByTestId('remote-toggle')).toHaveAttribute('aria-expanded', 'true');
		expect(view.getByTestId('remote-target-name')).toHaveTextContent('Salon — Alice');
		expect(view.getByTestId('remote-state')).toHaveTextContent('En lecture');
		expect(view.getByTestId('remote-media-title')).toHaveTextContent('Dune');
		expect(view.getByRole('button', { name: 'Pause' })).toBeEnabled();
	});

	it('ne crée aucun média dans le panneau', async () => {
		const { store } = harness();
		const view = await open(store);

		const section = view.getByTestId('remote-control');
		expect(section.querySelectorAll('audio, video')).toHaveLength(0);
	});

	it('pause puis affiche l’état renvoyé par le serveur', async () => {
		const { store, calls } = harness();
		const view = await open(store);

		await fireEvent.click(view.getByTestId('remote-playpause'));
		await flush();

		expect(calls.playstates).toEqual([{ id: 'session-salon', command: 'Pause', ticks: undefined }]);
		expect(view.getByTestId('remote-state')).toHaveTextContent('En pause');
		expect(view.getByRole('button', { name: 'Lire' })).toBeInTheDocument();
	});

	it('envoie le titre et le texte du message', async () => {
		const { store, calls } = harness();
		const view = await open(store);

		await fireEvent.input(view.getByTestId('remote-message-header'), {
			target: { value: 'Bonjour' }
		});
		await fireEvent.input(view.getByTestId('remote-message-text'), {
			target: { value: 'Le film commence' }
		});
		await fireEvent.submit(view.getByTestId('remote-message-form'));
		await flush();

		expect(calls.messages).toEqual([
			{ id: 'session-salon', header: 'Bonjour', text: 'Le film commence' }
		]);
		expect(view.getByTestId('remote-announcer')).toHaveTextContent('Message envoyé.');
	});

	it('envoie le texte saisi comme `SendString`', async () => {
		const { store, calls } = harness();
		const view = await open(store);

		await fireEvent.input(view.getByTestId('remote-text'), { target: { value: 'pizza' } });
		await fireEvent.submit(view.getByTestId('remote-text-form'));
		await flush();

		expect(calls.commands).toEqual([
			{ id: 'session-salon', name: 'SendString', arguments: { String: 'pizza' } }
		]);
	});

	it('navigue avec les flèches annoncées et désactive les autres', async () => {
		const { store, calls } = harness();
		const view = await open(store);

		expect(view.getByTestId('remote-nav-right')).toBeDisabled();
		await fireEvent.click(view.getByTestId('remote-nav-select'));
		await flush();

		expect(calls.commands).toEqual([{ id: 'session-salon', name: 'Select', arguments: undefined }]);
	});

	it('change de cible quand plusieurs sessions sont disponibles', async () => {
		const other = session({
			Id: 'session-cuisine',
			DeviceId: 'device-cuisine',
			DeviceName: 'Cuisine',
			UserName: 'Bob',
			NowPlayingItem: { Id: 'item-2', Name: 'Severance', RunTimeTicks: 50 * TICKS },
			SupportedCommands: ['MoveUp', 'Select', 'Back']
		});
		const { store, calls } = harness({ sessions: [session(), other] });
		const view = await open(store);

		const select = view.getByTestId('remote-target-select');
		expect(select).toBeInTheDocument();
		await fireEvent.change(select, { target: { value: 'session-cuisine' } });
		await flush();

		expect(view.getByTestId('remote-media-title')).toHaveTextContent('Severance');
		expect(view.queryByTestId('remote-message-form')).toBeNull();

		await fireEvent.click(view.getByTestId('remote-nav-up'));
		await flush();
		expect(calls.commands.at(-1)).toEqual({
			id: 'session-cuisine',
			name: 'MoveUp',
			arguments: undefined
		});
	});

	it('affiche l’absence de session pilotable', async () => {
		const { store } = harness({ sessions: [] });
		const view = await open(store);

		expect(view.getByTestId('remote-empty')).toHaveTextContent(
			'Aucune autre session ne peut être pilotée'
		);
	});

	it('signale une liste de sessions injoignable avec un bouton de reprise', async () => {
		const { store } = harness({ fails: true });
		const view = await open(store);

		expect(view.getByRole('alert')).toHaveTextContent(
			'Les sessions actives n’ont pas pu être chargées.'
		);
		expect(view.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
	});
});
