import { sql } from 'drizzle-orm'
import type {
  OverviewScope,
  BalancePoint,
  CategoryTotal,
  CounterpartyTotal,
  Insight,
  MonthSummary,
  RecurringItem
} from '../shared/ipc'
import type { CategoryId } from '../shared/categories'
import { categoryLabel } from '../shared/categories'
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

function scopeFilter(scope: OverviewScope) {
  const parts = [sql`1 = 1`]
  if (scope.accountId) parts.push(sql`t.account_id = ${scope.accountId}`)
  if (scope.label) parts.push(sql`a.label = ${scope.label}`)
  if (scope.currency) parts.push(sql`t.currency = ${scope.currency}`)
  return sql.join(parts, sql` AND `)
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function monthlySummary(scope: OverviewScope, months: number): MonthSummary[] {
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
export function balanceHistory(scope: OverviewScope, days: number): BalancePoint[] {
  const db = getDb()
  const current =
    db.get<{ total: number }>(sql`
      SELECT COALESCE(SUM(a.balance_cents), 0) AS total FROM account a
      WHERE a.status = 'ACTIVE'
        AND ${scope.currency ? sql`a.currency = ${scope.currency}` : sql`1 = 1`}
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
    WHERE t.created_at >= ${start.getTime()} AND a.status = 'ACTIVE'
      AND ${scope.currency ? sql`a.currency = ${scope.currency}` : sql`1 = 1`} AND ${scopeFilter(scope)}
    GROUP BY day
  `)
  const netByDay = new Map(rows.map((r) => [r.day, r.net]))

  const points: BalancePoint[] = []
  let balance = current
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  for (let i = 0; i < days; i++) {
    const key = localDayKey(cursor)
    points.unshift({ day: key, balanceCents: balance })
    balance -= netByDay.get(key) ?? 0
    cursor.setDate(cursor.getDate() - 1)
  }
  return points
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function topCounterparties(
  scope: OverviewScope,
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

export function categorySummary(scope: OverviewScope, from: number, to: number): CategoryTotal[] {
  return getDb().all<CategoryTotal>(sql`
    SELECT COALESCE(c.category, 'other') AS category,
           SUM(-t.amount_cents) AS spentCents,
           COUNT(*) AS count
    FROM "transaction" t
    JOIN account a ON a.id = t.account_id
    LEFT JOIN counterparty c ON c.name = t.counterparty_name
    WHERE t.amount_cents < 0 AND ${NOT_INTERNAL}
      AND t.created_at >= ${from} AND t.created_at < ${to}
      AND ${scopeFilter(scope)}
    GROUP BY COALESCE(c.category, 'other')
    ORDER BY spentCents DESC
  `)
}

const DAY = 86_400_000

// Measure recurrence in local calendar days so a clock change doesn't skew the average.
function calendarDay(ms: number): number {
  const d = new Date(ms)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY
}

/**
 * Recurring outgoing payments: a counterparty paid at least three times in the window,
 * at a regular interval, for a stable amount.
 */
export function findRecurring(scope: OverviewScope, months: number): RecurringItem[] {
  const from = new Date()
  from.setMonth(from.getMonth() - months)
  const rows = getDb().all<{
    name: string
    amount: number
    created: number
    category: string | null
  }>(sql`
    SELECT t.counterparty_name AS name, -t.amount_cents AS amount, t.created_at AS created, c.category AS category
    FROM "transaction" t
    JOIN account a ON a.id = t.account_id
    LEFT JOIN counterparty c ON c.name = t.counterparty_name
    WHERE t.amount_cents < 0 AND ${NOT_INTERNAL} AND t.created_at >= ${from.getTime()}
      AND ${scopeFilter(scope)}
    ORDER BY t.counterparty_name, t.created_at
  `)
  const groups = new Map<string, { amounts: number[]; dates: number[]; category: string }>()
  for (const r of rows) {
    const g = groups.get(r.name) ?? { amounts: [], dates: [], category: r.category ?? 'other' }
    g.amounts.push(r.amount)
    g.dates.push(r.created)
    groups.set(r.name, g)
  }
  const result: RecurringItem[] = []
  for (const [name, g] of groups) {
    if (g.amounts.length < 3) continue
    const gaps = g.dates.slice(1).map((d, i) => calendarDay(d) - calendarDay(g.dates[i]))
    const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length
    if (avgGap < 5) continue
    // A weekly rhythm needs at least six hits; three payments a week apart are usually a coincidence.
    if (avgGap < 10 && g.amounts.length < 6) continue
    const regular = gaps.every((gap) => Math.abs(gap - avgGap) <= Math.max(4, avgGap * 0.25))
    const avgAmount = g.amounts.reduce((a, b) => a + b, 0) / g.amounts.length
    const stable = g.amounts.every((x) => Math.abs(x - avgAmount) <= Math.max(300, avgAmount * 0.3))
    if (!regular || !stable) continue
    const cadence: RecurringItem['cadence'] =
      avgGap < 10 ? 'weekly' : avgGap < 45 ? 'monthly' : avgGap < 120 ? 'quarterly' : 'yearly'
    const perMonth =
      cadence === 'weekly'
        ? avgAmount * 4.33
        : cadence === 'monthly'
          ? avgAmount
          : cadence === 'quarterly'
            ? avgAmount / 3
            : avgAmount / 12
    const last = g.dates[g.dates.length - 1]
    const next = new Date(last)
    next.setDate(next.getDate() + Math.round(avgGap))
    result.push({
      counterparty: name,
      category: g.category as CategoryId,
      cadence,
      averageCents: Math.round(avgAmount),
      monthlyCents: Math.round(perMonth),
      payments: g.amounts.length,
      lastPaidAt: last,
      nextExpectedAt: next.getTime()
    })
  }
  return result.sort((a, b) => b.monthlyCents - a.monthlyCents)
}

/** Rule-based observations about the current month. No model involved. */
export function insights(scope: OverviewScope): Insight[] {
  const db = getDb()
  const now = new Date()
  const money = new Intl.NumberFormat('nl-NL', {
    style: 'currency',
    currency: scope.currency ?? 'EUR',
    maximumFractionDigits: 0
  })
  const fmt = (cents: number): string => money.format(cents / 100)
  const dayOfMonth = now.getDate()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const out: Insight[] = []

  const spendingSince = (from: number, to: number): number =>
    db.get<{ s: number }>(sql`
      SELECT COALESCE(SUM(-t.amount_cents), 0) AS s FROM "transaction" t JOIN account a ON a.id = t.account_id
      WHERE t.amount_cents < 0 AND ${NOT_INTERNAL} AND t.created_at >= ${from} AND t.created_at < ${to} AND ${scopeFilter(scope)}
    `)?.s ?? 0

  // 1. Spending pace: this month so far vs the same stretch of the previous three months.
  const soFar = spendingSince(monthStart, now.getTime())
  const priors: number[] = []
  for (let k = 1; k <= 3; k++) {
    const start = new Date(now.getFullYear(), now.getMonth() - k, 1)
    const end = new Date(
      now.getFullYear(),
      now.getMonth() - k,
      Math.min(dayOfMonth, new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()) + 1
    )
    priors.push(spendingSince(start.getTime(), end.getTime()))
  }
  const priorAvg = priors.reduce((a, b) => a + b, 0) / priors.length
  if (priorAvg > 0 && dayOfMonth >= 3) {
    const ratio = soFar / priorAvg
    const projected = (soFar / dayOfMonth) * daysInMonth
    out.push({
      id: 'pace',
      kind: 'pace',
      severity: ratio > 1.25 ? 'warn' : 'info',
      title:
        ratio > 1.25
          ? `Spending is ${Math.round((ratio - 1) * 100)}% above your usual pace`
          : ratio < 0.75
            ? `Spending is ${Math.round((1 - ratio) * 100)}% below your usual pace`
            : 'Spending is on its usual pace',
      detail: `${fmt(soFar)} so far this month vs ${fmt(priorAvg)} by this day in recent months. On track for about ${fmt(projected)}.`
    })
  }

  // 2. Recurring total.
  const recurring = findRecurring(scope, 6)
  const monthlyTotal = recurring.reduce((a, r) => a + r.monthlyCents, 0)
  if (recurring.length > 0) {
    out.push({
      id: 'recurring',
      kind: 'recurring',
      severity: 'info',
      title: `${recurring.length} recurring payments, about ${fmt(monthlyTotal)} per month`,
      detail: recurring
        .slice(0, 3)
        .map((r) => `${r.counterparty} ${fmt(r.monthlyCents)}`)
        .join(' · ')
    })
  }

  // 3. Unusually large payments in the last 30 days compared with that counterparty's history.
  const recent = db.all<{ id: number; name: string; amount: number; created: number }>(sql`
    SELECT t.id, t.counterparty_name AS name, -t.amount_cents AS amount, t.created_at AS created
    FROM "transaction" t JOIN account a ON a.id = t.account_id
    WHERE t.amount_cents <= -5000 AND ${NOT_INTERNAL} AND t.created_at >= ${now.getTime() - 30 * DAY} AND ${scopeFilter(scope)}
    ORDER BY t.amount_cents ASC LIMIT 40
  `)
  const unusual: string[] = []
  for (const r of recent) {
    const hist = db.get<{ n: number; avg: number }>(sql`
      SELECT COUNT(*) AS n, COALESCE(AVG(-t.amount_cents), 0) AS avg FROM "transaction" t
      JOIN account a ON a.id = t.account_id
      WHERE ${NOT_INTERNAL} AND ${scopeFilter(scope)} AND t.counterparty_name = ${r.name} AND t.amount_cents < 0 AND t.created_at < ${r.created} AND t.created_at >= ${r.created - 365 * DAY}
    `)
    const n = hist?.n ?? 0
    const avg = hist?.avg ?? 0
    if ((n >= 3 && r.amount >= avg * 3) || (n === 0 && r.amount >= 100_000)) {
      unusual.push(
        `${r.name} ${fmt(r.amount)}${n >= 3 ? ` (usually ${fmt(avg)})` : ' (first time)'}`
      )
    }
    if (unusual.length >= 4) break
  }
  if (unusual.length > 0) {
    out.push({
      id: 'unusual',
      kind: 'unusual',
      severity: 'warn',
      title: `${unusual.length} unusually large payment${unusual.length === 1 ? '' : 's'} in the last 30 days`,
      detail: unusual.join(' · ')
    })
  }

  // 4. Biggest category movement vs last month (same day range).
  const lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime()
  const lastEnd = Math.min(
    monthStart,
    new Date(now.getFullYear(), now.getMonth() - 1, dayOfMonth + 1).getTime()
  )
  const cur = new Map(
    categorySummary(scope, monthStart, now.getTime()).map((c) => [c.category, c.spentCents])
  )
  const prev = new Map(
    categorySummary(scope, lastStart, lastEnd).map((c) => [c.category, c.spentCents])
  )
  let best: { category: string; diff: number; cur: number; prev: number } | null = null
  for (const category of new Set([...cur.keys(), ...prev.keys()])) {
    if (category === 'transfers' || category === 'other') continue
    const c = cur.get(category) ?? 0
    const p = prev.get(category) ?? 0
    const diff = c - p
    if (Math.abs(diff) >= 10_000 && (!best || Math.abs(diff) > Math.abs(best.diff)))
      best = { category, diff, cur: c, prev: p }
  }
  if (best) {
    out.push({
      id: 'category-shift',
      kind: 'category',
      severity: best.diff > 0 ? 'warn' : 'info',
      title: `${categoryLabel(best.category)} ${best.diff > 0 ? 'up' : 'down'} ${fmt(Math.abs(best.diff))} vs last month`,
      detail: `${fmt(best.cur)} this month by day ${dayOfMonth}, ${fmt(best.prev)} at the same point last month.`
    })
  }

  return out
}
