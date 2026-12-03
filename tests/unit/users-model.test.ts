import { describe, expect, it } from 'bun:test';

import type {
	AccessSchedule,
	ParentalRating,
	UserDto,
	UserPolicy
} from '../../src/lib/api/index.js';
import {
	accessFormFromPolicy,
	applyAccessForm,
	applyParentalForm,
	applyProfileForm,
	canDeleteUser,
	canDemoteAdministrator,
	filterUsers,
	formatLastSeen,
	groupParentalRatings,
	isLastAdministrator,
	parentalFormFromPolicy,
	parseUserTab,
	passwordChangePayload,
	passwordResetPayload,
	profileFormFromUser,
	resolveMaxRatingIndex,
	userTabHref,
	validatePasswordChange
} from '../../src/lib/dashboard/users/index.js';

function policy(overrides: Partial<UserPolicy> = {}): UserPolicy {
	return {
		IsAdministrator: false,
		IsHidden: false,
		IsDisabled: false,
		MaxParentalRating: null,
		MaxParentalSubRating: null,
		BlockedTags: [],
		AllowedTags: [],
		AccessSchedules: [],
		BlockUnratedItems: [],
		EnableRemoteAccess: true,
		EnableMediaPlayback: true,
		EnableContentDeletion: false,
		EnableContentDeletionFromFolders: [],
		EnableAllFolders: true,
		EnabledFolders: [],
		EnableAllChannels: true,
		EnabledChannels: [],
		EnableAllDevices: true,
		EnabledDevices: [],
		LoginAttemptsBeforeLockout: -1,
		MaxActiveSessions: 0,
		RemoteClientBitrateLimit: 0,
		AuthenticationProviderId: 'Default',
		PasswordResetProviderId: 'Default',
		SyncPlayAccess: 'CreateAndJoinGroups',
		...overrides
	};
}

function user(id: string, name: string, overrides: Partial<UserDto> = {}): UserDto {
	return {
		Id: id,
		Name: name,
		Policy: policy(),
		...overrides
	};
}

describe('onglets et navigation', () => {
	it('accepte les quatre onglets de la référence et retombe sur profil', () => {
		expect(parseUserTab('profile')).toBe('profile');
		expect(parseUserTab('access')).toBe('access');
		expect(parseUserTab('parentalcontrol')).toBe('parentalcontrol');
		expect(parseUserTab('password')).toBe('password');
		expect(parseUserTab('inconnu')).toBe('profile');
		expect(parseUserTab(undefined)).toBe('profile');
	});

	it('construit le lien hash de l’onglet', () => {
		expect(userTabHref('abc', 'parentalcontrol')).toBe(
			'#/dashboard/users/abc/parentalcontrol'
		);
	});
});

describe('recherche et protection du dernier administrateur', () => {
	const users = [
		user('1', 'Camille', { Policy: policy({ IsAdministrator: true }) }),
		user('2', 'Thomas', { Policy: policy({ IsAdministrator: true }) }),
		user('3', 'Léa')
	];

	it('filtre par nom sans tenir compte de la casse ni des espaces', () => {
		expect(filterUsers(users, '  cam ').map((entry) => entry.Id)).toEqual(['1']);
		expect(filterUsers(users, 'LÉA').map((entry) => entry.Id)).toEqual(['3']);
		expect(filterUsers(users, '')).toHaveLength(3);
	});

	it('identifie le dernier administrateur', () => {
		expect(isLastAdministrator('1', users)).toBe(false);
		expect(canDeleteUser('3', users)).toBe(true);

		const singleAdmin = [user('1', 'Camille', { Policy: policy({ IsAdministrator: true }) }), users[2]!];
		expect(isLastAdministrator('1', singleAdmin)).toBe(true);
		expect(canDeleteUser('1', singleAdmin)).toBe(false);
		expect(canDeleteUser('3', singleAdmin)).toBe(true);
		expect(canDemoteAdministrator('1', singleAdmin)).toBe(false);
		expect(canDemoteAdministrator('3', singleAdmin)).toBe(true);
	});
});

