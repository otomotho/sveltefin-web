import React from 'react';

export const DASHBOARD_APP_PATHS = {
	Dashboard: 'dashboard',
	MetadataManager: 'metadata',
	PluginConfig: 'configurationpage'
};

export const DASHBOARD_APP_ROUTES = [
	{
		path: DASHBOARD_APP_PATHS.Dashboard,
		children: [
			{
				path: 'plugins/catalog',
				element: null
			}
		]
	},
	{
		path: DASHBOARD_APP_PATHS.MetadataManager
	},
	{
		path: DASHBOARD_APP_PATHS.PluginConfig
	}
];
