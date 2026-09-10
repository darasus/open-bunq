import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type AccountLabel,
  type BunqEnvironment,
  type OpenBunqApi,
  type SettingKey,
  type SyncProgress,
  type TransactionQuery
} from '../shared/ipc'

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
  },
  bunq: {
    getStatus: () => ipcRenderer.invoke(IPC.bunq.getStatus),
    connect: (input: { apiKey: string; environment: BunqEnvironment }) =>
      ipcRenderer.invoke(IPC.bunq.connect, input),
    disconnect: (input: { wipeData: boolean }) => ipcRenderer.invoke(IPC.bunq.disconnect, input),
    createSandboxKey: () => ipcRenderer.invoke(IPC.bunq.createSandboxKey),
    sandboxTopUp: () => ipcRenderer.invoke(IPC.bunq.sandboxTopUp),
    sync: () => ipcRenderer.invoke(IPC.bunq.sync),
    onSyncProgress: (listener: (progress: SyncProgress) => void) => {
      const handler = (_event: IpcRendererEvent, progress: SyncProgress): void => listener(progress)
      ipcRenderer.on(IPC.bunq.syncProgress, handler)
      return () => ipcRenderer.off(IPC.bunq.syncProgress, handler)
    }
  },
  accounts: {
    list: () => ipcRenderer.invoke(IPC.accounts.list),
    setLabel: (input: { accountId: number; label: AccountLabel }) =>
      ipcRenderer.invoke(IPC.accounts.setLabel, input)
  },
  transactions: {
    list: (query: TransactionQuery) => ipcRenderer.invoke(IPC.transactions.list, query)
  }
}

contextBridge.exposeInMainWorld('openbunq', api)
