import React from 'react';
import { Navigate, RouteObject } from 'react-router-dom';

import { type LegacyRoute } from 'components/router/LegacyRoute';
import { AppType } from 'constants/appType';

const ROUTES: LegacyRoute[] = [
	{
		path: 'start',
		pageProps: {
			appType: AppType.Wizard,
			controller: 'start/index',
			view: 'start/index.html'
		}
	},
	{
		path: 'finish',
		pageProps: {
			appType: AppType.Wizard,
			controller: 'finish/index',
			view: 'finish/index.html'
		}
	}
];

export const WIZARD_APP_ROUTES: RouteObject[] = [
	{
		path: 'wizard',
		children: [{ index: true, element: <Navigate replace to="start" /> }]
	}
];
