import { describe, expect, it } from 'bun:test';

import type { SessionInfoDto } from '#lib/api/index.js';
import {
	SEEK_STEPS,
	buildRemoteTargets,
	durationLabel,
	positionLabel,
	progressPermille,
	resolveTarget,
	shiftedTicks,
	supportsCommand,
	ticksFromPermille
} from '../../src/lib/remote/model.js';

const TICKS = 10_000_000;

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: 'session-1',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-salon',
		DeviceName: 'Salon',
		Client: 'Jellyfin Web',
		ApplicationVersion: '10.11.0',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		SupportedCommands: [
			'MoveUp',
			'MoveDown',
			'MoveLeft',
			'MoveRight',
			'Select',
			'Back',
			'DisplayMessage',
			'SendString'
		],
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 100 * TICKS },
		PlayState: { PositionTicks: 10 * TICKS, IsPaused: false, CanSeek: true },
		...overrides
	};
}

describe('modèle de la télécommande', () => {
	it('ne retient que les sessions pilotables et jamais la nôtre', () => {
		const sessions = [
			session(),
			session({ Id: 'own', DeviceId: 'device-this', DeviceName: 'Téléphone' }),
			session({ Id: 'no-control', SupportsRemoteControl: false }),
			session({ Id: undefined })
		];

		const targets = buildRemoteTargets(sessions, 'device-this');

		expect(targets.map((target) => target.id)).toEqual(['session-1']);
	});

	it('classe lecture en cours, pause puis inactive', () => {
		const sessions = [
			session({
				Id: 'idle',
				DeviceId: 'a',
				DeviceName: 'A',
				NowPlayingItem: undefined,
				PlayState: undefined
			}),
			session({
				Id: 'paused',
				DeviceId: 'b',
				DeviceName: 'B',
				PlayState: { PositionTicks: 0, IsPaused: true, CanSeek: true }
			}),
			session({ Id: 'playing', DeviceId: 'c', DeviceName: 'C' })
		];

		expect(buildRemoteTargets(sessions).map((target) => target.id)).toEqual([
			'playing',
			'paused',
			'idle'
		]);
	});

	it('compose un libellé lisible, avec repli sur le client', () => {
		const [target] = buildRemoteTargets([
			session({ DeviceName: null, UserName: null, Client: 'Jellyfin Android TV' })
		]);

		expect(target?.label).toBe('Jellyfin Android TV');
	});

	it('garde la sélection tant que la session existe, puis retombe sur la première', () => {
		const targets = buildRemoteTargets([
			session({ Id: 'a', DeviceId: 'a' }),
			session({ Id: 'b', DeviceId: 'b' })
		]);

		expect(resolveTarget(targets, 'b')?.id).toBe('b');
		expect(resolveTarget(targets, 'disparue')?.id).toBe('a');
		expect(resolveTarget([], 'a')).toBeNull();
	});

	it('n’expose que les commandes annoncées par la session', () => {
		const [target] = buildRemoteTargets([session({ SupportedCommands: ['Select', 'Back'] })]);

		expect(supportsCommand(target ?? null, 'Select')).toBe(true);
		expect(supportsCommand(target ?? null, 'MoveUp')).toBe(false);
		expect(supportsCommand(null, 'Select')).toBe(false);
	});

	it('calcule la progression et les déplacements relatifs bornés', () => {
		const [target] = buildRemoteTargets([session()], null);

		expect(progressPermille(10 * TICKS, 100 * TICKS)).toBe(100);
		expect(progressPermille(null, 100 * TICKS)).toBe(0);
		expect(progressPermille(10, 0)).toBe(0);
		expect(positionLabel(target ?? null)).toBe('0:10');
		expect(durationLabel(target ?? null)).toBe('1:40');

		expect(shiftedTicks(target ?? null, -10)).toBe(0);
		expect(shiftedTicks(target ?? null, 30)).toBe(40 * TICKS);
		expect(shiftedTicks(target ?? null, 10_000)).toBe(100 * TICKS);
	});

	it('convertit le curseur en ticks', () => {
		const [target] = buildRemoteTargets([session()], null);

		expect(ticksFromPermille(target ?? null, 0)).toBe(0);
		expect(ticksFromPermille(target ?? null, SEEK_STEPS)).toBe(100 * TICKS);
		expect(ticksFromPermille(target ?? null, 250)).toBe(25 * TICKS);
		expect(ticksFromPermille(target ?? null, 2_000)).toBe(100 * TICKS);
	});

	it('refuse le seek sans capacité ou sans durée', () => {
		const [noSeek] = buildRemoteTargets([
			session({ PlayState: { PositionTicks: 10 * TICKS, CanSeek: false } })
		]);
		const [noRuntime] = buildRemoteTargets([
			session({ NowPlayingItem: { Name: 'Flux' }, PlayState: { CanSeek: true } })
		]);

		expect(noSeek?.canSeek).toBe(false);
		expect(noRuntime?.canSeek).toBe(false);
	});
});
