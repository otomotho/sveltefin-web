import { describe, expect, it } from 'bun:test';
import { makeItem, makeLibrary, makePlaybackInfo, makeUser, type DeepPartial } from '../factories';
import type { BaseItemDto, UserDto } from '@jellyfin/sdk/lib/generated-client/models';

describe('makeItem', () => {
	it('produit un BaseItemDto déterministe et minimal', () => {
		const item = makeItem();

		expect(item.Type).toBe('Movie');
		expect(item.MediaType).toBe('Video');
		expect(item.IsFolder).toBe(false);
		expect(item.RunTimeTicks).toBe(72000000000);
		expect(item.UserData?.Key).toBe(item.Id);
	});

	it('applique des overrides typés, y compris imbriqués', () => {
		const item = makeItem({
			Name: 'Overridden',
			ProductionYear: 1999,
			UserData: { Played: true, PlayCount: 3 }
		});

		expect(item.Name).toBe('Overridden');
		expect(item.ProductionYear).toBe(1999);
		expect(item.UserData?.Played).toBe(true);
		expect(item.UserData?.PlayCount).toBe(3);
		// La fusion profonde conserve les clés non surchargées.
		expect(item.UserData?.IsFavorite).toBe(false);
		expect(item.UserData?.Key).toBe(item.Id);
	});

	it('renvoie un objet neuf à chaque appel (pas de mutation partagée)', () => {
		const first = makeItem({ Name: 'Premier' });
		first.UserData!.Played = true;

		const second = makeItem();

		expect(second.Name).toBe('Fixture Movie');
		expect(second.UserData?.Played).toBe(false);
	});

	it('refuse une propriété inconnue du SDK à la compilation', () => {
		// @ts-expect-error — `NotAField` n'existe pas dans BaseItemDto : la factory
		// n'autorise que des overrides typés.
		const overrides: DeepPartial<BaseItemDto> = { NotAField: true };
		expect(overrides).toBeDefined();
	});
});

describe('makeUser', () => {
	it('produit un UserDto avec configuration et politique', () => {
		const user = makeUser();

		expect(user.Name).toBe('thomas');
		expect(user.Policy?.IsAdministrator).toBe(false);
		expect(user.Policy?.AuthenticationProviderId).toContain('DefaultAuthenticationProvider');
		expect(user.Configuration?.SubtitleLanguagePreference).toBe('fre');
	});

	it('fusionne un override imbriqué de politique', () => {
		const user = makeUser({ Policy: { IsAdministrator: true } });

		expect(user.Policy?.IsAdministrator).toBe(true);
		expect(user.Policy?.EnableMediaPlayback).toBe(true);
	});

	it('reste typé UserDto', () => {
		const user: UserDto = makeUser({ Name: 'autre' });
		expect(user.Name).toBe('autre');
	});
});

describe('makeLibrary', () => {
	it('produit un CollectionFolder de type movies', () => {
		const library = makeLibrary();

		expect(library.Type).toBe('CollectionFolder');
		expect(library.CollectionType).toBe('movies');
		expect(library.IsFolder).toBe(true);
	});

	it('accepte un autre type de bibliothèque', () => {
		const library = makeLibrary({ Name: 'Séries', CollectionType: 'tvshows' });

		expect(library.Name).toBe('Séries');
		expect(library.CollectionType).toBe('tvshows');
	});
});

describe('makePlaybackInfo', () => {
	it('produit une source 4K HEVC avec ses pistes', () => {
		const playback = makePlaybackInfo();
		const source = playback.MediaSources?.[0];

		expect(playback.PlaySessionId).toBeTruthy();
		expect(source?.Container).toBe('mkv');
		expect(source?.SupportsDirectPlay).toBe(true);
		expect(source?.MediaStreams?.map((stream) => stream.Type)).toEqual(['Video', 'Audio']);
		expect(source?.MediaStreams?.[0]?.Width).toBe(3840);
	});

	it('fusionne un override plat sans perdre la source par défaut', () => {
		const playback = makePlaybackInfo({ PlaySessionId: 'session-override' });
		const source = playback.MediaSources?.[0];

		expect(playback.PlaySessionId).toBe('session-override');
		expect(playback.MediaSources).toHaveLength(1);
		expect(source?.Container).toBe('mkv');
		expect(source?.Protocol).toBe('File');
		expect(source?.MediaStreams).toHaveLength(2);
	});
});
