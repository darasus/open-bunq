import { sql } from 'drizzle-orm'
import { tool } from 'ai'
import { z } from 'zod'
import {
  balanceHistory,
  categorySummary,
  findRecurring,
  monthlySummary,
  topCounterparties
} from '../analysis'
import { CATEGORIES } from '../../shared/categories'
import { getDb } from '../db'
import { listAccounts, listTransactions } from '../queries'
import { runReadonlySql, SQL_SCHEMA_DESCRIPTION } from './readonly-sql'

/**
 * Every tool runs in the main process against the local SQLite file. Whatever a
 * tool returns is exactly what the model receives, and the UI shows that payload
 * under "Sent to the AI" on each call. Keep outputs small and euro-denominated.
 */

const label = z
  .enum(['personal', 'business'])
  .optional()
  .describe('Restrict to personal or business accounts')
const accountId = z.number().int().optional().describe('Restrict to one account id')

const euros = (cents: number): number => Math.round(cents) / 100

function parseDate(value: string, endOfDay = false): number {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) throw new Error(`Invalid date "${value}", use YYYY-MM-DD`)
  const d = new Date(ms)
  if (endOfDay) d.setHours(23, 59, 59, 999)
  return d.getTime()
}

const NOT_INTERNAL = sql`(t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN (SELECT iban FROM account WHERE iban IS NOT NULL))`

function rangeTotals(input: {
  from: number
  to: number
  label?: 'personal' | 'business'
  accountId?: number
}) {
  const row = getDb().get<{ income: number; spending: number; count: number }>(sql`
    SELECT COALESCE(SUM(CASE WHEN t.amount_cents > 0 THEN t.amount_cents ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN t.amount_cents < 0 THEN -t.amount_cents ELSE 0 END), 0) AS spending,
           COUNT(*) AS count
    FROM "transaction" t JOIN account a ON a.id = t.account_id
    WHERE ${NOT_INTERNAL} AND t.created_at >= ${input.from} AND t.created_at <= ${input.to}
      AND ${input.label ? sql`a.label = ${input.label}` : sql`1 = 1`}
      AND ${input.accountId ? sql`t.account_id = ${input.accountId}` : sql`1 = 1`}
  `)
  return {
    income: euros(row?.income ?? 0),
    spending: euros(row?.spending ?? 0),
    net: euros((row?.income ?? 0) - (row?.spending ?? 0)),
    transactions: row?.count ?? 0
  }
}

