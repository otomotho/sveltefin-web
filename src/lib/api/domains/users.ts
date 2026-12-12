/**
 * Domaine « utilisateurs » : comptes, politiques, mots de passe, image et
 * fournisseurs d'authentification.
 */
import type {
	DisplayPreferencesDto,
	ForgotPasswordResult,
	NameIdPair,
	PinRedeemResult,
	UpdateUserPassword,
	UserConfiguration,
	UserDto,
	UserPolicy
} from '@jellyfin/sdk/lib/generated-client/models';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const authenticationApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/authentication-api.js')
);
const displayPreferenceApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/display-preference-api.js')
);
const userApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/user-api.js'));

export interface CreateUserRequest {
	/** Nom du compte (`CreateUserByName.Name`). */
	readonly name: string;
	/** Mot de passe initial ; vide/absent laisse le compte sans mot de passe. */
	readonly password?: string;
}

export interface UsersDomain {
	/**
	 * `GET /Users` — comptes du serveur (administrateur uniquement). Sert au
	 * sélecteur d'utilisateur de l'autorisation QuickConnect.
	 */
	getUsers(options?: ApiRequestOptions): Promise<UserDto[]>;
	/** `GET /Users/{id}` — un compte, politique et configuration incluses. */
	getUser(userId: string, options?: ApiRequestOptions): Promise<UserDto>;
	/**
	 * `POST /Users/New` — crée un compte par nom (#56). Le serveur applique sa
	 * politique par défaut ; l'écran d'ajout envoie ensuite une politique.
	 */
	createUser(request: CreateUserRequest, options?: ApiRequestOptions): Promise<UserDto>;
	/** `DELETE /Users/{id}` — supprime un compte (le serveur refuse le dernier admin). */
	deleteUser(userId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Users/{id}` — renomme/met à jour le `UserDto` complet. */
	updateUser(userId: string, userDto: UserDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Users/{id}/Policy` — remplace la politique d'accès du compte. */
	updateUserPolicy(
		userId: string,
		userPolicy: UserPolicy,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Users/{id}/Password` — change (`CurrentPw`/`NewPw`) ou réinitialise
	 * (`ResetPassword: true`) le mot de passe, même corps que `UserPasswordForm`.
	 */
	updateUserPassword(
		userId: string,
		password: UpdateUserPassword,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Users/{id}/Images/Primary` — remplace l'avatar d'un compte, chemin
	 * de la référence. Le serveur attend le fichier **encodé en base64** en corps
	 * et le **type MIME réel** dans `Content-Type` (correctif amont
	 * `jellyfin-web`, PR 8861) : les octets bruts et le `image/*` du SDK génèrent
	 * un HTTP 400.
	 */
	uploadUserImage(userId: string, file: File, options?: ApiRequestOptions): Promise<void>;
	/** `DELETE /Users/{id}/Images/Primary` — supprime l'avatar d'un compte. */
	deleteUserImage(userId: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * URL de l'image primaire d'un compte, construite par le SDK (`ImageUrlsApi`)
	 * pour que l'écran n'ait jamais à assembler un chemin. Même comportement que
	 * `getUserImageUrl` de la référence : `undefined` sans identifiant.
	 */
	getUserImageUrl(user: UserDto, params?: { readonly width?: number }): string | undefined;
	/** `GET /Auth/Providers` — fournisseurs d'authentification installés. */
	getAuthProviders(options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/** `GET /Auth/PasswordResetProviders` — fournisseurs de réinitialisation. */
	getPasswordResetProviders(options?: ApiRequestOptions): Promise<NameIdPair[]>;
	/**
	 * `POST /Users/ForgotPassword` — lance la réinitialisation d'un mot de passe
	 * (`ForgotPasswordDto.EnteredUsername`). Sans authentification : l'écran
	 * public `#/forgotpassword` s'appuie dessus. La `ForgotPasswordAction`
	 * retournée décide de la suite (contacter l'admin, réseau local requis ou
	 * code PIN).
	 */
	forgotPassword(
		enteredUsername: string,
		options?: ApiRequestOptions
	): Promise<ForgotPasswordResult>;
	/**
	 * `POST /Users/ForgotPassword/Pin` — échange le code PIN remis par le
	 * serveur contre la réinitialisation effective (`ForgotPasswordPinDto.Pin`).
	 * `PinRedeemResult.Success` faux = code invalide ou expiré.
	 */
	forgotPasswordPin(pin: string, options?: ApiRequestOptions): Promise<PinRedeemResult>;
	/**
	 * `GET /DisplayPreferences/usersettings` — préférences d'affichage et
	 * `CustomPrefs` serveur de l'utilisateur (#46, `userSettings.setUserInfo`).
	 * Le client et l'identifiant de préférences sont ceux de la référence
	 * (`emby`, `usersettings`).
	 */
	getDisplayPreferences(
		userId: string,
		params?: DisplayPreferencesRequest,
		options?: ApiRequestOptions
	): Promise<DisplayPreferencesDto>;
	/**
	 * `POST /DisplayPreferences/usersettings` — écrit l'objet complet, comme
	 * `saveServerPreferences` (la référence renvoie le DTO hydraté tel quel).
	 */
	updateDisplayPreferences(
		userId: string,
		displayPreferencesDto: DisplayPreferencesDto,
		params?: DisplayPreferencesRequest,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Users/{id}/Configuration` — configuration utilisateur complète (#46). */
	updateUserConfiguration(
		userId: string,
		userConfiguration: UserConfiguration,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `GET /QuickConnect/Enabled` — le menu de préférences n'affiche le lien que si actif. */
	getQuickConnectEnabled(options?: ApiRequestOptions): Promise<boolean>;
}

/** Coordonnées de `DisplayPreferences` de la référence (`userSettings.js`). */
export interface DisplayPreferencesRequest {
	readonly displayPreferencesId?: string;
	readonly client?: string;
}

const DISPLAY_PREFERENCES_ID = 'usersettings';
const DISPLAY_PREFERENCES_CLIENT = 'emby';

/**
 * Lit un `File` et renvoie ses octets en base64, **sans** préfixe `data:…;base64,` :
 * c'est la forme que le serveur attend pour `POST /UserImage`. Même contrat que
 * `readFileAsBase64` de la référence (`src/utils/file.ts`, commit 8924b4c).
 */
function readFileAsBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(reader.error);
		reader.onabort = () => reject(reader.error ?? new Error('abort'));
		reader.onload = () => {
			if (typeof reader.result !== 'string') {
				reject(new Error('read'));
				return;
			}
			const comma = reader.result.indexOf(',');
			resolve(comma === -1 ? reader.result : reader.result.slice(comma + 1));
		};
		reader.readAsDataURL(file);
	});
}

export function createUsersDomain({ api, run }: ApiContext): UsersDomain {
	return {
		getUsers(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Users',
					send: async (signal) => (await userApiSdk()).getUserApi(api).getUsers({}, { signal })
				},
				requestOptions
			);
		},

		getUser(userId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Users/${encodeSegment(userId)}`,
					send: async (signal) =>
						(await userApiSdk()).getUserApi(api).getUserById({ userId }, { signal })
				},
				requestOptions
			);
		},

		createUser(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Users/New',
					send: async (signal) =>
						(await userApiSdk()).getUserApi(api).createUserByName(
							{
								createUserByName: {
									Name: request.name,
									Password: request.password || null
								}
							},
							{ signal }
						)
				},
				requestOptions
			);
		},