describe('onglet profil — mêmes champs que la référence', () => {
	it('extrait le formulaire de la politique serveur', () => {
		const form = profileFormFromUser(
			user('1', 'Camille', {
				Policy: policy({
					IsAdministrator: true,
					EnableSharedDeviceControl: true,
					RemoteClientBitrateLimit: 1_500_000,
					LoginAttemptsBeforeLockout: 5,
					MaxActiveSessions: 3,
					EnableContentDeletion: false,
					EnableContentDeletionFromFolders: ['films'],
					SyncPlayAccess: 'JoinGroups'
				})
			})
		);

		expect(form).toMatchObject({
			name: 'Camille',
			isAdministrator: true,
			enableSharedDeviceControl: true,
			remoteClientBitrateLimitMbps: '1.5',
			loginAttemptsBeforeLockout: '5',
			maxActiveSessions: '3',
			enableContentDeletion: false,
			contentDeletionFolders: ['films'],
			syncPlayAccess: 'JoinGroups'
		});
	});

	it('applique le formulaire sur le UserDto et la politique complets', () => {
		const target = user('1', ' Ancien ', {
			Policy: policy({
				EnableAllFolders: false,
				EnabledFolders: ['films'],
				EnableContentDeletionFromFolders: ['series']
			})
		});

		const form = {
			...profileFormFromUser(target),
			name: '  Camille  ',
			isAdministrator: true,
			isHidden: true,
			isDisabled: true,
			enableRemoteControlOtherUsers: true,
			enableLiveTvManagement: true,
			enableLiveTvAccess: true,
			enableSharedDeviceControl: true,
			enableMediaPlayback: false,
			enableAudioPlaybackTranscoding: false,
			enableVideoPlaybackTranscoding: false,
			enablePlaybackRemuxing: true,
			enableCollectionManagement: true,
			enableSubtitleManagement: true,
			forceRemoteSourceTranscoding: true,
			enableContentDownloading: false,
			enableRemoteAccess: false,
			remoteClientBitrateLimitMbps: '2.25',
			loginAttemptsBeforeLockout: '7',
			maxActiveSessions: '4',
			authenticationProviderId: 'Ldap',
			passwordResetProviderId: 'Ldap',
			enableContentDeletion: false,
			contentDeletionFolders: ['films', 'series'],
			syncPlayAccess: 'None' as const
		};

		const { user: saved, policy: savedPolicy } = applyProfileForm(target, form);

		expect(saved.Name).toBe('Camille');
		expect(savedPolicy).toMatchObject({
			IsAdministrator: true,
			IsHidden: true,
			IsDisabled: true,
			EnableRemoteControlOfOtherUsers: true,
			EnableLiveTvManagement: true,
			EnableLiveTvAccess: true,
			EnableSharedDeviceControl: true,
			EnableMediaPlayback: false,
			EnableAudioPlaybackTranscoding: false,
			EnableVideoPlaybackTranscoding: false,
			EnablePlaybackRemuxing: true,
			EnableCollectionManagement: true,
			EnableSubtitleManagement: true,
			ForceRemoteSourceTranscoding: true,
			EnableContentDownloading: false,
			EnableRemoteAccess: false,
			RemoteClientBitrateLimit: 2_250_000,
			LoginAttemptsBeforeLockout: 7,
			MaxActiveSessions: 4,
			AuthenticationProviderId: 'Ldap',
			PasswordResetProviderId: 'Ldap',
			EnableContentDeletion: false,
			EnableContentDeletionFromFolders: ['films', 'series'],
			SyncPlayAccess: 'None'
		});
		// Les champs d'accès aux médiathèques ne sont pas touchés par cet onglet.
		expect(savedPolicy.EnableAllFolders).toBe(false);
		expect(savedPolicy.EnabledFolders).toEqual(['films']);
	});

	it('vide la liste des dossiers de suppression quand « toutes » est coché', () => {
		const target = user('1', 'Camille');
		const form = {
			...profileFormFromUser(target),
			enableContentDeletion: true,
			contentDeletionFolders: ['films']
		};

		const { policy: savedPolicy } = applyProfileForm(target, form);
		expect(savedPolicy.EnableContentDeletion).toBe(true);
		expect(savedPolicy.EnableContentDeletionFromFolders).toEqual([]);
	});

	it('retombe sur les valeurs par défaut du serveur quand la politique manque', () => {
		const form = profileFormFromUser({ Id: '1', Name: 'Camille' });

		expect(form.loginAttemptsBeforeLockout).toBe('-1');
		expect(form.maxActiveSessions).toBe('0');
		expect(form.enableRemoteAccess).toBe(true);
		expect(form.syncPlayAccess).toBe('CreateAndJoinGroups');
	});
});

describe('onglet accès — mêmes champs que la référence', () => {
	it('extrait les accès dossiers, chaînes et appareils', () => {
		const form = accessFormFromPolicy(
			policy({
				EnableAllFolders: false,
				EnabledFolders: ['films'],
				EnableAllChannels: true,
				EnableAllDevices: false,
				EnabledDevices: ['tv']
			})
		);

		expect(form).toEqual({
			enableAllFolders: false,
			enabledFolders: ['films'],
			enableAllChannels: true,
			enabledChannels: [],
			enableAllDevices: false,
			enabledDevices: ['tv']
		});
	});

	it('applique les accès et remet les blocages à null', () => {
		const saved = applyAccessForm(
			policy({ BlockedChannels: ['x'], BlockedMediaFolders: ['y'] }),
			{
				enableAllFolders: false,
				enabledFolders: ['films'],
				enableAllChannels: false,
				enabledChannels: ['news'],
				enableAllDevices: false,
				enabledDevices: ['tv', 'phone']
			}
		);

		expect(saved).toMatchObject({
			EnableAllFolders: false,
			EnabledFolders: ['films'],
			EnableAllChannels: false,
			EnabledChannels: ['news'],
			EnableAllDevices: false,
			EnabledDevices: ['tv', 'phone'],
			BlockedChannels: null,
			BlockedMediaFolders: null
		});
	});
});

