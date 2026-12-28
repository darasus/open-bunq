import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { CategoryId } from '../shared/categories'
import {
  IPC,
  type CategoryReviewInput,
  type CategoryReviewQuery,
  type CategoryRuleInput,
  type AccountLabel,
  type AiProviderId,
  type AiTask,
  type OverviewScope,
  type BunqEnvironment,
  type ChatEvent,
  type OpenBunqApi,
  type SettingKey,
  type SyncProgress,
  type TransactionQuery,
  type UpdateState
} from '../shared/ipc'

/**
 * The only bridge between the sandboxed renderer and the main process.
 * No raw `ipcRenderer` is exposed; each method maps to exactly one channel.
 */
const api: OpenBunqApi = {
  briefs: {
    list: () => ipcRenderer.invoke(IPC.briefs.list),
    get: (id) => ipcRenderer.invoke(IPC.briefs.get, id),
    generate: (input) => ipcRenderer.invoke(IPC.briefs.generate, input),
    evidence: (input) => ipcRenderer.invoke(IPC.briefs.evidence, input),
    delete: (id) => ipcRenderer.invoke(IPC.briefs.delete, id)
  },
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.app.getInfo),
    openDataDir: () => ipcRenderer.invoke(IPC.app.openDataDir),
    openExternal: (url: string) => ipcRenderer.invoke(IPC.app.openExternal, url),
    allowedHosts: () => ipcRenderer.invoke(IPC.app.allowedHosts),
    wipeEverything: () => ipcRenderer.invoke(IPC.app.wipeEverything),
    getUpdateState: () => ipcRenderer.invoke(IPC.app.getUpdateState),
    onUpdateState: (listener: (state: UpdateState) => void) => {
      const handler = (_event: IpcRendererEvent, state: UpdateState): void => listener(state)
      ipcRenderer.on(IPC.app.updateState, handler)
      return () => ipcRenderer.off(IPC.app.updateState, handler)
    },
    checkForUpdates: () => ipcRenderer.invoke(IPC.app.checkForUpdates),
    installUpdate: () => ipcRenderer.invoke(IPC.app.installUpdate)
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
    currencies: (scope) => ipcRenderer.invoke(IPC.transactions.currencies, scope),
    list: (query: TransactionQuery) => ipcRenderer.invoke(IPC.transactions.list, query)
  },
  ai: {
    getStatus: () => ipcRenderer.invoke(IPC.ai.getStatus),
    setProvider: (provider: AiProviderId) => ipcRenderer.invoke(IPC.ai.setProvider, provider),
    setKey: (input: { provider: AiProviderId; key: string }) =>
      ipcRenderer.invoke(IPC.ai.setKey, input),
    clearKey: (provider: AiProviderId) => ipcRenderer.invoke(IPC.ai.clearKey, provider),
    setModel: (input: { provider: AiProviderId; task: AiTask; model: string }) =>
      ipcRenderer.invoke(IPC.ai.setModel, input),
    setOllamaUrl: (url: string) => ipcRenderer.invoke(IPC.ai.setOllamaUrl, url),
    listModels: () => ipcRenderer.invoke(IPC.ai.listModels)
  },
  chat: {
    start: (input: { requestId: string; chatId: string; messages: unknown[] }) =>
      ipcRenderer.invoke(IPC.chat.start, input),
    attach: (input: { requestId: string; chatId: string }) =>
      ipcRenderer.invoke(IPC.chat.attach, input),
    abort: (requestId: string) => ipcRenderer.invoke(IPC.chat.abort, requestId),
    onEvent: (requestId: string, listener: (event: ChatEvent) => void) => {
      const handler = (
        _event: IpcRendererEvent,
        payload: { requestId: string; event: ChatEvent }
      ): void => {
        if (payload.requestId === requestId) listener(payload.event)
      }
      ipcRenderer.on(IPC.chat.event, handler)
      return () => ipcRenderer.off(IPC.chat.event, handler)
    }
  },
  chats: {
    list: () => ipcRenderer.invoke(IPC.chats.list),
    get: (id: string) => ipcRenderer.invoke(IPC.chats.get, id),
    delete: (id: string) => ipcRenderer.invoke(IPC.chats.delete, id),
    onChanged: (listener: () => void) => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC.chats.changed, handler)
      return () => ipcRenderer.off(IPC.chats.changed, handler)
    }
  },
  categories: {
    reviewList: (input: CategoryReviewQuery) =>
      ipcRenderer.invoke(IPC.categories.reviewList, input),
    review: (input: CategoryReviewInput) => ipcRenderer.invoke(IPC.categories.review, input),
    rules: () => ipcRenderer.invoke(IPC.categories.rules),
    previewRule: (input: CategoryRuleInput) =>
      ipcRenderer.invoke(IPC.categories.previewRule, input),
    createRule: (input: CategoryRuleInput) => ipcRenderer.invoke(IPC.categories.createRule, input),
    deleteRule: (id: number) => ipcRenderer.invoke(IPC.categories.deleteRule, id),
    status: () => ipcRenderer.invoke(IPC.categories.status),
    summary: (input: { scope: OverviewScope; from: number; to: number }) =>
      ipcRenderer.invoke(IPC.categories.summary, input),
    setForCounterparty: (input: { name: string; category: CategoryId }) =>
      ipcRenderer.invoke(IPC.categories.setForCounterparty, input),
    runAi: () => ipcRenderer.invoke(IPC.categories.runAi)
  },
  analysis: {
    forecast: (input) => ipcRenderer.invoke(IPC.analysis.forecast, input),
    recurring: (input: { scope: OverviewScope; months: number }) =>
      ipcRenderer.invoke(IPC.analysis.recurring, input),
    insights: (input: { scope: OverviewScope }) => ipcRenderer.invoke(IPC.analysis.insights, input),
    monthly: (input: { scope: OverviewScope; months: number }) =>
      ipcRenderer.invoke(IPC.analysis.monthly, input),
    balanceHistory: (input: { scope: OverviewScope; days: number }) =>
      ipcRenderer.invoke(IPC.analysis.balanceHistory, input),
    topCounterparties: (input: { scope: OverviewScope; month: string; limit: number }) =>
      ipcRenderer.invoke(IPC.analysis.topCounterparties, input)
  }
}

contextBridge.exposeInMainWorld('openbunq', api)
