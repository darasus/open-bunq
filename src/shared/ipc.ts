import type { CashForecast, ForecastInput } from './forecast'
import type { BriefInput, BriefSummary, SavedBrief, BriefTransaction } from './briefs'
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

/**
 * Where the updater stands. The main process checks GitHub Releases on launch and every few
 * hours (see `updates.auto`), downloads a newer version in the background and installs it
 * when the app restarts. `ready` is the only state that needs the user.
 */
export type UpdateState =
  | { status: 'disabled'; reason: string }
  /** Packaged, but no check has run yet. */
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; version: string; checkedAt: number }
  /** `percent` is null until the first progress event. */
  | { status: 'downloading'; version: string; percent: number | null }
  /** Downloaded and verified. Installs on quit, or now via `installUpdate`. */
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string; checkedAt: number }

/**
 * Generic settings the renderer may read and write. AI provider settings have their own
 * validated calls. `updates.auto`: 'false' turns the scheduled update checks off (default on).
 */
export type SettingKey =
  'bunq.backfillMonths' | 'ai.localOnly' | 'ai.autoCategorize' | 'updates.auto'

export type AiProviderId = 'anthropic' | 'openai' | 'google' | 'openrouter' | 'ollama'

/** What a model is used for. Chat also covers monthly briefs; categorization sends names only. */
export type AiTask = 'chat' | 'categorization'

export type ModelOption = { id: string; name: string; note?: string }

export type AiProviderInfo = {
  id: AiProviderId
  name: string
  description: string
  /** Runs on this computer (Ollama): nothing leaves the machine, allowed in local-only mode. */
  local: boolean
  /** Whether a key is stored (always true for providers that need none). */
  hasKey: boolean
  needsKey: boolean
  keyPlaceholder: string
  /** Where to create a key, shown in Settings. */
  keyUrl: string | null
  /** Curated picks shown before the live list loads. */
  suggested: ModelOption[]
  /** The chat model chosen for this provider, if any. */
  model: string | null
  /** The categorization model chosen for this provider, if any. */
  categorizationModel: string | null
}

/** Why an AI task cannot run right now, if it cannot. */
export type AiBlockedReason = 'local-only' | 'no-key' | 'no-model' | null

export type BunqEnvironment = 'sandbox' | 'production'

export type BunqStatus = {
  connected: boolean
  environment: BunqEnvironment | null
  userId: number | null
  connectedAt: number | null
  lastSyncedAt: number | null
  syncing: boolean
}

export type SyncProgress =
  | { phase: 'accounts'; message: string }
  | { phase: 'payments'; accountId: number; accountName: string; fetched: number; message: string }
  | { phase: 'done'; accountsSynced: number; transactionsSynced: number }
  | { phase: 'error'; message: string }

export type SyncResult = { accountsSynced: number; transactionsSynced: number }

export type AccountLabel = 'personal' | 'business'

export type AccountRow = {
  id: number
  type: string
  ownerKind: 'person' | 'company'
  label: AccountLabel
  labelOverridden: boolean
  name: string
  iban: string | null
  currency: string
  balanceCents: number
  status: string
  backfillDone: boolean
  lastSyncedAt: number | null
}

import type { CategoryId } from './categories'

export type TransactionRow = {
  id: number
  accountId: number
  amountCents: number
  currency: string
  balanceAfterCents: number | null
  description: string
  type: string
  subType: string | null
  counterpartyName: string
  counterpartyIban: string | null
  /** True when the counterparty is one of the user's own accounts. */
  internal: boolean
  /** Category of the counterparty; 'transfers' for internal moves. */
  category: string
  createdAt: number
}

export type TransactionFlow = 'income' | 'spending' | 'external' | 'transfers'

export type TransactionPage = {
  rows: TransactionRow[]
  total: number
  /** All matches, excluding own transfers. Only available when a single currency is selected. */
  totals?: { incomeCents: number; spendingCents: number }
}

export type TransactionQuery = OverviewScope & {
  flow?: TransactionFlow
  /** Exact counterparty from a breakdown or detail panel, including an unnamed merchant. */
  counterparty?: string
  /** Case-insensitive match on counterparty or description. */
  search?: string
  /** Inclusive lower bound, ms since epoch. */
  from?: number
  /** Exclusive upper bound, ms since epoch. */
  to?: number
  category?: string
  limit: number
  offset: number
}

export type AnalysisScope = { accountId?: number; label?: AccountLabel }

export type OverviewScope = AnalysisScope & { currency?: string }

export type MonthSummary = {
  /** "2026-09" */
  month: string
  incomeCents: number
  spendingCents: number
  netCents: number
}

export type BalancePoint = { day: string; balanceCents: number }

export type CounterpartyTotal = { name: string; spentCents: number; count: number }
export type CategoryTotal = { category: string; spentCents: number; count: number }

export type RecurringItem = {
  counterparty: string
  category: CategoryId
  cadence: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  averageCents: number
  /** Normalised to a per-month cost. */
  monthlyCents: number
  payments: number
  lastPaidAt: number
  nextExpectedAt: number
}

