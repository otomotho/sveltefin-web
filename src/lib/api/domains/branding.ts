/**
 * Domaine « image de marque » : configuration (`Branding/Configuration`), écriture de la
 * configuration nommée `branding` et image de démarrage personnalisée
 * (`Branding/Splashscreen`).
 *
 * Référence : `src/apps/dashboard/features/branding/api/useBrandingOptions.ts` et
 * `src/apps/dashboard/routes/branding/index.tsx` (jellyfin-web@6d967b1). La référence
 * n'expose que le splashscreen : il n'existe ni logo ni favicon personnalisables dans
 * l'API du serveur (SDK 1.0.2).
 */
import type { BrandingOptionsDto } from '@jellyfin/sdk/lib/generated-client/models';
import { getBrandingApi, getImageApi, getSystemApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { ApiContext, ApiRequestOptions } from '../types.js';

/** Clé de la configuration nommée utilisée par la page de la référence. */
export const BRANDING_CONFIG_KEY = 'branding';

export interface BrandingDomain {
	/** `GET /Branding/Configuration` — configuration d'image de marque. */
	getBrandingOptions(options?: ApiRequestOptions): Promise<BrandingOptionsDto>;
	/**
	 * `POST /System/Configuration/branding` — même configuration nommée que la
	 * référence (`updateNamedConfiguration`).
	 */
	updateBrandingOptions(
		brandingOptions: BrandingOptionsDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `POST /Branding/Splashscreen` — corps en base64, `Content-Type` de l'image.
	 * Le SDK type le corps `File` alors que le serveur attend la chaîne base64 : le
	 * cast est porté par cette seule fonction, comme dans la référence.
	 */
	uploadSplashscreen(
		base64: string,
		contentType: string,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `DELETE /Branding/Splashscreen` — retire l'image personnalisée. */
	deleteSplashscreen(options?: ApiRequestOptions): Promise<void>;
}

export function createBrandingDomain({ api, run }: ApiContext): BrandingDomain {
	return {
		getBrandingOptions(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Branding/Configuration',
					send: (signal) => getBrandingApi(api).getBrandingOptions({ signal })
				},
				requestOptions
			);
		},

		updateBrandingOptions(brandingOptions, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/System/Configuration/${BRANDING_CONFIG_KEY}`,
					send: (signal) =>
						getSystemApi(api).updateNamedConfiguration(
							{ key: BRANDING_CONFIG_KEY, body: brandingOptions },
							{ signal }
						)
				},
				requestOptions
			);
		},

		uploadSplashscreen(base64, contentType, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Branding/Splashscreen',
					send: (signal) =>
						getImageApi(api).uploadCustomSplashscreen(
							{ body: base64 as never },
							{ headers: { 'Content-Type': contentType }, signal }
						)
				},
				requestOptions
			);
		},

		deleteSplashscreen(requestOptions) {
			return run(
				{
					method: 'DELETE',
					path: '/Branding/Splashscreen',
					send: (signal) => getImageApi(api).deleteCustomSplashscreen({ signal })
				},
				requestOptions
			);
		}
	};
}

export type { BrandingOptionsDto };
