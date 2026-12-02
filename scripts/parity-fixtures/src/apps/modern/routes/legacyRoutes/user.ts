import { LegacyRoute } from '../../../../components/router/LegacyRoute';

export const LEGACY_USER_ROUTES: LegacyRoute[] = [
	{
		path: 'details',
		pageProps: {
			controller: 'itemDetails/index',
			view: 'itemDetails/index.html'
		}
	},
	{
		path: 'queue',
		pageProps: {
			controller: 'playback/queue/index',
			view: 'playback/queue/index.html',
			isFullscreen: true
		}
	}
];