export type Insight = {
  id: string
  kind: 'pace' | 'recurring' | 'unusual' | 'category'
  severity: 'info' | 'warn'
  title: string
  detail: string
}

export type CategorySource = 'rule' | 'ai' | 'user' | 'custom_rule'
export type CategoryReviewQuery = {
  search?: string
  filter: 'pending' | 'all'
  limit: number
  offset: number
}
export type CategoryReviewRow = {
  name: string
  category: CategoryId
  source: CategorySource
  ruleId: number | null
  transactionCount: number
  lastSeen: number
  description: string
}
export type CategoryRuleInput = {
  pattern: string
  matchType: 'equals' | 'contains'
  category: CategoryId
}
export type CategoryRuleRow = CategoryRuleInput & { id: number; createdAt: number }
export type CategoryRulePreview = { affected: number; protected: number; names: string[] }
export type CategoryReviewInput = { names: string[]; category?: CategoryId }

export type CategorizationStatus = {
  total: number
  uncategorized: number
  running: boolean
  autoCategorize: boolean
}

/** Streamed from main while a chat turn runs. `chunk` is an AI SDK UIMessageChunk. */
export type ChatEvent =
  { type: 'chunk'; chunk: unknown } | { type: 'done' } | { type: 'error'; message: string }

export type ChatSummary = { id: string; title: string; createdAt: number; updatedAt: number }

export type AiStatus = {
  provider: AiProviderId
  providers: AiProviderInfo[]
  /** The model the chat and monthly briefs use: the selected provider's chat model. */
  model: string | null
  /** The model that classifies counterparty names. */
  categorizationModel: string | null
  localOnly: boolean
  /** Base URL of the local Ollama server. Always a loopback address. */
  ollamaUrl: string
  blocked: AiBlockedReason
  categorizationBlocked: AiBlockedReason
}

export type OpenBunqApi = {
  briefs: {
    list(): Promise<BriefSummary[]>
    get(id: number): Promise<(SavedBrief & { stale: boolean }) | null>
    generate(input: BriefInput): Promise<number>
    evidence(input: {
      id: number
      factId: string
      offset: number
    }): Promise<{ rows: BriefTransaction[]; total: number }>
    delete(id: number): Promise<void>
  }
  app: {
    getInfo(): Promise<AppInfo>
    openDataDir(): Promise<void>
    openExternal(url: string): Promise<void>
    /** Hosts the main process is allowed to contact. Shown on the Privacy page. */
    allowedHosts(): Promise<string[]>
    /** Asks for confirmation, then deletes the database, every secret, and relaunches. */
    wipeEverything(): Promise<boolean>
    getUpdateState(): Promise<UpdateState>
    /** Fires on every updater transition, including download progress. */
    onUpdateState(listener: (state: UpdateState) => void): () => void
    /** Checks now, whatever the `updates.auto` setting says, and resolves once the check settles. */
    checkForUpdates(): Promise<UpdateState>
    /** Quits and installs the downloaded update. No-op unless the state is `ready`. */
    installUpdate(): Promise<void>
  }
  settings: {
    get(key: SettingKey): Promise<string | null>
    set(key: SettingKey, value: string): Promise<void>
  }
  bunq: {
    getStatus(): Promise<BunqStatus>
    /** Registers the API key with bunq and stores all secrets in the OS keychain. */
    connect(input: { apiKey: string; environment: BunqEnvironment }): Promise<BunqStatus>
    /** Removes keys and context. With `wipeData`, also deletes accounts and transactions. */
    disconnect(input: { wipeData: boolean }): Promise<void>
    /** Creates a throwaway sandbox user and returns its API key. */
    createSandboxKey(): Promise<string>
    /** Sandbox only: asks bunq's test counterparty to send €500 so there is something to sync. */
    sandboxTopUp(): Promise<void>
    sync(): Promise<SyncResult>
    onSyncProgress(listener: (progress: SyncProgress) => void): () => void
  }
  accounts: {
    list(): Promise<AccountRow[]>
    /** Manually mark an account personal or business. Sticks across syncs. */
    setLabel(input: { accountId: number; label: AccountLabel }): Promise<void>
  }
  transactions: {
    list(query: TransactionQuery): Promise<TransactionPage>
    currencies(scope: AnalysisScope): Promise<string[]>
  }
  ai: {
    getStatus(): Promise<AiStatus>
    /** Selects the provider every AI task uses. Only its host stays on the network allow-list. */
    setProvider(provider: AiProviderId): Promise<void>
    /** Stores a provider key in the OS keychain. */
    setKey(input: { provider: AiProviderId; key: string }): Promise<void>
    clearKey(provider: AiProviderId): Promise<void>
    setModel(input: { provider: AiProviderId; task: AiTask; model: string }): Promise<void>
    /** Must be http(s) on localhost, 127.0.0.1 or ::1. */
    setOllamaUrl(url: string): Promise<void>
    /** Models available to the selected provider, fetched live with its key. */
    listModels(): Promise<ModelOption[]>
  }
  chat: {
    /**
     * Starts a turn. Main saves the thread before streaming and again when the reply ends,
     * so leaving the page loses nothing. Resolves when the stream has finished (or failed).
     */
    start(input: { requestId: string; chatId: string; messages: unknown[] }): Promise<void>
    /**
     * Follows a reply that is still being written, e.g. after navigating away and back.
     * Replays what was streamed so far as events for `requestId`. False when none is running.
     */
    attach(input: { requestId: string; chatId: string }): Promise<boolean>
    abort(requestId: string): Promise<void>
    onEvent(requestId: string, listener: (event: ChatEvent) => void): () => void
  }
  chats: {
    list(): Promise<ChatSummary[]>
    get(id: string): Promise<{ id: string; title: string; messages: unknown[] } | null>
    delete(id: string): Promise<void>
    /** Fires whenever a chat is saved or deleted. Chats are only written by main. */
    onChanged(listener: () => void): () => void
  }
  categories: {
    reviewList(query: CategoryReviewQuery): Promise<{ rows: CategoryReviewRow[]; total: number }>
    review(input: CategoryReviewInput): Promise<number>
    rules(): Promise<CategoryRuleRow[]>
    previewRule(input: CategoryRuleInput): Promise<CategoryRulePreview>
    createRule(input: CategoryRuleInput): Promise<{ id: number; affected: number }>
    deleteRule(id: number): Promise<void>
    status(): Promise<CategorizationStatus>
    summary(input: { scope: OverviewScope; from: number; to: number }): Promise<CategoryTotal[]>
    /** User override for every transaction with this counterparty. */
    setForCounterparty(input: { name: string; category: CategoryId }): Promise<void>
    /** Sends uncategorised counterparty names to the model. */
    runAi(): Promise<{ categorized: number; skipped: string | null }>
  }
  analysis: {
    forecast(input: ForecastInput): Promise<CashForecast>
    recurring(input: { scope: OverviewScope; months: number }): Promise<RecurringItem[]>
    insights(input: { scope: OverviewScope }): Promise<Insight[]>
    monthly(input: { scope: OverviewScope; months: number }): Promise<MonthSummary[]>
    balanceHistory(input: { scope: OverviewScope; days: number }): Promise<BalancePoint[]>
    topCounterparties(input: {
      scope: OverviewScope
      month: string
      limit: number
    }): Promise<CounterpartyTotal[]>
  }
}

