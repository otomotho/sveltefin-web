import { AsyncRoute } from 'components/router/AsyncRoute';
import { AppType } from 'constants/appType';

export const ASYNC_USER_ROUTES: AsyncRoute[] = [
	{ path: 'home', type: AppType.Modern },
	{ path: 'mypreferencesmenu', page: 'user/settings' },
	{ path: 'search' }
];
