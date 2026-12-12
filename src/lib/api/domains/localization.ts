/**
 * Domaine « localisation » : langues, cultures, pays et barème de notes.
 */
import type {
	CountryInfo,
	CultureDto,
	LocalizationOption,
	ParentalRating
} from '@jellyfin/sdk/lib/generated-client/models';
import type { ApiContext, ApiRequestOptions } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const localizationApiSdk = lazyImport(
	() => import('@jellyfin/sdk/lib/utils/api/localization-api.js')
);

export interface LocalizationDomain {
	/** `GET /Localization/Options` — langues d'interface (valeur + libellé). */
	getLocalizationOptions(options?: ApiRequestOptions): Promise<LocalizationOption[]>;
	/** `GET /Localization/Cultures` — cultures pour la langue des métadonnées. */
	getCultures(options?: ApiRequestOptions): Promise<CultureDto[]>;
	/** `GET /Localization/Countries` — pays/régions des métadonnées. */
	getCountries(options?: ApiRequestOptions): Promise<CountryInfo[]>;
	/**
	 * `GET /Localization/ParentalRatings` — barème des notes du serveur.
	 * Sert au contrôle d'accès de lecture (#42) : `MaxParentalRating` est un
	 * score numérique, pas le libellé `OfficialRating`.
	 */
	getParentalRatings(options?: ApiRequestOptions): Promise<ParentalRating[]>;
}

export function createLocalizationDomain({ api, run }: ApiContext): LocalizationDomain {
	return {
		getLocalizationOptions(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Options',
					send: async (signal) =>
						(await localizationApiSdk()).getLocalizationApi(api).getLocalizationOptions({ signal })
				},
				requestOptions
			);
		},

		getCultures(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Cultures',
					send: async (signal) =>
						(await localizationApiSdk()).getLocalizationApi(api).getCultures({ signal })
				},
				requestOptions
			);
		},

		getCountries(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/Countries',
					send: async (signal) =>
						(await localizationApiSdk()).getLocalizationApi(api).getCountries({ signal })
				},
				requestOptions
			);
		},

		getParentalRatings(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Localization/ParentalRatings',
					send: async (signal) =>
						(await localizationApiSdk()).getLocalizationApi(api).getParentalRatings({ signal })
				},
				requestOptions
			);
		}
	};
}

export type { CountryInfo, CultureDto, LocalizationOption, ParentalRating };
