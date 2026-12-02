import { PluginType } from 'constants/pluginType';

class SyncPlayPlugin {
	constructor() {
		this.name = 'SyncPlay Plugin';
		this.id = 'syncplay';
		this.type = PluginType.SyncPlay;
	}
}

export default SyncPlayPlugin;
