import type { AsyncRoute } from 'components/router/AsyncRoute';
import { AppType } from 'constants/appType';

export const ASYNC_ADMIN_ROUTES: AsyncRoute[] = [
	{ path: '', type: AppType.Dashboard },
	{ path: 'activity', type: AppType.Dashboard },
	{ path: 'users', type: AppType.Dashboard },
	{ path: 'users/:userId/:tab', page: 'users/edit', type: AppType.Dashboard }
];
