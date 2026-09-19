import {
  budgetOverview,
  saveBudget,
  deleteBudget,
  copyPreviousBudgets,
  budgetPayments
} from './budgets'
import { cashForecast } from './forecast'
import { listBriefs, getBrief, generateBrief, briefEvidence, deleteBrief } from './briefs'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, rmSync } from 'fs'
import { join } from 'path'
import {
  IPC,
  type AccountLabel,
  type AnalysisScope,
  type CategorizationStatus,
  type ChatEvent,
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
import { closeDb, getDbPath } from './db'
import { closeReadonlyDb } from './ai/readonly-sql'
import { deleteAllSecrets } from './keychain'
import { ALLOWED_HOSTS } from './network'
import { checkForUpdates, quitAndInstall } from './updater'
import { listAccounts, listTransactions, setAccountLabel } from './queries'
import {
  balanceHistory,
  categorySummary,
  findRecurring,
  insights,
  monthlySummary,
  topCounterparties
} from './analysis'
import {
  aiCategorize,
  categorizationStatus,
  ensureCounterparties,
  isCategorizing,
  setCounterpartyCategory
} from './categories'
import { isCategoryId } from '../shared/categories'
import {
  listCategoryReview,
  reviewCounterparties,
  listCategoryRules,
  previewCategoryRule,
  createCategoryRule,
  deleteCategoryRule
} from './category-review'
import type { CategoryReviewInput, CategoryReviewQuery, CategoryRuleInput } from '../shared/ipc'
import { abortChat, streamChat } from './ai/chat'
import { getAiStatus, setProviderKey, clearProviderKey, findModel } from './ai/models'
import { deleteAllChats, deleteChat, getChat, listChats, saveChat } from './chats'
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
  const result = await runSync((progress: SyncProgress) =>
    broadcast(IPC.bunq.syncProgress, progress)
  )
  ensureCounterparties()
  if (getSetting('ai.autoCategorize') !== 'false') {
    void aiCategorize()
      .then((r) => {
        if (r.categorized > 0)
          broadcast(IPC.bunq.syncProgress, {
            phase: 'done',
            accountsSynced: 0,
            transactionsSynced: 0
          })
      })
      .catch((error) => console.error('[categorize]', error))
  }
  return result
}

