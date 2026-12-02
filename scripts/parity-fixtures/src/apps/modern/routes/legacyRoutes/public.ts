import { LegacyRoute } from '../../../../components/router/LegacyRoute';

export const LEGACY_PUBLIC_ROUTES: LegacyRoute[] = [
	{
		path: 'login',
		pageProps: {
			controller: 'session/login/index',
			view: 'session/login/index.html'
		}
	},
	{
		path: 'addserver',
		pageProps: {
			controller: 'session/addServer/index',
			view: 'session/addServer/index.html'
		}
	}
];
