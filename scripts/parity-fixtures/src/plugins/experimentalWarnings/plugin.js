import { PluginType } from 'constants/pluginType';

class ExperimentalPlaybackWarnings {
	constructor() {
		this.name = 'Experimental playback warnings';
		this.type = PluginType.PreplayIntercept;
		this.id = 'expirementalplaybackwarnings';
	}
}

export default ExperimentalPlaybackWarnings;
