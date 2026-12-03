/**
 * Modèle des écrans utilisateurs du dashboard (#56).
 *
 * La référence est `jellyfin-web@6d967b1` :
 * `apps/dashboard/routes/users/{index,add,edit}.tsx` et
 * `apps/dashboard/features/users/components/*`. Chaque constructeur de payload
 * ci-dessous reprend **exactement** les champs écrits par l'onglet correspondant,
 * y compris ceux qu'il ne touche pas : les onglets partagent la même politique
 * serveur, une sauvegarde partielle doit préserver le reste.
 */
import type {
	AccessSchedule,
	DynamicDayOfWeek,
	ParentalRating,
	SyncPlayUserAccessType,
	UnratedItem,
	UpdateUserPassword,
	UserDto,
	UserPolicy
} from '#lib/api/index.js';

export type UserTab = 'profile' | 'access' | 'parentalcontrol' | 'password';

export const USER_TABS: readonly UserTab[] = ['profile', 'access', 'parentalcontrol', 'password'];

export const DEFAULT_USER_TAB: UserTab = 'profile';

/** Libellés des onglets, clés des catalogues Jellyfin (`routes/users/edit.tsx`). */
export const USER_TAB_LABEL_KEYS: Readonly<Record<UserTab, string>> = {
	profile: 'Profile',
	access: 'TabAccess',
	parentalcontrol: 'TabParentalControl',
	password: 'HeaderPassword'
};

export function isUserTab(value: string): value is UserTab {
	return (USER_TABS as readonly string[]).includes(value);
}

/** Onglet d'URL ; une valeur inconnue retombe sur « profil », comme la référence. */
export function parseUserTab(value: string | null | undefined): UserTab {
	return value && isUserTab(value) ? value : DEFAULT_USER_TAB;
}

export function userTabHref(userId: string, tab: UserTab): string {
	return `#/dashboard/users/${encodeURIComponent(userId)}/${tab}`;
}

export function isAdministrator(user: UserDto): boolean {
	return user.Policy?.IsAdministrator === true;
}

export function administratorCount(users: readonly UserDto[]): number {
	return users.filter((user) => isAdministrator(user)).length;
}

/**
 * Dernier administrateur : le compte dont le retrait (suppression ou perte du
 * droit admin) laisserait le serveur sans administrateur.
 */
export function isLastAdministrator(userId: string, users: readonly UserDto[]): boolean {
	const target = users.find((user) => user.Id === userId);
	return target !== undefined && isAdministrator(target) && administratorCount(users) <= 1;
}

/** `false` : l'action doit être bloquée côté client (le serveur refuserait aussi). */
export function canDeleteUser(userId: string, users: readonly UserDto[]): boolean {
	return !isLastAdministrator(userId, users);
}

/** `false` : décocher « administrateur » est interdit pour ce compte. */
export function canDemoteAdministrator(userId: string, users: readonly UserDto[]): boolean {
	return !isLastAdministrator(userId, users);
}

/** Recherche locale sur le nom, insensible à la casse ; vide = liste complète. */
export function filterUsers(users: readonly UserDto[], query: string): readonly UserDto[] {
	const needle = query.trim().toLocaleLowerCase();
	if (needle.length === 0) return users;

	return users.filter((user) => (user.Name ?? '').toLocaleLowerCase().includes(needle));
}

/* ----------------------------------------------------------------- profil */

export interface ProfileForm {	readonly name: string;
	readonly isAdministrator: boolean;
	readonly isHidden: boolean;
	readonly isDisabled: boolean;
	readonly enableRemoteControlOtherUsers: boolean;
	readonly enableLiveTvManagement: boolean;
	readonly enableLiveTvAccess: boolean;
	readonly enableSharedDeviceControl: boolean;
	readonly enableMediaPlayback: boolean;
	readonly enableAudioPlaybackTranscoding: boolean;
	readonly enableVideoPlaybackTranscoding: boolean;
	readonly enablePlaybackRemuxing: boolean;
	readonly enableCollectionManagement: boolean;
	readonly enableSubtitleManagement: boolean;
	readonly forceRemoteSourceTranscoding: boolean;
	readonly enableContentDownloading: boolean;
	readonly enableRemoteAccess: boolean;
	readonly remoteClientBitrateLimitMbps: string;
	readonly loginAttemptsBeforeLockout: string;
	readonly maxActiveSessions: string;
	readonly authenticationProviderId: string;
	readonly passwordResetProviderId: string;
	readonly enableContentDeletion: boolean;
	readonly contentDeletionFolders: readonly string[];
	readonly syncPlayAccess: SyncPlayUserAccessType;
}

