import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { CATEGORY_IDS, type CategoryId } from '../shared/categories'
import type { BudgetInput, BudgetOverview, BudgetPayment, BudgetQuery } from '../shared/budgets'
import { getDb } from './db'
import { categoryBudget } from './db/schema'

const querySchema = z
  .object({
    month: z.string().regex(/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    scope: z
      .object({
        accountId: z.number().int().positive().optional(),
        label: z.enum(['personal', 'business']).optional()
      })
      .strict()
      .refine((s) => !s.accountId || !s.label, 'Choose one account or one label')
  })
  .strict()
const inputSchema = querySchema.extend({
  category: z.enum(CATEGORY_IDS),
  limitCents: z.number().int().min(1).max(99_999_999_999)
})
const idSchema = z.number().int().positive()
const scopeKey = (query: BudgetQuery) =>
  query.scope.accountId ? `account:${query.scope.accountId}` : (query.scope.label ?? 'all')
const budgetWhere = (query: BudgetQuery) =>
  and(
    eq(categoryBudget.month, query.month),
    eq(categoryBudget.scopeKey, scopeKey(query)),
    eq(categoryBudget.currency, query.currency)
  )

function accountsInScope(query: BudgetQuery) {
  return getDb().all<{
    id: number
    name: string
    backfillDone: number
    lastSyncedAt: number | null
  }>(sql`
    SELECT id,name,backfill_done AS backfillDone,last_synced_at AS lastSyncedAt FROM account
    WHERE ${query.scope.accountId ? sql`id = ${query.scope.accountId}` : sql`1 = 1`}
      AND ${query.scope.label ? sql`label = ${query.scope.label}` : sql`1 = 1`}
  `)
}

function spendingWhere(query: BudgetQuery, now: Date) {
  const [year, month] = query.month.split('-').map(Number)
  const from = new Date(year, month - 1, 1).getTime()
  const to = Math.min(new Date(year, month, 1).getTime(), now.getTime())
  return sql`t.created_at >= ${from} AND t.created_at < ${to} AND t.amount_cents < 0
    AND t.currency = ${query.currency}
    AND ${query.scope.accountId ? sql`t.account_id = ${query.scope.accountId}` : sql`1 = 1`}
    AND ${query.scope.label ? sql`a.label = ${query.scope.label}` : sql`1 = 1`}
    AND (t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN (SELECT iban FROM account WHERE iban IS NOT NULL))`
}

export function budgetOverview(raw: BudgetQuery, now = new Date()): BudgetOverview {
  const query = querySchema.parse(raw)
  const accounts = accountsInScope(query)
  const currencies = getDb()
    .all<{ currency: string }>(
      sql`
    SELECT currency FROM account a WHERE
      ${query.scope.accountId ? sql`a.id = ${query.scope.accountId}` : sql`1 = 1`}
      AND ${query.scope.label ? sql`a.label = ${query.scope.label}` : sql`1 = 1`}
    UNION SELECT t.currency FROM "transaction" t JOIN account a ON a.id=t.account_id WHERE
      ${query.scope.accountId ? sql`t.account_id = ${query.scope.accountId}` : sql`1 = 1`}
      AND ${query.scope.label ? sql`a.label = ${query.scope.label}` : sql`1 = 1`}
    UNION SELECT currency FROM category_budget WHERE scope_key = ${scopeKey(query)} ORDER BY currency
  `
    )
    .map((r) => r.currency)

  const spending = getDb().all<{ category: CategoryId; spentCents: number; payments: number }>(sql`
    SELECT COALESCE(c.category,'other') AS category, SUM(-t.amount_cents) AS spentCents, COUNT(*) AS payments
    FROM "transaction" t JOIN account a ON a.id=t.account_id LEFT JOIN counterparty c ON c.name=t.counterparty_name
    WHERE ${spendingWhere(query, now)} GROUP BY COALESCE(c.category,'other') ORDER BY spentCents DESC,category
  `)
  const byCategory = new Map(spending.map((r) => [r.category, r]))
  const limits = getDb()
    .select()
    .from(categoryBudget)
    .where(budgetWhere(query))
    .orderBy(categoryBudget.category)
    .all()
  const budgets = limits.map((b) => {
    const spentCents = byCategory.get(b.category)?.spentCents ?? 0
    const status =
      spentCents > b.limitCents
        ? 'over'
        : spentCents === b.limitCents
          ? 'at'
          : spentCents * 100 >= b.limitCents * 80
            ? 'near'
            : 'within'
    return {
      id: b.id,
      category: b.category,
      limitCents: b.limitCents,
      spentCents,
      remainingCents: b.limitCents - spentCents,
      payments: byCategory.get(b.category)?.payments ?? 0,
      status
    } as const
  })
  const budgeted = new Set(limits.map((b) => b.category))
  const warnings = [
    'Spending counts outgoing payments only. Incoming refunds do not reduce it. Internal transfers are excluded; currencies are not converted.'
  ]
  if (!accounts.length)
    warnings.push(
      'No accounts match this scope. Sync or choose another scope before adding limits.'
    )
  if (accounts.some((a) => !a.backfillDone))
    warnings.push('Historical sync is incomplete; spending may be understated.')
  if (accounts.some((a) => !a.lastSyncedAt || now.getTime() - a.lastSyncedAt > 86400000))
    warnings.push(
      'At least one account has not synced in the last 24 hours. Spending may be out of date.'
    )
  return {
    scopeLabel: query.scope.accountId
      ? (accounts[0]?.name ?? 'Unavailable account')
      : query.scope.label
        ? `${query.scope.label === 'personal' ? 'Personal' : 'Business'} accounts`
        : 'All accounts',
    budgets,
    currencies,
    unbudgeted: spending.filter((s) => !budgeted.has(s.category)),
    limitCents: limits.reduce((sum, b) => sum + b.limitCents, 0),
    budgetedSpentCents: budgets.reduce((sum, b) => sum + b.spentCents, 0),
    totalSpentCents: spending.reduce((sum, s) => sum + s.spentCents, 0),
    warnings
  }
}

export function saveBudget(raw: BudgetInput): void {
  const input = inputSchema.parse(raw)
  if (!accountsInScope(input).length) throw new Error('No accounts match this scope')
  getDb()
    .insert(categoryBudget)
    .values({
      month: input.month,
      scopeKey: scopeKey(input),
      currency: input.currency,
      category: input.category,
      limitCents: input.limitCents,
      updatedAt: Date.now()
    })
    .onConflictDoUpdate({
      target: [
        categoryBudget.month,
        categoryBudget.scopeKey,
        categoryBudget.currency,
        categoryBudget.category
      ],
      set: { limitCents: input.limitCents, updatedAt: Date.now() }
    })
    .run()
}

export function deleteBudget(id: number): void {
  getDb()
    .delete(categoryBudget)
    .where(eq(categoryBudget.id, idSchema.parse(id)))
    .run()
}

/** Copies missing categories only, atomically; existing target-month limits always win. */
export function copyPreviousBudgets(raw: BudgetQuery): number {
  const query = querySchema.parse(raw)
  if (!accountsInScope(query).length) throw new Error('No accounts match this scope')
  const [year, month] = query.month.split('-').map(Number)
  const previous = new Date(year, month - 2, 1)
  const key = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`
  return getDb().transaction((tx) => {
    const rows = tx
      .select()
      .from(categoryBudget)
      .where(budgetWhere({ ...query, month: key }))
      .all()
    let copied = 0
    for (const row of rows)
      copied += tx
        .insert(categoryBudget)
        .values({
          month: query.month,
          scopeKey: scopeKey(query),
          currency: query.currency,
          category: row.category,
          limitCents: row.limitCents,
          updatedAt: Date.now()
        })
        .onConflictDoNothing()
        .run().changes
    return copied
  })
}

export function budgetPayments(
  raw: BudgetQuery & { category: CategoryId; offset: number },
  now = new Date()
): { rows: BudgetPayment[]; total: number } {
  const query = querySchema
    .extend({ category: z.enum(CATEGORY_IDS), offset: z.number().int().min(0) })
    .parse(raw)
  const where = sql`${spendingWhere(query, now)} AND COALESCE(c.category,'other') = ${query.category}`
  const joins = sql`FROM "transaction" t JOIN account a ON a.id=t.account_id LEFT JOIN counterparty c ON c.name=t.counterparty_name WHERE ${where}`
  const total = getDb().get<{ n: number }>(sql`SELECT COUNT(*) AS n ${joins}`)?.n ?? 0
  const rows = getDb().all<BudgetPayment>(
    sql`SELECT t.id,a.name AS accountName,t.counterparty_name AS counterpartyName,t.description,t.created_at AS createdAt,t.amount_cents AS amountCents ${joins} ORDER BY t.created_at DESC,t.id DESC LIMIT 50 OFFSET ${query.offset}`
  )
  return { rows, total }
}
