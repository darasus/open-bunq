import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { BriefFact, BriefInput, BriefSnapshot, BriefTransaction } from '../shared/briefs'
import { categoryLabel } from '../shared/categories'
import { getDb } from './db'

const inputSchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    scope: z
      .object({
        accountId: z.number().int().positive().optional(),
        label: z.enum(['personal', 'business']).optional()
      })
      .strict()
  })
  .strict()

export function briefPeriods(raw: BriefInput, now = new Date()) {
  const input = inputSchema.parse(raw)
  const [year, month] = input.month.split('-').map(Number)
  const from = new Date(year, month - 1, 1)
  if (year < 2000 || from > now) throw new Error('Choose a month from 2000 through this month')
  const end = new Date(year, month, 1)
  const partial = end > now
  const previousFrom = new Date(year, month - 2, 1)
  const previousDays = new Date(year, month - 1, 0).getDate()
  // Compare the same local calendar day AND time. Clamp short preceding months at their end.
  const previousTo =
    !partial || now.getDate() > previousDays
      ? from
      : new Date(
          year,
          month - 2,
          now.getDate(),
          now.getHours(),
          now.getMinutes(),
          now.getSeconds(),
          now.getMilliseconds()
        )
  return {
    input,
    from: from.getTime(),
    to: Math.min(end.getTime(), now.getTime()),
    previousFrom: previousFrom.getTime(),
    previousTo: previousTo.getTime(),
    partial
  }
}

function money(cents: number, currency: string): string {
  return `${currency} ${(cents / 100).toFixed(2)}`
}
const sum = (rows: BriefTransaction[]) => rows.reduce((total, r) => total + r.amountCents, 0)
const monthIndex = (ms: number) => new Date(ms).getFullYear() * 12 + new Date(ms).getMonth()