/** IPC channel names. One per method, prefixed by domain. */
export const IPC = {
  briefs: {
    list: 'briefs:list',
    get: 'briefs:get',
    generate: 'briefs:generate',
    evidence: 'briefs:evidence',
    delete: 'briefs:delete'
  },
  app: {
    getInfo: 'app:getInfo',
    openDataDir: 'app:openDataDir',
    openExternal: 'app:openExternal',
    allowedHosts: 'app:allowedHosts',
    wipeEverything: 'app:wipeEverything',
    getUpdateState: 'app:getUpdateState',
    updateState: 'app:updateState',
    checkForUpdates: 'app:checkForUpdates',
    installUpdate: 'app:installUpdate'
  },
  settings: {
    get: 'settings:get',
    set: 'settings:set'
  },
  bunq: {
    getStatus: 'bunq:getStatus',
    connect: 'bunq:connect',
    disconnect: 'bunq:disconnect',
    createSandboxKey: 'bunq:createSandboxKey',
    sandboxTopUp: 'bunq:sandboxTopUp',
    sync: 'bunq:sync',
    syncProgress: 'bunq:syncProgress'
  },
  accounts: {
    list: 'accounts:list',
    setLabel: 'accounts:setLabel'
  },
  transactions: {
    list: 'transactions:list',
    currencies: 'transactions:currencies'
  },
  ai: {
    getStatus: 'ai:getStatus',
    setProvider: 'ai:setProvider',
    setKey: 'ai:setKey',
    clearKey: 'ai:clearKey',
    setModel: 'ai:setModel',
    setOllamaUrl: 'ai:setOllamaUrl',
    listModels: 'ai:listModels'
  },
  chat: {
    start: 'chat:start',
    attach: 'chat:attach',
    abort: 'chat:abort',
    event: 'chat:event'
  },
  chats: {
    list: 'chats:list',
    get: 'chats:get',
    delete: 'chats:delete',
    changed: 'chats:changed'
  },
  categories: {
    reviewList: 'categories:reviewList',
    review: 'categories:review',
    rules: 'categories:rules',
    previewRule: 'categories:previewRule',
    createRule: 'categories:createRule',
    deleteRule: 'categories:deleteRule',
    status: 'categories:status',
    summary: 'categories:summary',
    setForCounterparty: 'categories:setForCounterparty',
    runAi: 'categories:runAi'
  },
  analysis: {
    forecast: 'analysis:forecast',
    recurring: 'analysis:recurring',
    insights: 'analysis:insights',
    monthly: 'analysis:monthly',
    balanceHistory: 'analysis:balanceHistory',
    topCounterparties: 'analysis:topCounterparties'
  }
} as const
