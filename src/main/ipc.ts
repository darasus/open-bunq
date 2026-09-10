import { app, ipcMain, shell } from 'electron'
import { IPC, type AppInfo, type SettingKey } from '../shared/ipc'
import { getDbPath } from './db'
import { getSetting, setSetting } from './settings'

const ALLOWED_EXTERNAL_HOSTS = new Set(['github.com', 'doc.bunq.com', 'www.bunq.com'])

export function registerIpc(): void {
  ipcMain.handle(IPC.app.getInfo, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    dataDir: app.getPath('userData'),
    dbPath: getDbPath()
  }))

  ipcMain.handle(IPC.app.openDataDir, async () => {
    await shell.openPath(app.getPath('userData'))
  })

  ipcMain.handle(IPC.app.openExternal, async (_event, url: unknown) => {
    if (typeof url !== 'string') return
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) return
    await shell.openExternal(parsed.toString())
  })

  ipcMain.handle(IPC.settings.get, (_event, key: SettingKey) => getSetting(key))
  ipcMain.handle(IPC.settings.set, (_event, key: SettingKey, value: string) => {
    if (typeof value !== 'string') throw new Error('Setting value must be a string')
    setSetting(key, value)
  })
}