/** Snapshot arithmetic and detection are deterministic. No provider receives raw bank records. */
export function buildBriefSnapshot(
  raw: BriefInput,
  now = new Date()
): {
  snapshot: BriefSnapshot
  evidence: BriefTransaction[]
} {
  const periods = briefPeriods(raw, now)
  const { input, from, to, previousFrom, previousTo } = periods
  const db = getDb()
  const accounts = db.all<{
    id: number
    name: string
    currency: string
    lastSyncedAt: number | null
    backfillDone: number
  }>(sql`
    SELECT id, name, currency, last_synced_at AS lastSyncedAt, backfill_done AS backfillDone FROM account
    WHERE ${input.scope.accountId ? sql`id = ${input.scope.accountId}` : sql`1 = 1`}
      AND ${input.scope.label ? sql`label = ${input.scope.label}` : sql`1 = 1`} ORDER BY id
  `)
  if (!accounts.length) throw new Error('No accounts match this scope. Sync an account first.')
  const start = new Date(from)
  start.setMonth(start.getMonth() - 6)
  const rows = db.all<BriefTransaction>(sql`
    SELECT t.id, t.account_id AS accountId, a.name AS account, t.counterparty_name AS name, t.amount_cents AS amountCents,
           t.currency, t.created_at AS createdAt, COALESCE(c.category, 'other') AS category
    FROM "transaction" t JOIN account a ON a.id = t.account_id
    LEFT JOIN counterparty c ON c.name = t.counterparty_name
    WHERE t.account_id IN (${sql.join(
      accounts.map((a) => sql`${a.id}`),
      sql`, `
    )})
      AND t.created_at >= ${start.getTime()} AND t.created_at < ${to}
      AND (t.counterparty_iban IS NULL OR t.counterparty_iban NOT IN (SELECT iban FROM account WHERE iban IS NOT NULL))
    ORDER BY t.created_at, t.id
  `)
  const current = rows.filter((r) => r.createdAt >= from)
  const previous = rows.filter((r) => r.createdAt >= previousFrom && r.createdAt < previousTo)
  const history = rows.filter((r) => r.createdAt < from)
  const facts: BriefFact[] = []
  const add = (
    kind: BriefFact['kind'],
    title: string,
    detail: string,
    evidence: BriefTransaction[]
  ) => {
    facts.push({
      id: `f${facts.length + 1}`,
      kind,
      title,
      detail,
      transactionIds: evidence.map((r) => r.id)
    })
  }
  const currencies = [...new Set([...current, ...previous].map((r) => r.currency))].sort()
  const totals = currencies.map((currency) => {
    const cur = current.filter((r) => r.currency === currency)
    const prev = previous.filter((r) => r.currency === currency)
    const incomeCents = sum(cur.filter((r) => r.amountCents > 0))
    const spendingCents = Math.abs(sum(cur.filter((r) => r.amountCents < 0)))
    const previousIncomeCents = sum(prev.filter((r) => r.amountCents > 0))
    const previousSpendingCents = Math.abs(sum(prev.filter((r) => r.amountCents < 0)))
    const netCents = incomeCents - spendingCents
    const previousNetCents = previousIncomeCents - previousSpendingCents
    add(
      'totals',
      `${currency} cash flow`,
      `Income ${money(incomeCents, currency)} (previous ${money(previousIncomeCents, currency)}); spending ${money(spendingCents, currency)} (previous ${money(previousSpendingCents, currency)}); net ${money(netCents, currency)} (previous ${money(previousNetCents, currency)}).`,
      [...cur, ...prev]
    )
    for (const kind of ['category', 'merchant'] as const) {
      const groups = new Map<string, { cur: BriefTransaction[]; prev: BriefTransaction[] }>()
      for (const [key, list] of [
        ['cur', cur],
        ['prev', prev]
      ] as const) {
        for (const r of list.filter((r) => r.amountCents < 0)) {
          const name = kind === 'category' ? r.category : r.name
          const group = groups.get(name) ?? { cur: [], prev: [] }
          group[key].push(r)
          groups.set(name, group)
        }
      }
      const changes = [...groups]
        .map(([name, g]) => ({ name, ...g, delta: -sum(g.cur) + sum(g.prev) }))
        .filter((g) => g.delta !== 0)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 4)
      for (const g of changes) {
        const label = kind === 'category' ? categoryLabel(g.name) : g.name
        add(
          kind,
          `${label}: spending ${g.delta > 0 ? 'up' : 'down'}`,
          `${money(-sum(g.cur), currency)} this period vs ${money(-sum(g.prev), currency)} previously; change ${money(g.delta, currency)}.`,
          [...g.cur, ...g.prev]
        )
      }
    }
    return {
      currency,
      incomeCents,
      spendingCents,
      netCents,
      previousIncomeCents,
      previousSpendingCents,
      previousNetCents
    }
  })
  // Group by account as well as merchant/currency: separate contracts must not look like a price rise.
  const groups = new Map<string, BriefTransaction[]>()
  for (const r of rows.filter((r) => r.amountCents < 0)) {
    const key = JSON.stringify([r.accountId, r.name, r.currency])
    const group = groups.get(key) ?? []
    group.push(r)
    groups.set(key, group)
  }
  let alerts = 0
  for (const group of groups.values()) {
    const cur = group.filter((r) => r.createdAt >= from)
    const prior = group.filter((r) => r.createdAt < from)
    const average = prior.length ? -sum(prior) / prior.length : 0
    for (const r of cur) {
      if (
        alerts < 8 &&
        ((prior.length >= 3 && -r.amountCents >= average * 3 && -r.amountCents >= 5000) ||
          (!prior.length && -r.amountCents >= 100000))
      ) {
        add(
          'unusual',
          `Large payment to ${r.name}`,
          `${money(-r.amountCents, r.currency)}${prior.length ? ` vs a historical average of ${money(Math.round(average), r.currency)}` : '; no payment before this month in the six-month lookback'}.`,
          [r, ...prior]
        )
        alerts++
      }
    }
    if (cur.length !== 1 || group.length < 3) continue
    const last = group.slice(-4)
    const gaps = last.slice(1).map((r, i) => (r.createdAt - last[i].createdAt) / 86400000)
    const monthly =
      gaps.every((gap) => gap >= 25 && gap <= 35) &&
      last.slice(1).every((r, i) => monthIndex(r.createdAt) - monthIndex(last[i].createdAt) === 1)
    if (!monthly) continue
    const baseline = last.slice(0, -1)
    const avg = -sum(baseline) / baseline.length
    const stable = baseline.every((r) => Math.abs(-r.amountCents - avg) <= Math.max(1, avg * 0.02))
    const latest = -cur[0].amountCents
    if (stable && last.length === 4 && latest >= avg * 1.05 && latest - avg >= 100 && alerts < 8) {
      add(
        'price',
        `Possible recurring price increase: ${cur[0].name}`,
        `Latest ${money(latest, cur[0].currency)} vs ${money(Math.round(avg), cur[0].currency)} for the preceding three monthly payments. This pattern does not confirm a subscription.`,
        last
      )
      alerts++
    } else if (
      stable &&
      group.length === 3 &&
      Math.abs(latest - avg) <= Math.max(1, avg * 0.02) &&
      alerts < 8
    ) {
      add(
        'recurring',
        `Newly detected monthly pattern: ${cur[0].name}`,
        `Three monthly payments around ${money(Math.round(avg), cur[0].currency)} in the available six-month lookback. This may be recurring; the contract start is unknown.`,
        last
      )
      alerts++
    }
  }
  const warnings = [
    'Based on synced transactions only; missing history can affect comparisons. Internal transfers are excluded. Currencies are not converted.'
  ]
  if (accounts.some((a) => !a.backfillDone))
    warnings.push('Historical sync is incomplete for at least one account.')
  if (accounts.some((a) => !a.lastSyncedAt || now.getTime() - a.lastSyncedAt > 86400000))
    warnings.push('At least one account has not synced in the last 24 hours.')
  if (!previous.length)
    warnings.push(
      'No transactions in the comparison period; zero does not confirm there was no activity.'
    )
  if (!history.length)
    warnings.push('No earlier history is available for recurring-payment checks.')
  const scopeLabel = input.scope.accountId
    ? accounts[0].name
    : input.scope.label
      ? `${input.scope.label === 'personal' ? 'Personal' : 'Business'} accounts`
      : 'All accounts'
  const used = new Set(facts.flatMap((f) => f.transactionIds))
  // Exclude the moving clock from the fingerprint; changes to data, sync coverage or local day matter.
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        version: 1,
        input,
        accounts,
        rows,
        facts,
        day: periods.partial ? now.toLocaleDateString('en-CA') : null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
      })
    )
    .digest('hex')
  return {
    snapshot: { ...periods, scopeLabel, warnings, totals, facts, fingerprint },
    evidence: rows.filter((r) => used.has(r.id))
  }
}
