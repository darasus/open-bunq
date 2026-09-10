import { app, BrowserWindow, ipcMain, shell } from 'electron'
import {
  IPC,
  type AccountLabel,
  type AnalysisScope,
  type AppInfo,
  type BunqEnvironment,
  type BunqStatus,
  type SettingKey,
  type SyncProgress,
  type SyncResult,
  type TransactionQuery
} from '../shared/ipc'
import {
  clearContext,
  connect,
  createSandboxApiKey,
  getContext,
  requestSandboxTopUp
} from './bunq/api'
import { isSyncing, runSync, wipeFinancialData } from './bunq/sync'
import { getDbPath } from './db'
import { listAccounts, listTransactions, setAccountLabel } from './queries'
import { balanceHistory, monthlySummary, topCounterparties } from './analysis'
import { getSetting, setSetting } from './settings'

const ALLOWED_EXTERNAL_HOSTS = new Set(['github.com', 'doc.bunq.com', 'www.bunq.com'])

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
}

export function getBunqStatus(): BunqStatus {
  const context = getContext()
  return {
    connected: context !== null,
    environment: context?.environment ?? null,
    userId: context?.userId ?? null,
    connectedAt: context?.connectedAt ?? null,
    lastSyncedAt: context?.lastSyncedAt ?? null,
    syncing: isSyncing()
  }
}

/** Runs a sync and streams progress to every window. Safe to call when already syncing. */
export async function syncWithBroadcast(): Promise<SyncResult | null> {
  if (isSyncing() || !getContext()) return null
  return runSync((progress: SyncProgress) => broadcast(IPC.bunq.syncProgress, progress))
}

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

  ipcMain.handle(IPC.bunq.getStatus, () => getBunqStatus())

  ipcMain.handle(
    IPC.bunq.connect,
    async (_event, input: { apiKey: unknown; environment: unknown }): Promise<BunqStatus> => {
      const apiKey = typeof input?.apiKey === 'string' ? input.apiKey.trim() : ''
      const environment = input?.environment as BunqEnvironment
      if (!apiKey) throw new Error('API key is required')
      if (environment !== 'sandbox' && environment !== 'production')
        throw new Error('Invalid environment')
      if (getContext()) throw new Error('Already connected. Disconnect first.')
      await connect(apiKey, environment)
      void syncWithBroadcast().catch(() => undefined)
      return getBunqStatus()
    }
  )

  ipcMain.handle(IPC.bunq.disconnect, (_event, input: { wipeData?: unknown }) => {
    if (isSyncing()) throw new Error('Wait for the running sync to finish')
    clearContext()
    if (input?.wipeData === true) wipeFinancialData()
  })

  ipcMain.handle(IPC.bunq.createSandboxKey, () => createSandboxApiKey())

  ipcMain.handle(IPC.bunq.sandboxTopUp, async () => {
    const target = listAccounts().find((a) => a.status === 'ACTIVE')
    if (!target) throw new Error('Sync at least once so there is an account to top up')
    await requestSandboxTopUp(target.id)
    // bunq's sandbox settles the request asynchronously; give it a moment before pulling it in.
    await new Promise((resolve) => setTimeout(resolve, 5_000))
    void syncWithBroadcast().catch(() => undefined)
  })

  ipcMain.handle(IPC.bunq.sync, async () => {
    if (!getContext()) throw new Error('bunq is not connected')
    const result = await syncWithBroadcast()
    if (!result) throw new Error('A sync is already running')
    return result
  })

  ipcMain.handle(IPC.accounts.list, () => listAccounts())
  ipcMain.handle(IPC.accounts.setLabel, (_event, input: { accountId: unknown; label: unknown }) => {
    const label = input?.label as AccountLabel
    if (typeof input?.accountId !== 'number') throw new Error('accountId is required')
    if (label !== 'personal' && label !== 'business') throw new Error('Invalid label')
    setAccountLabel(input.accountId, label)
  })
  ipcMain.handle(IPC.transactions.list, (_event, query: TransactionQuery) =>
    listTransactions({
      accountId: typeof query?.accountId === 'number' ? query.accountId : undefined,
      label: query?.label === 'personal' || query?.label === 'business' ? query.label : undefined,
      search:
        typeof query?.search === 'string' && query.search.trim() ? query.search.trim() : undefined,
      from: typeof query?.from === 'number' ? query.from : undefined,
      to: typeof query?.to === 'number' ? query.to : undefined,
      limit: typeof query?.limit === 'number' ? query.limit : 50,
      offset: typeof query?.offset === 'number' ? query.offset : 0
    })
  )

  const scopeOf = (input: { scope?: AnalysisScope }): AnalysisScope => ({
    accountId: typeof input?.scope?.accountId === 'number' ? input.scope.accountId : undefined,
    label:
      input?.scope?.label === 'personal' || input?.scope?.label === 'business'
        ? input.scope.label
        : undefined
  })
  ipcMain.handle(IPC.analysis.monthly, (_event, input: { scope: AnalysisScope; months: number }) =>
    monthlySummary(scopeOf(input), Math.min(Math.max(Number(input?.months) || 6, 1), 36))
  )
  ipcMain.handle(
    IPC.analysis.balanceHistory,
    (_event, input: { scope: AnalysisScope; days: number }) =>
      balanceHistory(scopeOf(input), Math.min(Math.max(Number(input?.days) || 30, 2), 730))
  )
  ipcMain.handle(
    IPC.analysis.topCounterparties,
    (_event, input: { scope: AnalysisScope; month: string; limit: number }) => {
      if (!/^\d{4}-\d{2}$/.test(String(input?.month))) throw new Error('month must be YYYY-MM')
      return topCounterparties(scopeOf(input), input.month, Number(input?.limit) || 8)
    }
  )
}