/** Version mutable pour l'état de formulaire Svelte (`bind:`). */
export type ProfileFormDraft = { -readonly [K in keyof ProfileForm]: ProfileForm[K] };

/** Mbps tel que saisi → octets/s, comme `Math.floor(1e6 * parseFloat(value))`. */
export function parseBitrateLimit(value: string): number {
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) && parsed > 0 ? Math.floor(1e6 * parsed) : 0;
}

/** Octets/s → valeur du champ (Mbps), vide quand la limite est désactivée. */
export function formatBitrateLimit(value: number | null | undefined): string {
	return value != null && value > 0 ? String(value / 1e6) : '';
}

export function profileFormFromUser(user: UserDto): ProfileForm {
	const userPolicy: UserPolicy =
		user.Policy ?? { AuthenticationProviderId: '', PasswordResetProviderId: '' };
	const deletionFromFolders = userPolicy.EnableContentDeletionFromFolders ?? [];

	return {
		name: user.Name ?? '',
		isAdministrator: userPolicy.IsAdministrator === true,
		isHidden: userPolicy.IsHidden === true,
		isDisabled: userPolicy.IsDisabled === true,
		enableRemoteControlOtherUsers: userPolicy.EnableRemoteControlOfOtherUsers === true,
		enableLiveTvManagement: userPolicy.EnableLiveTvManagement === true,
		enableLiveTvAccess: userPolicy.EnableLiveTvAccess === true,
		enableSharedDeviceControl: userPolicy.EnableSharedDeviceControl === true,
		enableMediaPlayback: userPolicy.EnableMediaPlayback === true,
		enableAudioPlaybackTranscoding: userPolicy.EnableAudioPlaybackTranscoding === true,
		enableVideoPlaybackTranscoding: userPolicy.EnableVideoPlaybackTranscoding === true,
		enablePlaybackRemuxing: userPolicy.EnablePlaybackRemuxing === true,
		enableCollectionManagement: userPolicy.EnableCollectionManagement === true,
		enableSubtitleManagement: userPolicy.EnableSubtitleManagement === true,
		forceRemoteSourceTranscoding: userPolicy.ForceRemoteSourceTranscoding === true,
		enableContentDownloading: userPolicy.EnableContentDownloading === true,
		// La référence traite `null` comme « autorisé » (`EnableRemoteAccess == null || …`).
		enableRemoteAccess: userPolicy.EnableRemoteAccess !== false,
		remoteClientBitrateLimitMbps: formatBitrateLimit(userPolicy.RemoteClientBitrateLimit),
		loginAttemptsBeforeLockout: String(userPolicy.LoginAttemptsBeforeLockout ?? -1),
		maxActiveSessions: String(userPolicy.MaxActiveSessions ?? 0),
		authenticationProviderId: userPolicy.AuthenticationProviderId ?? '',
		passwordResetProviderId: userPolicy.PasswordResetProviderId ?? '',
		enableContentDeletion: userPolicy.EnableContentDeletion === true,
		contentDeletionFolders: userPolicy.EnableContentDeletion ? [] : deletionFromFolders,
		syncPlayAccess: userPolicy.SyncPlayAccess ?? 'CreateAndJoinGroups'
	};
}

