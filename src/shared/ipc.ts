/**
 * The complete contract between the renderer and the main process.
 *
 * The renderer never touches Node, the network, the keychain or the database.
 * Everything it can do is listed here, and the preload script exposes exactly
 * this surface as `window.openbunq`. Keep it narrow: every method is a
 * capability the UI is granted.
 */

export type AppInfo = {
  version: string
  platform: NodeJS.Platform
  /** Absolute path of the folder holding the SQLite database. */
  dataDir: string
  /** Absolute path of the SQLite database file. */
  dbPath: string
}

export type SettingKey = 'bunq.environment' | 'ai.model' | 'ai.localOnly'

export type OpenBunqApi = {
  app: {
    getInfo(): Promise<AppInfo>
    openDataDir(): Promise<void>
    openExternal(url: string): Promise<void>
  }
  settings: {
    get(key: SettingKey): Promise<string | null>
    set(key: SettingKey, value: string): Promise<void>
  }
}

/** IPC channel names. One per method, prefixed by domain. */
export const IPC = {
  app: {
    getInfo: 'app:getInfo',
    openDataDir: 'app:openDataDir',
    openExternal: 'app:openExternal'
  },
  settings: {
    get: 'settings:get',
    set: 'settings:set'
  }
} as const
