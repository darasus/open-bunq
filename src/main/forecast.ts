import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type {
  AccountForecast,
  CashForecast,
  ForecastEvent,
  ForecastInput,
  ForecastPattern
} from '../shared/forecast'
import { getDb } from './db'

const inputSchema = z
  .object({
    scope: z
      .object({
        accountId: z.number().int().positive().optional(),
        label: z.enum(['personal', 'business']).optional()
      })
      .strict(),
    days: z.union([z.literal(30), z.literal(60), z.literal(90)]),
    includeIncome: z.boolean(),
    excludedPatternIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(1000)
  })
  .strict()

type Payment = {
  id: number
  accountId: number
  name: string
  currency: string
  category: string
  createdAt: number
  amountCents: number
}
type Cadence = ForecastPattern['cadence']
const DAY = 86400000
const noon = (ms: number) => {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime()
}
const calendarDay = (ms: number) => {
  const d = new Date(ms)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY
}
const monthIndex = (ms: number) => {
  const d = new Date(ms)
  return d.getFullYear() * 12 + d.getMonth()
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
const monthEnd = (ms: number) => {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
}

/** Keep calendar anchors instead of adding average milliseconds (which drifts through DST/February). */
export function advanceDue(
  last: number,
  cadence: Cadence,
  step: number,
  endOfMonth: boolean
): number {
  const d = new Date(last)
  if (cadence === 'weekly' || cadence === 'fortnightly')
    return new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + step * (cadence === 'weekly' ? 7 : 14),
      12
    ).getTime()
  const months = step * (cadence === 'monthly' ? 1 : cadence === 'quarterly' ? 3 : 12)
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, 12)
  const max = monthEnd(target.getTime())
  target.setDate(endOfMonth ? max : Math.min(d.getDate(), max))
  return target.getTime()
}

function detect(payments: Payment[]): { cadence: Cadence; endOfMonth: boolean } | null {
  if (payments.length < 3) return null
  const amounts = payments.map((p) => Math.abs(p.amountCents))
  const typical = median(amounts)
  if (amounts.some((v) => Math.abs(v - typical) > Math.max(100, typical * 0.15))) return null
  const gaps = payments
    .slice(1)
    .map((p, i) => calendarDay(p.createdAt) - calendarDay(payments[i].createdAt))
  if (payments.length >= 6 && gaps.every((g) => g >= 5 && g <= 9))
    return { cadence: 'weekly', endOfMonth: false }
  if (payments.length >= 4 && gaps.every((g) => g >= 12 && g <= 16))
    return { cadence: 'fortnightly', endOfMonth: false }
  const endOfMonth = payments.every(
    (p) => new Date(p.createdAt).getDate() >= monthEnd(p.createdAt) - 3
  )
  for (const [cadence, months, tolerance] of [
    ['monthly', 1, 5],
    ['quarterly', 3, 7],
    ['yearly', 12, 10]
  ] as const) {
    const regular = payments.slice(1).every((p, i) => {
      const previous = payments[i]
      return (
        monthIndex(p.createdAt) - monthIndex(previous.createdAt) === months &&
        Math.abs(
          calendarDay(p.createdAt) -
            calendarDay(advanceDue(previous.createdAt, cadence, 1, endOfMonth))
        ) <= tolerance
      )
    })
    if (regular) return { cadence, endOfMonth }
  }
  return null
}

