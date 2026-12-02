import type { LegacyRoute } from 'components/router/LegacyRoute';
import { AppType } from 'constants/appType';

export const LEGACY_ADMIN_ROUTES: LegacyRoute[] = [
	{
		path: 'livetv/guide',
		pageProps: {
			appType: AppType.Dashboard,
			controller: 'livetvguideprovider',
			view: 'livetvguideprovider.html'
		}
	}
];
