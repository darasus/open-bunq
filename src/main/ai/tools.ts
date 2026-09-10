import { sql } from 'drizzle-orm'
import { tool } from 'ai'
import { z } from 'zod'
import { balanceHistory, monthlySummary, topCounterparties } from '../analysis'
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
      groupBy: z.enum(['month', 'counterparty', 'account']).default('month'),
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
      'Detect recurring outgoing payments (subscriptions, rent, insurance): counterparties paid at least 3 times in the window with a regular interval.',
    inputSchema: z.object({
      months: z.number().int().min(2).max(24).default(6),
      label,
      accountId
    }),
    execute: async (input) => {
      const from = new Date()
      from.setMonth(from.getMonth() - input.months)
      const rows = getDb().all<{ name: string; amount: number; created: number }>(sql`
        SELECT t.counterparty_name AS name, -t.amount_cents AS amount, t.created_at AS created
        FROM "transaction" t JOIN account a ON a.id = t.account_id
        WHERE t.amount_cents < 0 AND ${NOT_INTERNAL} AND t.created_at >= ${from.getTime()}
          AND ${input.label ? sql`a.label = ${input.label}` : sql`1 = 1`}
          AND ${input.accountId ? sql`t.account_id = ${input.accountId}` : sql`1 = 1`}
        ORDER BY t.counterparty_name, t.created_at
      `)
      const groups = new Map<string, { amounts: number[]; dates: number[] }>()
      for (const r of rows) {
        const g = groups.get(r.name) ?? { amounts: [], dates: [] }
        g.amounts.push(r.amount)
        g.dates.push(r.created)
        groups.set(r.name, g)
      }
      const DAY = 86_400_000
      const result: {
        counterparty: string
        cadence: string
        averageAmount: number
        payments: number
        lastPaid: string
        nextExpected: string
      }[] = []
      for (const [name, g] of groups) {
        if (g.amounts.length < 3) continue
        const gaps = g.dates.slice(1).map((d, i) => (d - g.dates[i]) / DAY)
        const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length
        const regular = gaps.every((gap) => Math.abs(gap - avgGap) <= Math.max(4, avgGap * 0.25))
        const avgAmount = g.amounts.reduce((a, b) => a + b, 0) / g.amounts.length
        const stable = g.amounts.every(
          (x) => Math.abs(x - avgAmount) <= Math.max(200, avgAmount * 0.3)
        )
        if (!regular || !stable) continue
        const cadence =
          avgGap < 10 ? 'weekly' : avgGap < 45 ? 'monthly' : avgGap < 120 ? 'quarterly' : 'yearly'
        const last = g.dates[g.dates.length - 1]
        result.push({
          counterparty: name,
          cadence,
          averageAmount: euros(avgAmount),
          payments: g.amounts.length,
          lastPaid: new Date(last).toISOString().slice(0, 10),
          nextExpected: new Date(last + avgGap * DAY).toISOString().slice(0, 10)
        })
      }
      result.sort((a, b) => b.averageAmount - a.averageAmount)
      return { window: `${input.months} months`, recurring: result.slice(0, 50) }
    }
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