/** No provider calls or exchange rates: each account is projected in its own currency. */
export function cashForecast(raw: ForecastInput, now = new Date()): CashForecast {
  const input = inputSchema.parse(raw)
  const db = getDb()
  const today = noon(now.getTime())
  const end = new Date(today)
  end.setDate(end.getDate() + input.days - 1)
  const from = new Date(today)
  from.setMonth(from.getMonth() - 36)
  const accounts = db.all<{
    id: number
    name: string
    currency: string
    balanceCents: number
    lastSyncedAt: number | null
    backfillDone: number
  }>(sql`
    SELECT id, name, currency, balance_cents AS balanceCents, last_synced_at AS lastSyncedAt, backfill_done AS backfillDone
    FROM account WHERE status = 'ACTIVE'
      AND ${input.scope.accountId ? sql`id = ${input.scope.accountId}` : sql`1 = 1`}
      AND ${input.scope.label ? sql`label = ${input.scope.label}` : sql`1 = 1`} ORDER BY id
  `)
  const warnings = [
    'Estimates from synced payment history, not scheduled bank orders. One-off spending, unrecognized bills and internal transfers are not projected.'
  ]
  if (!accounts.length)
    return {
      asOf: now.getTime(),
      through: end.getTime(),
      patterns: [],
      events: [],
      accounts: [],
      warnings
    }
  if (accounts.some((a) => !a.backfillDone))
    warnings.push('Historical sync is incomplete. Some recurring payments may be missing.')
  if (accounts.some((a) => !a.lastSyncedAt || now.getTime() - a.lastSyncedAt > DAY))
    warnings.push(
      'At least one account has not synced in the last 24 hours. Balances and unpaid estimates may be out of date.'
    )
  const rows = db.all<Payment>(sql`
    SELECT t.id, t.account_id AS accountId, t.counterparty_name AS name, t.currency,
      COALESCE(c.category, 'other') AS category, t.created_at AS createdAt, t.amount_cents AS amountCents
    FROM "transaction" t JOIN account a ON a.id = t.account_id LEFT JOIN counterparty c ON c.name = t.counterparty_name
    WHERE a.status = 'ACTIVE' AND t.created_at >= ${from.getTime()} AND t.created_at <= ${now.getTime()} AND t.amount_cents != 0
      AND ${input.scope.accountId ? sql`t.account_id = ${input.scope.accountId}` : sql`1 = 1`}
      AND ${input.scope.label ? sql`a.label = ${input.scope.label}` : sql`1 = 1`}
      AND (t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN (SELECT iban FROM account WHERE iban IS NOT NULL))
    ORDER BY t.created_at, t.id
  `)
  const groups = new Map<string, Payment[]>()
  for (const r of rows) {
    const key = JSON.stringify([
      r.accountId,
      r.name,
      r.currency,
      r.amountCents > 0 ? 'income' : 'expense'
    ])
    const group = groups.get(key) ?? []
    group.push(r)
    groups.set(key, group)
  }
  const patterns: ForecastPattern[] = []
  const events: ForecastEvent[] = []
  const excluded = new Set(input.excludedPatternIds)
  let mismatchedCurrency = false
  for (const [key, history] of groups) {
    // A bounded recent sample can reflect a changed pattern, while retaining enough annual history.
    const sample = history.slice(-12)
    const detected = detect(sample)
    if (!detected) continue
    const last = sample.at(-1)!
    const account = accounts.find((a) => a.id === last.accountId)!
    if (account.currency !== last.currency) {
      mismatchedCurrency = true
      continue
    }
    const { cadence, endOfMonth } = detected
    const nextDueAt = advanceDue(last.createdAt, cadence, 1, endOfMonth)
    const grace =
      cadence === 'weekly' || cadence === 'fortnightly'
        ? 2
        : cadence === 'monthly'
          ? 5
          : cadence === 'quarterly'
            ? 10
            : 14
    const daysLate = calendarDay(today) - calendarDay(nextDueAt)
    const status = daysLate > grace ? 'inactive' : daysLate > 0 ? 'late' : 'expected'
    const id = createHash('sha256').update(key).digest('hex')
    const direction = last.amountCents > 0 ? 'income' : 'expense'
    const included =
      status !== 'inactive' && !excluded.has(id) && (direction === 'expense' || input.includeIncome)
    const magnitude = Math.round(median(sample.slice(-3).map((p) => Math.abs(p.amountCents))))
    const amountCents = magnitude * (direction === 'expense' ? -1 : 1)
    patterns.push({
      id,
      accountId: account.id,
      accountName: account.name,
      currency: last.currency,
      counterparty: last.name,
      category: last.category,
      direction,
      cadence,
      amountCents,
      nextDueAt,
      status,
      included,
      evidence: sample.map(({ id, createdAt, amountCents }) => ({ id, createdAt, amountCents }))
    })
    if (!included) continue
    for (let step = 1; step <= 100; step++) {
      const dueAt = advanceDue(last.createdAt, cadence, step, endOfMonth)
      if (dueAt > end.getTime()) break
      events.push({
        patternId: id,
        accountId: account.id,
        dueAt,
        projectedAt: Math.max(today, dueAt),
        amountCents
      })
    }
  }
  if (mismatchedCurrency)
    warnings.push(
      'Some patterns use a different currency from their account and were omitted. No currency conversion is applied.'
    )
  if (patterns.some((p) => p.status === 'late'))
    warnings.push(
      'Recently missed estimates are placed on today. They may already be paid, delayed or cancelled; check the history or exclude them.'
    )
  if (patterns.some((p) => p.status === 'inactive'))
    warnings.push(
      'Older missed patterns are marked inactive and excluded; they are not rolled forward into new bills.'
    )
  events.sort(
    (a, b) =>
      a.projectedAt - b.projectedAt ||
      a.amountCents - b.amountCents ||
      a.patternId.localeCompare(b.patternId)
  )
  const projections: AccountForecast[] = accounts.map((a) => {
    const accountEvents = events.filter((e) => e.accountId === a.id)
    let balance = a.balanceCents
    let lowest = balance
    let firstShortfallAt: number | null = balance < 0 ? today : null
    const points: AccountForecast['points'] = []
    for (let i = 0; i < input.days; i++) {
      const d = new Date(today)
      d.setDate(d.getDate() + i)
      const date = d.getTime()
      const dayEvents = accountEvents.filter((e) => e.projectedAt === date)
      const spending = dayEvents
        .filter((e) => e.amountCents < 0)
        .reduce((sum, e) => sum + e.amountCents, 0)
      const income = dayEvents
        .filter((e) => e.amountCents > 0)
        .reduce((sum, e) => sum + e.amountCents, 0)
      const lowCents = balance + spending // Conservative same-day ordering: bills before income.
      lowest = Math.min(lowest, lowCents)
      if (firstShortfallAt === null && lowCents < 0) firstShortfallAt = date
      balance = lowCents + income
      points.push({ date, balanceCents: balance, lowCents })
    }
    return {
      accountId: a.id,
      name: a.name,
      currency: a.currency,
      lastSyncedAt: a.lastSyncedAt,
      openingCents: a.balanceCents,
      incomeCents: accountEvents
        .filter((e) => e.amountCents > 0)
        .reduce((s, e) => s + e.amountCents, 0),
      expensesCents:
        -accountEvents.filter((e) => e.amountCents < 0).reduce((s, e) => s + e.amountCents, 0) || 0,
      endingCents: balance,
      lowestCents: lowest,
      firstShortfallAt,
      points
    }
  })
  return {
    asOf: now.getTime(),
    through: end.getTime(),
    accounts: projections,
    patterns: patterns.sort((a, b) => a.nextDueAt - b.nextDueAt || a.id.localeCompare(b.id)),
    events,
    warnings
  }
}
