import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type OpenBunqApi, type SettingKey } from '../shared/ipc'

/**
 * The only bridge between the sandboxed renderer and the main process.
 * No raw `ipcRenderer` is exposed; each method maps to exactly one channel.
 */
const api: OpenBunqApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.app.getInfo),
    openDataDir: () => ipcRenderer.invoke(IPC.app.openDataDir),
    openExternal: (url: string) => ipcRenderer.invoke(IPC.app.openExternal, url)
  },
  settings: {
    get: (key: SettingKey) => ipcRenderer.invoke(IPC.settings.get, key),
    set: (key: SettingKey, value: string) => ipcRenderer.invoke(IPC.settings.set, key, value)
  }
}

contextBridge.exposeInMainWorld('openbunq', api)