describe('onglet contrôle parental — mêmes champs que la référence', () => {
	const ratings: ParentalRating[] = [
		{ Name: 'Tout public', RatingScore: { score: 0, subScore: 0 } },
		{ Name: '7', RatingScore: { score: 7, subScore: 0 } },
		{ Name: '12', RatingScore: { score: 12, subScore: 0 } },
		{ Name: '12+', RatingScore: { score: 12, subScore: 1 } },
		{ Name: '16', RatingScore: { score: 16, subScore: 0 } }
	];

	it('regroupe les notes de même score comme la référence', () => {
		const grouped = groupParentalRatings([
			{ Name: '12', RatingScore: { score: 12, subScore: 0 } },
			{ Name: '12a', RatingScore: { score: 12, subScore: 0 } },
			{ Name: '16', RatingScore: { score: 16, subScore: 0 } }
		]);

		expect(grouped.map((rating) => rating.Name)).toEqual(['12/12a', '16']);
	});

	it('retrouve l’index exact puis le meilleur score inférieur', () => {
		expect(resolveMaxRatingIndex(ratings, { MaxParentalRating: 12, MaxParentalSubRating: 1 })).toBe(
			3
		);
		expect(resolveMaxRatingIndex(ratings, { MaxParentalRating: 14, MaxParentalSubRating: null })).toBe(
			3
		);
		expect(resolveMaxRatingIndex(ratings, { MaxParentalRating: null })).toBeNull();
	});

	it('applique la note, les éléments non classés, les tags et les plages horaires', () => {
		const schedule: AccessSchedule = {
			DayOfWeek: 'Weekday',
			StartHour: 8,
			EndHour: 22
		};

		const saved = applyParentalForm(
			policy(),
			{
				maxRatingIndex: 2,
				blockUnratedItems: ['Movie', 'Series'],
				allowedTags: ['famille'],
				blockedTags: ['horreur'],
				accessSchedules: [schedule]
			},
			ratings
		);

		expect(saved).toMatchObject({
			MaxParentalRating: 12,
			MaxParentalSubRating: 0,
			BlockUnratedItems: ['Movie', 'Series'],
			AllowedTags: ['famille'],
			BlockedTags: ['horreur'],
			AccessSchedules: [schedule]
		});
	});

	it('remet la note à null quand aucune n’est choisie', () => {
		const saved = applyParentalForm(
			policy({ MaxParentalRating: 12, MaxParentalSubRating: 0 }),
			{
				maxRatingIndex: null,
				blockUnratedItems: [],
				allowedTags: [],
				blockedTags: [],
				accessSchedules: []
			},
			ratings
		);

		expect(saved.MaxParentalRating).toBeNull();
		expect(saved.MaxParentalSubRating).toBeNull();
	});

	it('extrait le formulaire depuis la politique', () => {
		const form = parentalFormFromPolicy(
			policy({
				MaxParentalRating: 12,
				MaxParentalSubRating: 1,
				BlockUnratedItems: ['Movie'],
				AllowedTags: ['a'],
				BlockedTags: ['b'],
				AccessSchedules: [{ DayOfWeek: 'Sunday', StartHour: 0, EndHour: 23 }]
			}),
			ratings
		);

		expect(form).toMatchObject({
			maxRatingIndex: 3,
			blockUnratedItems: ['Movie'],
			allowedTags: ['a'],
			blockedTags: ['b']
		});
	});
});

describe('onglet mot de passe', () => {
	it('construit les deux corps possibles', () => {
		expect(passwordChangePayload('ancien', 'nouveau')).toEqual({
			CurrentPw: 'ancien',
			NewPw: 'nouveau'
		});
		expect(passwordResetPayload()).toEqual({ ResetPassword: true });
	});

	it('refuse une confirmation différente ou un mot de passe vide pour un admin', () => {
		expect(validatePasswordChange('abc', 'abd', false)).toBe('mismatch');
		expect(validatePasswordChange('', '', true)).toBe('missing');
		expect(validatePasswordChange('', '', false)).toBeNull();
		expect(validatePasswordChange('abc', 'abc', true)).toBeNull();
	});
});

describe('dernière activité', () => {
	it('formate en relatif et reste vide sans date', () => {
		const now = Date.parse('2026-12-03T12:00:00.000Z');

		expect(formatLastSeen('2026-12-03T10:00:00.000Z', now, 'fr')).toBe('il y a 2 heures');
		expect(formatLastSeen(null, now, 'fr')).toBe('');
		expect(formatLastSeen('invalide', now, 'fr')).toBe('');
	});
});
