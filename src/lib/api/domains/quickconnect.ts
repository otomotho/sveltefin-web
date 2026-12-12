/**
 * Domaine « connexion rapide » (`/QuickConnect/*`).
 *
 * Deux usages distincts partagent ces endpoints :
 * - **appareil à connecter** (TV, console) : `Initiate` fournit un code à six
 *   chiffres et un `secret`, `Connect` sonde l'approbation, puis
 *   `AuthenticateWithQuickConnect` échange le `secret` contre un jeton ;
 * - **appareil déjà connecté** (téléphone) : `Authorize` approuve le code saisi
 *   par l'utilisateur (`#/quickconnect`).
 *
 * Référence : `QuickConnectController` de Jellyfin et `connectService` de
 * `jellyfin-web@6d967b1` ; les noms de méthodes suivent le SDK 1.0.2.
 */
import type {
	AuthenticationResult,
	QuickConnectResult
} from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const authenticationApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/authentication-api.js')
);

export interface QuickConnectDomain {
	/** `POST /QuickConnect/Initiate` — démarre une demande, rend code + secret. */
	initiateQuickConnect(options?: ApiRequestOptions): Promise<QuickConnectResult>;
	/**
	 * `GET /QuickConnect/Connect?secret=…` — état de la demande ; `Authenticated`
	 * passe à `true` quand un utilisateur l'a approuvée sur un autre appareil.
	 */
	connectQuickConnect(secret: string, options?: ApiRequestOptions): Promise<QuickConnectResult>;
	/**
	 * `POST /Users/AuthenticateWithQuickConnect` — échange le `secret` approuvé
	 * contre un jeton de session. Le jeton est adopté par le client.
	 */
	authenticateWithQuickConnect(
		secret: string,
		options?: ApiRequestOptions
	): Promise<AuthenticationResult>;
	/** `POST /QuickConnect/Authorize?code=…&userId=…` — approuve une demande. */
	authorizeQuickConnect(
		code: string,
		userId?: string,
		options?: ApiRequestOptions
	): Promise<boolean>;
}

export function createQuickConnectDomain({
	api,
	run,
	setAccessToken
}: ApiContext): QuickConnectDomain {
	return {
		initiateQuickConnect(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/QuickConnect/Initiate',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.initiateQuickConnect({ signal })
				},
				requestOptions
			);
		},

		connectQuickConnect(secret, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/QuickConnect/Connect',
					query: { secret },
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.getQuickConnectState({ secret }, { signal })
				},
				requestOptions
			);
		},

		async authenticateWithQuickConnect(secret, requestOptions) {
			const result = await run(
				{
					method: 'POST',
					path: '/Users/AuthenticateWithQuickConnect',
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.authenticateWithQuickConnect({ quickConnectDto: { Secret: secret } }, { signal })
				},
				requestOptions
			);

			setAccessToken(result.AccessToken);
			return result;
		},

		authorizeQuickConnect(code, userId, requestOptions) {
			const query = userId ? { code, userId } : { code };

			return run(
				{
					method: 'POST',
					path: '/QuickConnect/Authorize',
					query,
					send: async (signal) =>
						(await authenticationApiSdk())
							.getAuthenticationApi(api)
							.authorizeQuickConnect({ code, userId }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { QuickConnectResult };
