/**
 * Domaine « appareils » : liste des appareils connus, nom personnalisé et
 * suppression (qui ferme les sessions associées).
 */
import type {
	DeviceInfoDtoQueryResult,
	DeviceOptionsDto
} from '@jellyfin/sdk/lib/generated-client/models';
import type { DeviceApiGetDevicesRequest } from '@jellyfin/sdk/lib/generated-client/api/device-api';
import { getDeviceApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import type { ApiContext, ApiRequestOptions } from '../types.js';

export interface DevicesDomain {
	/**
	 * `GET /Devices` — appareils connus du serveur (#64), comme
	 * `useDevices` de la référence. `userId` filtre sur le dernier utilisateur.
	 */
	getDevices(
		params?: DeviceApiGetDevicesRequest,
		options?: ApiRequestOptions
	): Promise<DeviceInfoDtoQueryResult>;
	/**
	 * `POST /Devices/Options?id=…` — enregistre le nom personnalisé d'un
	 * appareil (`updateDeviceOptions` de la référence).
	 */
	updateDevice(
		id: string,
		deviceOptions: DeviceOptionsDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * `DELETE /Devices?id=…` — supprime un ou plusieurs appareils
	 * (`deleteDevice` de la référence) ; les sessions associées sont fermées.
	 */
	deleteDevice(ids: readonly string[], options?: ApiRequestOptions): Promise<void>;
}

export function createDevicesDomain({ api, run }: ApiContext): DevicesDomain {
	return {
		getDevices(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Devices',
					query: params,
					send: (signal) => getDeviceApi(api).getDevices(params, { signal })
				},
				requestOptions
			);
		},

		updateDevice(id, deviceOptions, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Devices/Options',
					query: { id },
					send: (signal) =>
						getDeviceApi(api).updateDeviceOptions({ id, deviceOptionsDto: deviceOptions }, { signal })
				},
				requestOptions
			);
		},

		deleteDevice(ids, requestOptions) {
			const id = [...ids];

			return run(
				{
					method: 'DELETE',
					path: '/Devices',
					query: { id },
					send: (signal) => getDeviceApi(api).deleteDevice({ id }, { signal })
				},
				requestOptions
			);
		}
	};
}

export type { DeviceInfoDtoQueryResult, DeviceOptionsDto } from '@jellyfin/sdk/lib/generated-client/models';
export type { DeviceApiGetDevicesRequest } from '@jellyfin/sdk/lib/generated-client/api/device-api';
