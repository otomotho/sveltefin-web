import { PreplayInterceptPlugin } from 'types/plugin';

import { ID } from './constants';

class StillWatchingPlugin extends PreplayInterceptPlugin {
	name = 'Still Watching';
	id = ID;
}

export default StillWatchingPlugin;
