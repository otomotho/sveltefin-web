/**
 * Domaine « clés API » : liste, création et révocation (`/Auth/Keys`).
 */
import type { AuthenticationInfoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const authenticationApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/authentication-api.js')
);

export interface KeysDomain {
	/**
	 * `GET /Auth/Keys` — clés API du serveur (#65). La liste porte le jeton de
	 * chaque clé : l'écran s'en sert pour révoquer et n'affiche le secret qu'une
	 * fois, juste après la création.
	 */
	getKeys(options?: ApiRequestOptions): Promise<AuthenticationInfoQueryResult>;
	/**
	 * `POST /Auth/Keys?app=…` — crée une clé (`204`, aucun corps). Le serveur ne
	 * renvoie pas le secret ici : il faut relire la liste et diffuser la clé
	 * nouvellement apparue, une seule fois.
	 */
	createKey(app: string, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `DELETE /Auth/Keys/{key}` — révoque la clé. Le jeton fait partie du chemin :
	 * la trace et les erreurs le remplacent par `{key}` pour ne jamais le
	 * divulguer.
	 */
	revokeKey(key: string, options?: ApiRequestOptions): Promise<void>;
}

export function createKeysDomain({ api, run }: ApiContext): KeysDomain {
	return {
		getKeys(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Auth/Keys',
					send: async (signal) =>
						(await authenticationApiSdk()).getAuthenticationApi(api).getKeys({ signal })
				},
				requestOptions
			);
		},

		createKey(app, requestOptions) {
			const query = { app };

			return run(
				{
					method: 'POST',
					path: '/Auth/Keys',
					query,
					send: async (signal) =>
						(await authenticationApiSdk()).getAuthenticationApi(api).createKey({ app }, { signal })
				},
				requestOptions
			);
		},

		revokeKey(key, requestOptions) {
			return run(
				{
					method: 'DELETE',
					// Chemin redigé : le vrai jeton reste dans la requête SDK, mais
					// jamais dans la trace ni dans un message d'erreur.
					path: '/Auth/Keys/{key}',
					send: async (signal) =>
						(await authenticationApiSdk()).getAuthenticationApi(api).revokeKey({ key }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { AuthenticationInfoQueryResult };
