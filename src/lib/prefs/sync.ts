/**
 * Contrat de synchronisation serveur des préférences.
 *
 * La couche `$lib/api` n'expose aujourd'hui ni les `DisplayPreferences` ni
 * `updateUserConfiguration`. Le store reste donc local (et testé) ; il pousse
 * ses écritures vers un adaptateur quand il y en a un. Voici le patch exact à
 * ajouter dans `src/lib/api/`, identique à `userSettings.js` de
 * `jellyfin-web@6d967b1`.
 *
 * 1. `getDisplayPreferences` / `updateDisplayPreferences`
 *    (`DisplayPreferenceApi`) :
 *
 *    ```ts
 *    // GET /DisplayPreferences/usersettings?userId=<id>&client=emby
 *    getDisplayPreferences(params: {
 *      userId: string;
 *      displayPreferencesId: string; // 'usersettings'
 *      client: string;               // 'emby'
 *    }): Promise<DisplayPreferencesDto>;
 *
 *    // POST /DisplayPreferences/usersettings?userId=<id>&client=emby
 *    updateDisplayPreferences(params: {
 *      userId: string;
 *      displayPreferencesId: string;
 *      client: string;
 *      displayPreferencesDto: DisplayPreferencesDto;
 *    }): Promise<void>;
 *    ```
 *
 *    Le DTO porte `CustomPrefs: Record<string, string>`. `userSettings.setUserInfo`
 *    le charge par utilisateur ; `saveServerPreferences` renvoie l'objet complet
 *    50 ms après la dernière écriture. En cas de conflit, la référence lit le
 *    serveur dès qu'il est chargé (`get` consulte `CustomPrefs` avant
 *    `localStorage`) : le serveur gagne, et `set` réécrit les deux.
 *
 * 2. `getUserConfiguration` / `updateUserConfiguration` (`UserApi`) :
 *
 *    ```ts
 *    // GET /Users/{userId}
 *    getUser(userId: string): Promise<UserDto>;
 *
 *    // POST /Users/{userId}/Configuration
 *    updateUserConfiguration(params: {
 *      userId: string;
 *      userConfiguration: UserConfiguration;
 *    }): Promise<void>;
 *    ```
 *
 *    Les champs de `UserConfiguration` (`SubtitleMode`, `AudioLanguagePreference`,
 *    `OrderedViews`, …) ne sont jamais recopiés dans `localStorage` par la
 *    référence ; cet adaptateur reçoit leur valeur typée et la fusionne dans
 *    l'objet utilisateur.
 *
 * Un adaptateur concret se branchera ainsi :
 *
 * ```ts
 * const sync: PrefsSyncAdapter = {
 *   async push(entries) {
 *     const customPrefs = Object.fromEntries(
 *       entries.filter((e) => e.target === 'customPrefs').map((e) => [e.name, String(e.value)])
 *     );
 *     const configuration = Object.fromEntries(
 *       entries.filter((e) => e.target === 'userConfig').map((e) => [e.name, e.value])
 *     );
 *     // await client.updateDisplayPreferences({...}) / updateUserConfiguration({...})
 *   }
 * };
 * ```
 */

export interface PrefsSyncEntry {
	/** Nom de base de la référence (`skipForwardLength`, `SubtitleMode`, …). */
	readonly name: string;
	readonly target: 'customPrefs' | 'userConfig';
	/** Chaîne pour `CustomPrefs`, valeur typée pour `/Users/Configuration`. */
	readonly value: unknown;
}

export interface PrefsSyncAdapter {
	/** Reçoit un lot regroupé, jamais vide. Peut rejeter sans casser le store. */
	push(entries: readonly PrefsSyncEntry[]): void | Promise<void>;
}
