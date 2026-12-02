import type { PublicSystemInfo } from '@jellyfin/sdk/lib/generated-client/models';

/**
 * GET /System/Info/Public — informations publiques d'un serveur Jellyfin.
 *
 * Reprend la forme réellement renvoyée par Jellyfin 10.11 : `Id`, `ServerName` et
 * `Version` sont toujours présents, `LocalAddress` dépend de la configuration réseau.
 */
export const publicSystemInfoResponse = {
	LocalAddress: 'http://192.168.1.10:8096',
	ServerName: 'guinness',
	Version: '10.11.6',
	ProductName: 'Jellyfin Server',
	OperatingSystem: '',
	Id: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
	StartupWizardCompleted: true
} satisfies PublicSystemInfo;
