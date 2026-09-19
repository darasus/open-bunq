import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/** Small key/value store for non-secret app settings. Secrets live in the OS keychain. */
export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
})

/** Non-secret state of the bunq connection. Always a single row with id 1. Tokens are in the keychain. */
export const bunqContext = sqliteTable('bunq_context', {
  id: integer('id').primaryKey(),
  environment: text('environment', { enum: ['sandbox', 'production'] }).notNull(),
  installationId: integer('installation_id'),
  deviceId: integer('device_id'),
  userId: integer('user_id'),
  sessionExpiresAt: integer('session_expires_at'),
  connectedAt: integer('connected_at'),
  lastSyncedAt: integer('last_synced_at')
})

export const account = sqliteTable(
  'account',
  {
    id: integer('id').primaryKey(),
    userId: integer('user_id').notNull(),
    /** Which kind of bunq user owns the account. Company users hold business accounts. */
    ownerKind: text('owner_kind', { enum: ['person', 'company'] })
      .notNull()
      .default('person'),
    /** personal | business. Derived from ownerKind unless the user overrides it. */
    label: text('label', { enum: ['personal', 'business'] })
      .notNull()
      .default('personal'),
    labelOverridden: integer('label_overridden', { mode: 'boolean' }).notNull().default(false),
    /** bank | savings | joint | external | external_savings | card … derived from the bunq object name */
    type: text('type').notNull(),
    name: text('name').notNull(),
    iban: text('iban'),
    currency: text('currency').notNull(),
    balanceCents: integer('balance_cents').notNull(),
    status: text('status').notNull(),
    /** Highest payment id we have stored. Incremental sync fetches newer than this. */
    newestPaymentId: integer('newest_payment_id'),
    /** Lowest payment id we have stored. Backfill fetches older than this. */
    oldestPaymentId: integer('oldest_payment_id'),
    backfillDone: integer('backfill_done', { mode: 'boolean' }).notNull().default(false),
    lastSyncedAt: integer('last_synced_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [index('idx_account_status').on(table.status)]
)

export const transaction = sqliteTable(
  'transaction',
  {
    /** bunq payment id */
    id: integer('id').primaryKey(),
    accountId: integer('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull(),
    balanceAfterCents: integer('balance_after_cents'),
    description: text('description').notNull(),
    type: text('type').notNull(),
    subType: text('sub_type'),
    merchantReference: text('merchant_reference'),
    counterpartyName: text('counterparty_name').notNull(),
    counterpartyIban: text('counterparty_iban'),
    ownIban: text('own_iban'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    index('idx_transaction_account_created').on(table.accountId, table.createdAt),
    index('idx_transaction_created').on(table.createdAt),
    index('idx_transaction_counterparty').on(table.counterpartyName)
  ]
)

export const syncRun = sqliteTable('sync_run', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startedAt: integer('started_at').notNull(),
  finishedAt: integer('finished_at'),
  status: text('status', { enum: ['running', 'completed', 'failed'] }).notNull(),
  accountsSynced: integer('accounts_synced').notNull().default(0),
  transactionsSynced: integer('transactions_synced').notNull().default(0),
  error: text('error')
})

/** A chat thread. Messages are stored as AI SDK UIMessage JSON; nothing ever leaves the machine. */
export const chat = sqliteTable('chat', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  messages: text('messages', { mode: 'json' }).notNull().$type<unknown[]>(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
})

/** User-defined merchant rules. Newest matching rule wins; manual corrections always win. */
export const categoryRule = sqliteTable(
  'category_rule',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pattern: text('pattern').notNull(),
    matchType: text('match_type', { enum: ['equals', 'contains'] }).notNull(),
    category: text('category').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (table) => [uniqueIndex('idx_category_rule_match').on(table.matchType, table.pattern)]
)

/** One row per counterparty name. Category comes from a rule, the model, or the user. */
export const counterparty = sqliteTable('counterparty', {
  name: text('name').primaryKey(),
  category: text('category').notNull().default('other'),
  source: text('source', { enum: ['rule', 'ai', 'user', 'custom_rule'] })
    .notNull()
    .default('rule'),
  ruleId: integer('rule_id').references(() => categoryRule.id, { onDelete: 'set null' }),
  updatedAt: integer('updated_at').notNull()
})

/** Immutable local report and evidence snapshot; regeneration creates another revision. */
export const financialBrief = sqliteTable('financial_brief', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  month: text('month').notNull(),
  scopeLabel: text('scope_label').notNull(),
  createdAt: integer('created_at').notNull(),
  model: text('model').notNull(),
  snapshot: text('snapshot', { mode: 'json' })
    .notNull()
    .$type<import('../../shared/briefs').BriefSnapshot>(),
  narrative: text('narrative', { mode: 'json' })
    .notNull()
    .$type<import('../../shared/briefs').BriefNarrative>(),
  evidence: text('evidence', { mode: 'json' })
    .notNull()
    .$type<import('../../shared/briefs').BriefTransaction[]>()
})

/** Limits belong to one month and exact scope; copying a month never mutates earlier limits. */
export const categoryBudget = sqliteTable(
  'category_budget',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    month: text('month').notNull(),
    scopeKey: text('scope_key').notNull(),
    currency: text('currency').notNull(),
    category: text('category').notNull().$type<import('../../shared/categories').CategoryId>(),
    limitCents: integer('limit_cents').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    uniqueIndex('idx_budget_month_scope_currency_category').on(
      table.month,
      table.scopeKey,
      table.currency,
      table.category
    )
  ]
)
