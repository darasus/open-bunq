import type { BudgetInput, BudgetOverview, BudgetQuery, BudgetPayment } from './budgets'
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

export type UpdateCheck =
  | { status: 'disabled'; reason: string }
  | { status: 'up-to-date'; version: string }
  | { status: 'available'; version: string }
  | { status: 'error'; message: string }

export type SettingKey =
  | 'bunq.backfillMonths'
  | 'ai.model'
  | 'ai.localOnly'
  | 'ai.autoCategorize'
  | 'ai.categorizationModel'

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

export type TransactionQuery = {
  accountId?: number
  label?: AccountLabel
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

export type AiProvider = 'openai' | 'anthropic'
export type AiModel = { id: string; provider: AiProvider; name: string; note: string }

export type AiStatus = {
  hasKey: boolean
  model: string
  categorizationModel: string
  categorizationHasKey: boolean
  localOnly: boolean
  models: AiModel[]
  providers: { id: AiProvider; name: string; hasKey: boolean; hasStoredKey: boolean }[]
}

export type OpenBunqApi = {
  budgets: {
    overview(query: BudgetQuery): Promise<BudgetOverview>
    save(input: BudgetInput): Promise<void>
    delete(id: number): Promise<void>
    copyPrevious(query: BudgetQuery): Promise<number>
    payments(
      query: BudgetQuery & { category: CategoryId; offset: number }
    ): Promise<{ rows: BudgetPayment[]; total: number }>
  }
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
    checkForUpdates(): Promise<UpdateCheck>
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
    list(query: TransactionQuery): Promise<{ rows: TransactionRow[]; total: number }>
  }
  ai: {
    getStatus(): Promise<AiStatus>
    /** Stores the provider key in the OS keychain. */
    setKey(input: { provider: AiProvider; key: string }): Promise<void>
    clearKey(provider: AiProvider): Promise<void>
  }
  chat: {
    /** Starts a turn. Resolves when the stream has finished (or failed). */
    start(input: { requestId: string; chatId: string; messages: unknown[] }): Promise<void>
    abort(requestId: string): Promise<void>
    onEvent(requestId: string, listener: (event: ChatEvent) => void): () => void
  }
  chats: {
    list(): Promise<ChatSummary[]>
    get(id: string): Promise<{ id: string; title: string; messages: unknown[] } | null>
    save(input: { id: string; title: string; messages: unknown[] }): Promise<void>
    delete(id: string): Promise<void>
  }
  categories: {
    reviewList(query: CategoryReviewQuery): Promise<{ rows: CategoryReviewRow[]; total: number }>
    review(input: CategoryReviewInput): Promise<number>
    rules(): Promise<CategoryRuleRow[]>
    previewRule(input: CategoryRuleInput): Promise<CategoryRulePreview>
    createRule(input: CategoryRuleInput): Promise<{ id: number; affected: number }>
    deleteRule(id: number): Promise<void>
    status(): Promise<CategorizationStatus>
    summary(input: { scope: AnalysisScope; from: number; to: number }): Promise<CategoryTotal[]>
    /** User override for every transaction with this counterparty. */
    setForCounterparty(input: { name: string; category: CategoryId }): Promise<void>
    /** Sends uncategorised counterparty names to the model. */
    runAi(): Promise<{ categorized: number; skipped: string | null }>
  }
  analysis: {
    forecast(input: ForecastInput): Promise<CashForecast>
    recurring(input: { scope: AnalysisScope; months: number }): Promise<RecurringItem[]>
    insights(input: { scope: AnalysisScope }): Promise<Insight[]>
    monthly(input: { scope: AnalysisScope; months: number }): Promise<MonthSummary[]>
    balanceHistory(input: { scope: AnalysisScope; days: number }): Promise<BalancePoint[]>
    topCounterparties(input: {
      scope: AnalysisScope
      month: string
      limit: number
    }): Promise<CounterpartyTotal[]>
  }
}

/** IPC channel names. One per method, prefixed by domain. */
export const IPC = {
  budgets: {
    overview: 'budgets:overview',
    save: 'budgets:save',
    delete: 'budgets:delete',
    copyPrevious: 'budgets:copyPrevious',
    payments: 'budgets:payments'
  },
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
    list: 'transactions:list'
  },
  ai: {
    getStatus: 'ai:getStatus',
    setKey: 'ai:setKey',
    clearKey: 'ai:clearKey'
  },
  chat: {
    start: 'chat:start',
    abort: 'chat:abort',
    event: 'chat:event'
  },
  chats: {
    list: 'chats:list',
    get: 'chats:get',
    save: 'chats:save',
    delete: 'chats:delete'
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