		deleteUser(userId, requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: `/Users/${encodeSegment(userId)}`,
					send: async (signal) =>
						(await userApiSdk()).getUserApi(api).deleteUser({ userId }, { signal })
				},
				requestOptions
			);
		},

		updateUser(userId, userDto, requestOptions) {
			const query = { userId };

			return run(
				{
					method: 'POST',
					// Le SDK 1.0.2 envoie `POST /Users?userId=…` (paramètre de query,
					// comme la référence) et non `POST /Users/{id}`.
					path: '/Users',
					query,
					send: async (signal) =>
						(await userApiSdk()).getUserApi(api).updateUser({ userId, userDto }, { signal })
				},
				requestOptions
			);
		},

		updateUserPolicy(userId, userPolicy, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Users/${encodeSegment(userId)}/Policy`,
					send: async (signal) =>
						(await userApiSdk())
							.getUserApi(api)
							.updateUserPolicy({ userId, userPolicy }, { signal })
				},
				requestOptions
			);
		},

		updateUserPassword(userId, password, requestOptions) {
			const path = `/Users/${encodeSegment(userId)}/Password`;

			return run(
				{
					method: 'POST',
					path,
					// Le SDK 1.0.2 route par `POST /Users/Password?userId=…` ; la
					// référence (`jellyfin-apiclient@1.11.0`) appelle
					// `POST Users/{userId}/Password`. Même contrôleur, chemin de la
					// référence, prouvé par le harnais qa/api-contract.
					send: (signal) =>
						api.axiosInstance.post(`${api.basePath}${path}`, password, {
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<void>>
				},
				requestOptions
			);
		},

		uploadUserImage(userId, file, requestOptions) {
			const path = `/Users/${encodeSegment(userId)}/Images/Primary`;

			return run(
				{
					method: 'POST',
					path,
					// La référence poste l'image par `Users/{userId}/Images/{imageType}`,
					// pas par `/UserImage?userId=…` (chemin du SDK généré). Le serveur
					// décode le corps en base64 (sans préfixe data URL) et exige le type
					// MIME réel : envoyer les octets bruts avec `image/*` renvoie 400
					// (issue amont jellyfin-web 8854, corrigée par la PR 8861).
					send: async (signal) => {
						const body = await readFileAsBase64(file);
						return api.axiosInstance.post(`${api.basePath}${path}`, body, {
							headers: {
								'Content-Type': file.type,
								Authorization: api.authorizationHeader
							},
							signal
						}) as unknown as Promise<AxiosResponse<void>>;
					}
				},
				requestOptions
			);
		},

		deleteUserImage(userId, requestOptions) {
			const path = `/Users/${encodeSegment(userId)}/Images/Primary`;

			return run(
				{
					method: 'DELETE',
					path,
					// `DELETE Users/{userId}/Images/{imageType}` dans la référence ;
					// `/UserImage?userId=…` est le chemin du SDK généré.
					send: (signal) =>
						api.axiosInstance.delete(`${api.basePath}${path}`, {
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<void>>
				},
				requestOptions
			);
		},

		getUserImageUrl(user, params = {}) {
			// Même URL que `ImageUrlsApi.getUserImageUrl` du SDK (avatar primaire,
			// `tag` = `PrimaryImageTag`, `undefined` sans identifiant) : la calculer
			// ici garde ce helper synchrone et sort `image-api` (~52 Ko) du shell.
			if (!user?.Id) return;

			return api.axiosInstance.getUri({
				baseURL: api.basePath,
				url: `/Users/${user.Id}/Images/Primary`,
				params: { ...params, tag: user.PrimaryImageTag }
			});
		},

		getAuthProviders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/Providers',
					send: async (signal) =>
						(await authenticationApiSdk()).getAuthenticationApi(api).getAuthProviders({ signal })
				},
				requestOptions
			);
		},

		getPasswordResetProviders(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/PasswordResetProviders',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.getPasswordResetProviders({ signal })
				},
				requestOptions
			);
		},

		forgotPassword(enteredUsername, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Users/ForgotPassword',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.forgotPassword(
								{ forgotPasswordDto: { EnteredUsername: enteredUsername } },
								{ signal }
							)
				},
				requestOptions
			);
		},

		forgotPasswordPin(pin, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Users/ForgotPassword/Pin',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.forgotPasswordPin({ forgotPasswordPinDto: { Pin: pin } }, { signal })
				},
				requestOptions
			);
		},

		getDisplayPreferences(userId, params = {}, requestOptions) {
			const displayPreferencesId = params.displayPreferencesId ?? DISPLAY_PREFERENCES_ID;
			const client = params.client ?? DISPLAY_PREFERENCES_CLIENT;

			return run(
				{
					method: 'GET',
					path: `/DisplayPreferences/${encodeSegment(displayPreferencesId)}`,
					query: { userId, client },
					send: async (signal) =>
						(await displayPreferenceApiSdk())
							.getDisplayPreferenceApi(api)
							.getDisplayPreferences({ userId, client, displayPreferencesId }, { signal })
				},
				requestOptions
			);
		},

		updateDisplayPreferences(userId, displayPreferencesDto, params = {}, requestOptions) {
			const displayPreferencesId = params.displayPreferencesId ?? DISPLAY_PREFERENCES_ID;
			const client = params.client ?? DISPLAY_PREFERENCES_CLIENT;

			return run(
				{
					method: 'POST',
					path: `/DisplayPreferences/${encodeSegment(displayPreferencesId)}`,
					query: { userId, client },
					send: async (signal) =>
						(await displayPreferenceApiSdk())
							.getDisplayPreferenceApi(api)
							.updateDisplayPreferences(
								{ userId, client, displayPreferencesId, displayPreferencesDto },
								{ signal }
							)
				},
				requestOptions
			);
		},

		updateUserConfiguration(userId, userConfiguration, requestOptions) {
			const path = `/Users/${encodeSegment(userId)}/Configuration`;

			return run(
				{
					method: 'POST',
					path,
					// `POST Users/{userId}/Configuration` dans la référence ; le SDK
					// généré route par `POST /Users/Configuration?userId=…`.
					send: (signal) =>
						api.axiosInstance.post(`${api.basePath}${path}`, userConfiguration, {
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<void>>
				},
				requestOptions
			);
		},

		getQuickConnectEnabled(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/QuickConnect/Enabled',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.getQuickConnectEnabled({ signal })
				},
				requestOptions
			);
		}
	};
}

export type {
	ForgotPasswordResult,
	NameIdPair,
	PinRedeemResult,
	UpdateUserPassword,
	UserDto,
	UserPolicy
};
