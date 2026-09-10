import { sql } from 'drizzle-orm'
import type { AnalysisScope, BalancePoint, CounterpartyTotal, MonthSummary } from '../shared/ipc'
import { getDb } from './db'

/**
 * All analysis is plain SQL over the local transaction table. Month boundaries use the
 * machine's local timezone (bunq timestamps are stored as UTC milliseconds).
 *
 * "Internal" transfers are payments whose counterparty IBAN is one of the user's own
 * accounts. They move money between pockets and are excluded from income and spending.
 */

const OWN_IBANS = sql`(SELECT iban FROM account WHERE iban IS NOT NULL)`
const NOT_INTERNAL = sql`(t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN ${OWN_IBANS})`

function scopeFilter(scope: AnalysisScope) {
  const parts = [sql`1 = 1`]
  if (scope.accountId) parts.push(sql`t.account_id = ${scope.accountId}`)
  if (scope.label) parts.push(sql`a.label = ${scope.label}`)
  return sql.join(parts, sql` AND `)
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function monthlySummary(scope: AnalysisScope, months: number): MonthSummary[] {
  const start = new Date()
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  start.setMonth(start.getMonth() - (months - 1))

  const rows = getDb().all<{ month: string; income: number; spending: number }>(sql`
    SELECT strftime('%Y-%m', t.created_at / 1000, 'unixepoch', 'localtime') AS month,
           COALESCE(SUM(CASE WHEN t.amount_cents > 0 THEN t.amount_cents ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN t.amount_cents < 0 THEN -t.amount_cents ELSE 0 END), 0) AS spending
    FROM "transaction" t
    JOIN account a ON a.id = t.account_id
    WHERE ${NOT_INTERNAL} AND t.created_at >= ${start.getTime()} AND ${scopeFilter(scope)}
    GROUP BY month
    ORDER BY month
  `)
  const byMonth = new Map(rows.map((r) => [r.month, r]))

  // Emit every month in range, including empty ones, so charts have a stable axis.
  const result: MonthSummary[] = []
  const cursor = new Date(start)
  for (let i = 0; i < months; i++) {
    const key = monthKey(cursor)
    const row = byMonth.get(key)
    const income = row?.income ?? 0
    const spending = row?.spending ?? 0
    result.push({
      month: key,
      incomeCents: income,
      spendingCents: spending,
      netCents: income - spending
    })
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return result
}

/**
 * Daily end-of-day balance for the scope, reconstructed backwards from the current
 * balance: balance(day - 1) = balance(day) - net movement on day. Needs no
 * balance_after field and stays correct across accounts.
 */
export function balanceHistory(scope: AnalysisScope, days: number): BalancePoint[] {
  const db = getDb()
  const current =
    db.get<{ total: number }>(sql`
      SELECT COALESCE(SUM(a.balance_cents), 0) AS total FROM account a
      WHERE a.status = 'ACTIVE'
        AND ${scope.accountId ? sql`a.id = ${scope.accountId}` : sql`1 = 1`}
        AND ${scope.label ? sql`a.label = ${scope.label}` : sql`1 = 1`}
    `)?.total ?? 0

  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (days - 1))

  const rows = db.all<{ day: string; net: number }>(sql`
    SELECT date(t.created_at / 1000, 'unixepoch', 'localtime') AS day, SUM(t.amount_cents) AS net
    FROM "transaction" t
    JOIN account a ON a.id = t.account_id
    WHERE t.created_at >= ${start.getTime()} AND ${scopeFilter(scope)}
    GROUP BY day
  `)
  const netByDay = new Map(rows.map((r) => [r.day, r.net]))

  const points: BalancePoint[] = []
  let balance = current
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  for (let i = 0; i < days; i++) {
    const day = cursor.toISOString().slice(0, 10)
    const key = localDayKey(cursor)
    points.unshift({ day, balanceCents: balance })
    balance -= netByDay.get(key) ?? 0
    cursor.setDate(cursor.getDate() - 1)
  }
  return points
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function topCounterparties(
  scope: AnalysisScope,
  month: string,
  limit: number
): CounterpartyTotal[] {
  return getDb().all<CounterpartyTotal>(sql`
    SELECT t.counterparty_name AS name,
           SUM(-t.amount_cents) AS spentCents,
           COUNT(*) AS count
    FROM "transaction" t
    JOIN account a ON a.id = t.account_id
    WHERE t.amount_cents < 0 AND ${NOT_INTERNAL}
      AND strftime('%Y-%m', t.created_at / 1000, 'unixepoch', 'localtime') = ${month}
      AND ${scopeFilter(scope)}
    GROUP BY t.counterparty_name
    ORDER BY spentCents DESC
    LIMIT ${Math.min(Math.max(limit, 1), 50)}
  `)
}
