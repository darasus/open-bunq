import { cashForecast } from './forecast'
import { listBriefs, getBrief, generateBrief, briefEvidence, deleteBrief } from './briefs'
import { app, BrowserWindow, dialog, ipcMain, shell, type WebContents } from 'electron'
import { existsSync, rmSync } from 'fs'
import { join } from 'path'
import {
  IPC,
  type AccountLabel,
  type AiStatus,
  type OverviewScope,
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
import { deleteAllSecrets, deleteSecret, setSecret } from './keychain'
import { openAppLink } from './links'
import { allowedHosts } from './network'
import { updater } from './updater'
import { listAccounts, listTransactions, transactionCurrencies, setAccountLabel } from './queries'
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
import { abortChat, attachChat, streamChat } from './ai/chat'
import {
  isProviderId,
  isTask,
  listSelectedModels,
  ollamaUrl,
  parseOllamaUrl,
  providerDef,
  providerInfo,
  providerModel,
  resolveModel,
  selectedProvider
} from './ai/providers'
import { deleteAllChats, deleteChat, getChat, listChats, onChatsChanged } from './chats'
import { getSetting, setSetting } from './settings'

/** Settings the renderer may read and write directly; everything else has a validated call. */
const SETTING_KEYS: SettingKey[] = ['ai.localOnly', 'ai.autoCategorize', 'updates.auto']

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

/** Streams chat events to one window, tagged with the request they belong to. */
function eventSender(sender: WebContents, requestId: string): (event: ChatEvent) => void {
  return (chatEvent) => {
    if (!sender.isDestroyed()) sender.send(IPC.chat.event, { requestId, event: chatEvent })
  }
}

export function registerIpc(): void {
  onChatsChanged(() => broadcast(IPC.chats.changed, null))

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

  ipcMain.handle(IPC.app.openExternal, (_event, url: unknown) => openAppLink(url))

  ipcMain.handle(IPC.app.allowedHosts, () => allowedHosts())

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

  updater.onChange((state) => broadcast(IPC.app.updateState, state))
  ipcMain.handle(IPC.app.getUpdateState, () => updater.getState())
  ipcMain.handle(IPC.app.checkForUpdates, () => updater.check())
  ipcMain.handle(IPC.app.installUpdate, () => updater.quitAndInstall())

  ipcMain.handle(IPC.settings.get, (_event, key: SettingKey) =>
    SETTING_KEYS.includes(key) ? getSetting(key) : null
  )
  ipcMain.handle(IPC.settings.set, (_event, key: SettingKey, value: string) => {
    if (!SETTING_KEYS.includes(key)) throw new Error('Unknown setting')
    if (typeof value !== 'string') throw new Error('Setting value must be a string')
    setSetting(key, value)
    // Turning automatic updates back on checks right away rather than at the next tick.
    if (key === 'updates.auto' && value === 'true') void updater.check()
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
  const scopeOf = ({ scope }: { scope?: OverviewScope }): OverviewScope => ({
    accountId: typeof scope?.accountId === 'number' ? scope.accountId : undefined,
    label: scope?.label === 'personal' || scope?.label === 'business' ? scope.label : undefined,
    currency:
      typeof scope?.currency === 'string' && /^[A-Z]{3}$/.test(scope.currency)
        ? scope.currency
        : undefined
  })
  ipcMain.handle(IPC.transactions.currencies, (_event, scope) =>
    transactionCurrencies(scopeOf({ scope }))
  )
  ipcMain.handle(IPC.transactions.list, (_event, query: TransactionQuery) =>
    listTransactions({
      ...scopeOf({ scope: query }),
      flow: ['income', 'spending', 'external', 'transfers'].includes(query?.flow ?? '')
        ? query.flow
        : undefined,
      counterparty: typeof query?.counterparty === 'string' ? query.counterparty : undefined,
      search:
        typeof query?.search === 'string' && query.search.trim() ? query.search.trim() : undefined,
      from: typeof query?.from === 'number' ? query.from : undefined,
      to: typeof query?.to === 'number' ? query.to : undefined,
      category: isCategoryId(query?.category) ? query.category : undefined,
      limit: typeof query?.limit === 'number' ? query.limit : 50,
      offset: typeof query?.offset === 'number' ? query.offset : 0
    })
  )

  ipcMain.handle(IPC.ai.getStatus, (): AiStatus => {
    const provider = selectedProvider()
    const chat = resolveModel('chat')
    const categorization = resolveModel('categorization')
    return {
      provider,
      providers: providerInfo(),
      model: providerModel(provider, 'chat'),
      categorizationModel: providerModel(provider, 'categorization'),
      localOnly: getSetting('ai.localOnly') === 'true',
      ollamaUrl: ollamaUrl(),
      blocked: chat.ok ? null : chat.reason,
      categorizationBlocked: categorization.ok ? null : categorization.reason
    }
  })
  ipcMain.handle(IPC.ai.setProvider, (_event, provider: unknown) => {
    if (!isProviderId(provider)) throw new Error('Unknown AI provider')
    setSetting('ai.provider', provider)
  })
  ipcMain.handle(IPC.ai.setKey, (_event, input: { provider: unknown; key: unknown }) => {
    const provider = input?.provider
    const key = typeof input?.key === 'string' ? input.key.trim() : ''
    if (!isProviderId(provider)) throw new Error('Unknown AI provider')
    const secret = providerDef(provider).secret
    if (!secret) throw new Error(`${providerDef(provider).name} does not use an API key`)
    if (key.length < 20 || /\s/.test(key)) throw new Error('That does not look like an API key')
    setSecret(secret, key)
  })
  ipcMain.handle(IPC.ai.clearKey, (_event, provider: unknown) => {
    if (!isProviderId(provider)) throw new Error('Unknown AI provider')
    const secret = providerDef(provider).secret
    if (secret) deleteSecret(secret)
  })
  ipcMain.handle(
    IPC.ai.setModel,
    (_event, input: { provider: unknown; task: unknown; model: unknown }) => {
      const model = typeof input?.model === 'string' ? input.model.trim() : ''
      if (!isProviderId(input?.provider)) throw new Error('Unknown AI provider')
      if (!isTask(input?.task)) throw new Error('Unknown AI task')
      if (!model || model.length > 200 || /\s/.test(model)) throw new Error('Invalid model id')
      setSetting(
        input.task === 'chat'
          ? `ai.model.${input.provider}`
          : `ai.categorizationModel.${input.provider}`,
        model
      )
    }
  )
  ipcMain.handle(IPC.ai.setOllamaUrl, (_event, url: unknown) => {
    if (typeof url !== 'string') throw new Error('Invalid URL')
    setSetting('ai.ollamaUrl', parseOllamaUrl(url))
  })
  ipcMain.handle(IPC.ai.listModels, () => listSelectedModels())

  ipcMain.handle(
    IPC.chat.start,
    async (event, input: { requestId: unknown; chatId: unknown; messages: unknown }) => {
      if (
        typeof input?.requestId !== 'string' ||
        typeof input?.chatId !== 'string' ||
        !Array.isArray(input?.messages)
      ) {
        throw new Error('Invalid chat request')
      }
      const send = eventSender(event.sender, input.requestId)
      await streamChat(input.requestId, input.chatId, input.messages as never, send)
    }
  )
  ipcMain.handle(IPC.chat.attach, (event, input: { requestId: unknown; chatId: unknown }) => {
    if (typeof input?.requestId !== 'string' || typeof input?.chatId !== 'string') return false
    return attachChat(input.requestId, input.chatId, eventSender(event.sender, input.requestId))
  })
  ipcMain.handle(IPC.chat.abort, (_event, requestId: unknown) => {
    if (typeof requestId === 'string') abortChat(requestId)
  })

  ipcMain.handle(IPC.chats.list, () => listChats())
  ipcMain.handle(IPC.chats.get, (_event, id: unknown) =>
    typeof id === 'string' ? getChat(id) : null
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
    (_event, input: { scope: OverviewScope; from: number; to: number }) =>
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
    (_event, input: { scope: OverviewScope; months: number }) =>
      findRecurring(scopeOf(input), Math.min(Math.max(Number(input?.months) || 6, 2), 24))
  )
  ipcMain.handle(IPC.analysis.insights, (_event, input: { scope: OverviewScope }) =>
    insights(scopeOf(input))
  )

  ipcMain.handle(IPC.analysis.monthly, (_event, input: { scope: OverviewScope; months: number }) =>
    monthlySummary(scopeOf(input), Math.min(Math.max(Number(input?.months) || 6, 1), 36))
  )
  ipcMain.handle(
    IPC.analysis.balanceHistory,
    (_event, input: { scope: OverviewScope; days: number }) =>
      balanceHistory(scopeOf(input), Math.min(Math.max(Number(input?.days) || 30, 2), 730))
  )
  ipcMain.handle(
    IPC.analysis.topCounterparties,
    (_event, input: { scope: OverviewScope; month: string; limit: number }) => {
      if (!/^\d{4}-\d{2}$/.test(String(input?.month))) throw new Error('month must be YYYY-MM')
      return topCounterparties(scopeOf(input), input.month, Number(input?.limit) || 8)
    }
  )
}
