import React from 'react';
import { RouteObject } from 'react-router-dom';

import VideoPage from './video';

export const APP_ROUTES: RouteObject[] = [
	{
		path: '/*',
		children: [
			{ index: true, element: null },
			{
				path: 'video',
				Component: VideoPage
			}
		]
	}
];