export function registerIpc(): void {
  ipcMain.handle(IPC.budgets.overview, (_event, query) => budgetOverview(query))
  ipcMain.handle(IPC.budgets.save, (_event, input) => saveBudget(input))
  ipcMain.handle(IPC.budgets.delete, (_event, id) => deleteBudget(id))
  ipcMain.handle(IPC.budgets.copyPrevious, (_event, query) => copyPreviousBudgets(query))
  ipcMain.handle(IPC.budgets.payments, (_event, query) => budgetPayments(query))
  ipcMain.handle(IPC.analysis.forecast, (_event, input) => cashForecast(input))
  ipcMain.handle(IPC.briefs.list, () => listBriefs())
  ipcMain.handle(IPC.briefs.get, (_event, id) => getBrief(id))
  ipcMain.handle(IPC.briefs.generate, (_event, input) => generateBrief(input))
  ipcMain.handle(IPC.briefs.evidence, (_event, input) => briefEvidence(input))
  ipcMain.handle(IPC.briefs.delete, (_event, id) => deleteBrief(id))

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

  ipcMain.handle(IPC.app.allowedHosts, () => ALLOWED_HOSTS)

  ipcMain.handle(IPC.app.wipeEverything, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const { response } = await dialog.showMessageBox(window ?? BrowserWindow.getAllWindows()[0], {
      type: 'warning',
      buttons: ['Wipe everything', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Wipe everything?',
      message: 'Delete all local data?',
      detail:
        'This removes the bunq keys, the AI key, every synced account and transaction, and all chats from this computer, then restarts the app. bunq keeps its device registration; revoke the API key in the bunq app to fully cut access.'
    })
    if (response !== 0) return false
    if (isSyncing()) throw new Error('Wait for the running sync to finish')
    closeReadonlyDb()
    closeDb()
    deleteAllSecrets()
    const dbPath = getDbPath()
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      if (existsSync(dbPath + suffix)) rmSync(dbPath + suffix)
    }
    const secrets = join(app.getPath('userData'), 'secrets.json')
    if (existsSync(secrets)) rmSync(secrets)
    app.relaunch()
    app.exit(0)
    return true
  })

  ipcMain.handle(IPC.app.checkForUpdates, () => checkForUpdates())
  ipcMain.handle(IPC.app.installUpdate, () => quitAndInstall())

  ipcMain.handle(IPC.settings.get, (_event, key: SettingKey) => getSetting(key))
  ipcMain.handle(IPC.settings.set, (_event, key: SettingKey, value: string) => {
    if (typeof value !== 'string') throw new Error('Setting value must be a string')
    if (key === 'ai.model' || key === 'ai.categorizationModel') findModel(value)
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
    if (input?.wipeData === true) {
      wipeFinancialData()
      deleteAllChats()
    }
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
      category: isCategoryId(query?.category) ? query.category : undefined,
      limit: typeof query?.limit === 'number' ? query.limit : 50,
      offset: typeof query?.offset === 'number' ? query.offset : 0
    })
  )

  ipcMain.handle(IPC.ai.getStatus, () => getAiStatus())
  ipcMain.handle(IPC.ai.setKey, (_event, input: { provider?: unknown; key?: unknown }) =>
    setProviderKey(input?.provider, input?.key)
  )
  ipcMain.handle(IPC.ai.clearKey, (_event, provider: unknown) => clearProviderKey(provider))

  ipcMain.handle(
    IPC.chat.start,
    async (event, input: { requestId: unknown; chatId: unknown; messages: unknown }) => {
      if (typeof input?.requestId !== 'string' || !Array.isArray(input?.messages)) {
        throw new Error('Invalid chat request')
      }
      const requestId = input.requestId
      const sender = event.sender
      const send = (chatEvent: ChatEvent): void => {
        if (!sender.isDestroyed()) sender.send(IPC.chat.event, { requestId, event: chatEvent })
      }
      await streamChat(requestId, input.messages as never, send)
    }
  )
  ipcMain.handle(IPC.chat.abort, (_event, requestId: unknown) => {
    if (typeof requestId === 'string') abortChat(requestId)
  })

  ipcMain.handle(IPC.chats.list, () => listChats())
  ipcMain.handle(IPC.chats.get, (_event, id: unknown) =>
    typeof id === 'string' ? getChat(id) : null
  )
  ipcMain.handle(
    IPC.chats.save,
    (_event, input: { id: unknown; title: unknown; messages: unknown }) => {
      if (
        typeof input?.id !== 'string' ||
        typeof input?.title !== 'string' ||
        !Array.isArray(input?.messages)
      ) {
        throw new Error('Invalid chat')
      }
      saveChat({ id: input.id, title: input.title.slice(0, 120), messages: input.messages })
    }
  )
  ipcMain.handle(IPC.chats.delete, (_event, id: unknown) => {
    if (typeof id === 'string') deleteChat(id)
  })

  ipcMain.handle(IPC.categories.status, (): CategorizationStatus => ({
    ...categorizationStatus(),
    running: isCategorizing(),
    autoCategorize: getSetting('ai.autoCategorize') !== 'false'
  }))
  ipcMain.handle(
    IPC.categories.summary,
    (_event, input: { scope: AnalysisScope; from: number; to: number }) =>
      categorySummary(scopeOf(input), Number(input?.from) || 0, Number(input?.to) || Date.now())
  )
  ipcMain.handle(
    IPC.categories.setForCounterparty,
    (_event, input: { name: unknown; category: unknown }) => {
      if (typeof input?.name !== 'string' || !isCategoryId(input?.category))
        throw new Error('Invalid category')
      setCounterpartyCategory(input.name, input.category)
    }
  )
  ipcMain.handle(IPC.categories.reviewList, (_event, input: CategoryReviewQuery) =>
    listCategoryReview(input)
  )
  ipcMain.handle(IPC.categories.review, (_event, input: CategoryReviewInput) =>
    reviewCounterparties(input)
  )
  ipcMain.handle(IPC.categories.rules, () => listCategoryRules())
  ipcMain.handle(IPC.categories.previewRule, (_event, input: CategoryRuleInput) =>
    previewCategoryRule(input)
  )
  ipcMain.handle(IPC.categories.createRule, (_event, input: CategoryRuleInput) =>
    createCategoryRule(input)
  )
  ipcMain.handle(IPC.categories.deleteRule, (_event, id: number) => deleteCategoryRule(id))
  ipcMain.handle(IPC.categories.runAi, async () => {
    ensureCounterparties()
    return aiCategorize()
  })
  ipcMain.handle(
    IPC.analysis.recurring,
    (_event, input: { scope: AnalysisScope; months: number }) =>
      findRecurring(scopeOf(input), Math.min(Math.max(Number(input?.months) || 6, 2), 24))
  )
  ipcMain.handle(IPC.analysis.insights, (_event, input: { scope: AnalysisScope }) =>
    insights(scopeOf(input))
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