export const tools = {
  list_accounts: tool({
    description:
      'List all bunq accounts with balances, labels (personal/business), type and status.',
    inputSchema: z.object({}),
    execute: async () =>
      listAccounts().map((a) => ({
        id: a.id,
        name: a.name,
        label: a.label,
        type: a.type,
        status: a.status,
        iban: a.iban,
        balance: euros(a.balanceCents),
        currency: a.currency
      }))
  }),

  query_transactions: tool({
    description:
      "Search transactions. Returns newest first. Amounts in euros, negative is money out. `internal` marks transfers between the user's own accounts.",
    inputSchema: z.object({
      accountId,
      label,
      search: z
        .string()
        .optional()
        .describe('Case-insensitive match on counterparty or description'),
      from: z.string().optional().describe('YYYY-MM-DD inclusive'),
      to: z.string().optional().describe('YYYY-MM-DD inclusive'),
      limit: z.number().int().min(1).max(100).default(25),
      offset: z.number().int().min(0).default(0)
    }),
    execute: async (input) => {
      const result = listTransactions({
        accountId: input.accountId,
        label: input.label,
        search: input.search,
        from: input.from ? parseDate(input.from) : undefined,
        to: input.to ? parseDate(input.to, true) + 1 : undefined,
        limit: input.limit,
        offset: input.offset
      })
      return {
        total: result.total,
        rows: result.rows.map((t) => ({
          id: t.id,
          date: new Date(t.createdAt).toISOString().slice(0, 10),
          accountId: t.accountId,
          amount: euros(t.amountCents),
          counterparty: t.counterpartyName,
          description: t.description,
          type: t.type,
          category: t.category,
          internal: t.internal
        }))
      }
    }
  }),

  spending_summary: tool({
    description:
      'Aggregate income and spending for a date range, grouped by month, counterparty or account. Internal transfers are excluded.',
    inputSchema: z.object({
      from: z.string().describe('YYYY-MM-DD inclusive'),
      to: z.string().describe('YYYY-MM-DD inclusive'),
      groupBy: z.enum(['month', 'counterparty', 'account', 'category']).default('month'),
      label,
      accountId,
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(30)
        .describe('Max groups, ordered by spending desc')
    }),
    execute: async (input) => {
      const from = parseDate(input.from)
      const to = parseDate(input.to, true)
      const groupExpr =
        input.groupBy === 'month'
          ? sql`strftime('%Y-%m', t.created_at / 1000, 'unixepoch', 'localtime')`
          : input.groupBy === 'counterparty'
            ? sql`t.counterparty_name`
            : input.groupBy === 'category'
              ? sql`COALESCE(c.category, 'other')`
              : sql`a.name`
      const rows = getDb().all<{
        key: string
        income: number
        spending: number
        count: number
      }>(sql`
        SELECT ${groupExpr} AS key,
               COALESCE(SUM(CASE WHEN t.amount_cents > 0 THEN t.amount_cents ELSE 0 END), 0) AS income,
               COALESCE(SUM(CASE WHEN t.amount_cents < 0 THEN -t.amount_cents ELSE 0 END), 0) AS spending,
               COUNT(*) AS count
        FROM "transaction" t JOIN account a ON a.id = t.account_id
        LEFT JOIN counterparty c ON c.name = t.counterparty_name
        WHERE ${NOT_INTERNAL} AND t.created_at >= ${from} AND t.created_at <= ${to}
          AND ${input.label ? sql`a.label = ${input.label}` : sql`1 = 1`}
          AND ${input.accountId ? sql`t.account_id = ${input.accountId}` : sql`1 = 1`}
        GROUP BY key
        ORDER BY ${input.groupBy === 'month' ? sql`key` : sql`spending DESC`}
        LIMIT ${input.limit}
      `)
      return {
        totals: rangeTotals({ from, to, label: input.label, accountId: input.accountId }),
        groups: rows.map((r) => ({
          [input.groupBy]: r.key,
          income: euros(r.income),
          spending: euros(r.spending),
          net: euros(r.income - r.spending),
          transactions: r.count
        }))
      }
    }
  }),

  compare_periods: tool({
    description: 'Compare income, spending and net between two date ranges.',
    inputSchema: z.object({
      a: z.object({ from: z.string(), to: z.string() }).describe('First period, YYYY-MM-DD'),
      b: z.object({ from: z.string(), to: z.string() }).describe('Second period, YYYY-MM-DD'),
      label,
      accountId
    }),
    execute: async (input) => {
      const a = rangeTotals({
        from: parseDate(input.a.from),
        to: parseDate(input.a.to, true),
        label: input.label,
        accountId: input.accountId
      })
      const b = rangeTotals({
        from: parseDate(input.b.from),
        to: parseDate(input.b.to, true),
        label: input.label,
        accountId: input.accountId
      })
      return {
        a: { ...input.a, ...a },
        b: { ...input.b, ...b },
        delta: {
          income: euros((b.income - a.income) * 100),
          spending: euros((b.spending - a.spending) * 100),
          net: euros((b.net - a.net) * 100)
        }
      }
    }
  }),

  monthly_overview: tool({
    description:
      'Income, spending and net per month for the last N months (internal transfers excluded).',
    inputSchema: z.object({ months: z.number().int().min(1).max(36).default(6), label, accountId }),
    execute: async (input) =>
      monthlySummary({ label: input.label, accountId: input.accountId }, input.months).map((m) => ({
        month: m.month,
        income: euros(m.incomeCents),
        spending: euros(m.spendingCents),
        net: euros(m.netCents)
      }))
  }),

  top_counterparties: tool({
    description: 'Where the money went in a given month: counterparties ranked by spending.',
    inputSchema: z.object({
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .describe('YYYY-MM'),
      limit: z.number().int().min(1).max(50).default(10),
      label,
      accountId
    }),
    execute: async (input) =>
      topCounterparties(
        { label: input.label, accountId: input.accountId },
        input.month,
        input.limit
      ).map((r) => ({
        counterparty: r.name,
        spent: euros(r.spentCents),
        transactions: r.count
      }))
  }),

  find_recurring: tool({
    description:
      'Detect recurring outgoing payments (subscriptions, rent, insurance): counterparties paid at least 3 times in the window at a regular interval for a stable amount. monthlyCost is normalised per month.',
    inputSchema: z.object({
      months: z.number().int().min(2).max(24).default(6),
      label,
      accountId
    }),
    execute: async (input) => ({
      window: `${input.months} months`,
      recurring: findRecurring({ label: input.label, accountId: input.accountId }, input.months)
        .slice(0, 50)
        .map((r) => ({
          counterparty: r.counterparty,
          category: r.category,
          cadence: r.cadence,
          averageAmount: euros(r.averageCents),
          monthlyCost: euros(r.monthlyCents),
          payments: r.payments,
          lastPaid: new Date(r.lastPaidAt).toISOString().slice(0, 10),
          nextExpected: new Date(r.nextExpectedAt).toISOString().slice(0, 10)
        }))
    })
  }),

  spending_by_category: tool({
    description: `Spending per category for a date range (internal transfers excluded). Categories: ${CATEGORIES.map((c) => c.id).join(', ')}.`,
    inputSchema: z.object({
      from: z.string().describe('YYYY-MM-DD inclusive'),
      to: z.string().describe('YYYY-MM-DD inclusive'),
      label,
      accountId
    }),
    execute: async (input) =>
      categorySummary(
        { label: input.label, accountId: input.accountId },
        parseDate(input.from),
        parseDate(input.to, true) + 1
      ).map((c) => ({
        category: c.category,
        spent: euros(c.spentCents),
        transactions: c.count
      }))
  }),

  balance_history: tool({
    description: 'Daily end-of-day balance for the last N days, for all accounts or one.',
    inputSchema: z.object({ days: z.number().int().min(2).max(365).default(30), label, accountId }),
    execute: async (input) =>
      balanceHistory({ label: input.label, accountId: input.accountId }, input.days).map((p) => ({
        day: p.day,
        balance: euros(p.balanceCents)
      }))
  }),

  run_readonly_sql: tool({
    description: `Escape hatch: run one read-only SELECT against the local database when the other tools cannot answer. Max 200 rows.${SQL_SCHEMA_DESCRIPTION}`,
    inputSchema: z.object({ query: z.string().describe('A single SELECT statement') }),
    execute: async ({ query }) => runReadonlySql(query)
  })
}

export type Tools = typeof tools