function parseInteger(value: string, fallback: number): number {
	const parsed = Number.parseInt(value, 10);
	return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Applique l'onglet profil. `updateUser` reçoit le `UserDto` renommé,
 * `updateUserPolicy` reçoit la politique complète — même ordre que la référence.
 */
export function applyProfileForm(
	user: UserDto,
	form: ProfileForm
): { readonly user: UserDto; readonly policy: UserPolicy } {
	const policy: UserPolicy = {
		...(user.Policy ?? { AuthenticationProviderId: '', PasswordResetProviderId: '' }),
		IsAdministrator: form.isAdministrator,
		IsHidden: form.isHidden,
		IsDisabled: form.isDisabled,
		EnableRemoteControlOfOtherUsers: form.enableRemoteControlOtherUsers,
		EnableLiveTvManagement: form.enableLiveTvManagement,
		EnableLiveTvAccess: form.enableLiveTvAccess,
		EnableSharedDeviceControl: form.enableSharedDeviceControl,
		EnableMediaPlayback: form.enableMediaPlayback,
		EnableAudioPlaybackTranscoding: form.enableAudioPlaybackTranscoding,
		EnableVideoPlaybackTranscoding: form.enableVideoPlaybackTranscoding,
		EnablePlaybackRemuxing: form.enablePlaybackRemuxing,
		EnableCollectionManagement: form.enableCollectionManagement,
		EnableSubtitleManagement: form.enableSubtitleManagement,
		ForceRemoteSourceTranscoding: form.forceRemoteSourceTranscoding,
		EnableContentDownloading: form.enableContentDownloading,
		EnableRemoteAccess: form.enableRemoteAccess,
		RemoteClientBitrateLimit: parseBitrateLimit(form.remoteClientBitrateLimitMbps),
		LoginAttemptsBeforeLockout: parseInteger(form.loginAttemptsBeforeLockout, 0),
		MaxActiveSessions: parseInteger(form.maxActiveSessions, 0),
		AuthenticationProviderId: form.authenticationProviderId,
		PasswordResetProviderId: form.passwordResetProviderId,
		EnableContentDeletion: form.enableContentDeletion,
		EnableContentDeletionFromFolders: form.enableContentDeletion
			? []
			: [...form.contentDeletionFolders],
		SyncPlayAccess: form.syncPlayAccess
	};

	return { user: { ...user, Name: form.name.trim(), Policy: policy }, policy };
}

/* ------------------------------------------------------------------ accès */

export interface AccessForm {
	readonly enableAllFolders: boolean;
	readonly enabledFolders: readonly string[];
	readonly enableAllChannels: boolean;
	readonly enabledChannels: readonly string[];
	readonly enableAllDevices: boolean;
	readonly enabledDevices: readonly string[];
}

/** Version mutable pour l'état de formulaire Svelte (`bind:`). */
export type AccessFormDraft = { -readonly [K in keyof AccessForm]: AccessForm[K] };

export function accessFormFromPolicy(policy: UserPolicy | undefined): AccessForm {
	return {
		enableAllFolders: policy?.EnableAllFolders === true,
		enabledFolders: policy?.EnabledFolders ?? [],
		enableAllChannels: policy?.EnableAllChannels === true,
		enabledChannels: policy?.EnabledChannels ?? [],
		enableAllDevices: policy?.EnableAllDevices === true,
		enabledDevices: policy?.EnabledDevices ?? []
	};
}

/**
 * L'onglet accès écrit six champs et remet `Blocked*` à `null`, comme
 * `Access.tsx` — c'est ce que la référence envoie au serveur.
 */
export function applyAccessForm(policy: UserPolicy, form: AccessForm): UserPolicy {
	return {
		...policy,
		EnableAllFolders: form.enableAllFolders,
		EnabledFolders: form.enableAllFolders ? [] : [...form.enabledFolders],
		EnableAllChannels: form.enableAllChannels,
		EnabledChannels: form.enableAllChannels ? [] : [...form.enabledChannels],
		EnableAllDevices: form.enableAllDevices,
		EnabledDevices: form.enableAllDevices ? [] : [...form.enabledDevices],
		BlockedChannels: null,
		BlockedMediaFolders: null
	};
}

/* -------------------------------------------------------- contrôle parental */

/** Éléments sans note bloquables, dans l'ordre de `ParentalControl.tsx`. */
export const UNRATED_ITEM_OPTIONS: readonly {
	readonly value: UnratedItem;
	readonly labelKey: string;
}[] = [
	{ value: 'Book', labelKey: 'Books' },
	{ value: 'ChannelContent', labelKey: 'Channels' },
	{ value: 'LiveTvChannel', labelKey: 'LiveTV' },
	{ value: 'Movie', labelKey: 'Movies' },
	{ value: 'Music', labelKey: 'App.Music' },
	{ value: 'Trailer', labelKey: 'Trailers' },
	{ value: 'Series', labelKey: 'Shows' }
];

/** Jours proposés par `accessSchedule.js` de la référence. */
export const SCHEDULE_DAYS: readonly {
	readonly value: DynamicDayOfWeek;
	readonly labelKey: string;
}[] = [
	{ value: 'Sunday', labelKey: 'Sunday' },
	{ value: 'Monday', labelKey: 'Monday' },
	{ value: 'Tuesday', labelKey: 'Tuesday' },
	{ value: 'Wednesday', labelKey: 'Wednesday' },
	{ value: 'Thursday', labelKey: 'Thursday' },
	{ value: 'Friday', labelKey: 'Friday' },
	{ value: 'Saturday', labelKey: 'Saturday' },
	{ value: 'Everyday', labelKey: 'App.DayEveryday' },
	{ value: 'Weekday', labelKey: 'App.DayWeekday' },
	{ value: 'Weekend', labelKey: 'App.DayWeekend' }
];

/** Regroupe les notes de même score en un libellé « 12/12a », comme la référence. */
export function groupParentalRatings(ratings: readonly ParentalRating[]): ParentalRating[] {
	const grouped: ParentalRating[] = [];

	for (const rating of ratings) {
		const previous = grouped.at(-1);
		if (
			previous &&
			previous.RatingScore?.score === rating.RatingScore?.score &&
			previous.RatingScore?.subScore == rating.RatingScore?.subScore
		) {
			previous.Name = `${previous.Name}/${rating.Name}`;
			continue;
		}

		grouped.push({ ...rating, RatingScore: rating.RatingScore ? { ...rating.RatingScore } : undefined });
	}

	return grouped;
}

/**
 * Index de la note sélectionnée : correspondance exacte score + sous-score,
 * sinon le dernier palier dont le score est ≤ au maximum de l'utilisateur.
 * Même double boucle que la référence.
 */
export function resolveMaxRatingIndex(
	ratings: readonly ParentalRating[],
	policy: Pick<UserPolicy, 'MaxParentalRating' | 'MaxParentalSubRating'>
): number | null {
	const max = policy.MaxParentalRating;
	if (max == null) return null;

	let exact: number | null = null;
	ratings.forEach((rating, index) => {
		if (rating.RatingScore?.score === max && rating.RatingScore?.subScore === policy.MaxParentalSubRating) {
			exact = index;
		}
	});
	if (exact !== null) return exact;

	let fallback: number | null = null;
	ratings.forEach((rating, index) => {
		const score = rating.RatingScore?.score;
		if (score != null && score <= max) fallback = index;
	});

	return fallback;
}

export interface ParentalForm {
	readonly maxRatingIndex: number | null;
	readonly blockUnratedItems: readonly UnratedItem[];
	readonly allowedTags: readonly string[];
	readonly blockedTags: readonly string[];
	readonly accessSchedules: readonly AccessSchedule[];
}

/** Version mutable pour l'état de formulaire Svelte (`bind:`). */
export type ParentalFormDraft = { -readonly [K in keyof ParentalForm]: ParentalForm[K] };

export function parentalFormFromPolicy(
	policy: UserPolicy | undefined,
	ratings: readonly ParentalRating[]
): ParentalForm {
	return {
		maxRatingIndex: resolveMaxRatingIndex(ratings, {
			MaxParentalRating: policy?.MaxParentalRating,
			MaxParentalSubRating: policy?.MaxParentalSubRating
		}),
		blockUnratedItems: policy?.BlockUnratedItems ?? [],
		allowedTags: policy?.AllowedTags ?? [],
		blockedTags: policy?.BlockedTags ?? [],
		accessSchedules: policy?.AccessSchedules ?? []
	};
}

export function applyParentalForm(
	policy: UserPolicy,
	form: ParentalForm,
	ratings: readonly ParentalRating[]
): UserPolicy {
	const rating = form.maxRatingIndex != null ? ratings[form.maxRatingIndex] : undefined;
	const score = rating?.RatingScore?.score;
	const subScore = rating?.RatingScore?.subScore;

	return {
		...policy,
		MaxParentalRating: score ?? null,
		MaxParentalSubRating: subScore ?? null,
		BlockUnratedItems: [...form.blockUnratedItems],
		AllowedTags: [...form.allowedTags],
		BlockedTags: [...form.blockedTags],
		AccessSchedules: form.accessSchedules.map((schedule) => ({ ...schedule }))
	};
}

/* ------------------------------------------------------------- mot de passe */

export function passwordChangePayload(currentPassword: string, newPassword: string): UpdateUserPassword {
	return { CurrentPw: currentPassword, NewPw: newPassword };
}

export function passwordResetPayload(): UpdateUserPassword {
	return { ResetPassword: true };
}

export type PasswordValidation = 'mismatch' | 'missing' | null;

/**
 * Validations de `UserPasswordForm.tsx` : confirmation identique, et mot de
 * passe non vide obligatoire pour un administrateur.
 */
export function validatePasswordChange(
	newPassword: string,
	confirmation: string,
	targetIsAdministrator: boolean
): PasswordValidation {
	if (newPassword !== confirmation) return 'mismatch';
	if (newPassword.length === 0 && targetIsAdministrator) return 'missing';
	return null;
}

/* ---------------------------------------------------------------- formats */

/** « il y a 2 heures » ; vide sans date exploitable. */
export function formatLastSeen(
	value: string | null | undefined,
	now: number,
	locale: string
): string {
	if (!value) return '';

	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	const deltaSeconds = Math.round((date.getTime() - now) / 1_000);
	const absolute = Math.abs(deltaSeconds);
	const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

	if (absolute < 60) return formatter.format(deltaSeconds, 'second');
	if (absolute < 3_600) return formatter.format(Math.round(deltaSeconds / 60), 'minute');
	if (absolute < 86_400) return formatter.format(Math.round(deltaSeconds / 3_600), 'hour');

	return formatter.format(Math.round(deltaSeconds / 86_400), 'day');
}
