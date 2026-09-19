import { deleteAllBriefs } from '../briefs'
import { eq, sql } from 'drizzle-orm'
import type { SyncProgress, SyncResult } from '../../shared/ipc'
import { getDb } from '../db'
import { account, syncRun, transaction } from '../db/schema'
import { getSetting } from '../settings'
import { listUsers, markSynced, request, type BunqUser, type Pagination } from './api'
import { parseBunqTimestamp, toCents } from './money'

type Amount = { currency: string; value: string }
type Alias = { type: string; value: string; name?: string }
type LabelAlias = { iban?: string | null; display_name?: string | null }

type RawAccount = {
  id: number
  created: string
  updated: string
  description: string
  currency: string
  balance: Amount
  status: string
  alias?: Alias[]
}

type RawPayment = {
  id: number
  created: string
  updated: string
  monetary_account_id: number
  amount: Amount
  description: string
  type: string
  sub_type?: string | null
  merchant_reference?: string | null
  alias?: LabelAlias
  counterparty_alias?: LabelAlias
  balance_after_mutation?: Amount | null
}

const PAGE_SIZE = 200

export type ProgressListener = (progress: SyncProgress) => void

let running = false
export function isSyncing(): boolean {
  return running
}

/**
 * bunq only separates business accounts into a company user for B.V.-style entities.
 * Sole proprietors keep them under the person user, so fall back to the account name
 * and the IBAN holder name. The user can always override the result.
 */
const BUSINESS_HINTS = [
  'business',
  'zakelijk',
  'bedrijf',
  'b.v.',
  ' bv',
  'v.o.f',
  ' vof',
  'holding',
  'ltd',
  'llc',
  'gmbh',
  'inc.',
  'company'
]

function looksLikeBusiness(raw: RawAccount): boolean {
  const ibanName = raw.alias?.find((alias) => alias.type === 'IBAN')?.name ?? ''
  const haystack = ` ${raw.description} ${ibanName} `.toLowerCase()
  return BUSINESS_HINTS.some((hint) => haystack.includes(hint))
}

function accountTypeFromKey(key: string): string {
  // "MonetaryAccountBank" → "bank", "MonetaryAccountExternalSavings" → "external_savings"
  return key
    .replace(/^MonetaryAccount/, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
}

async function syncAccounts(user: BunqUser): Promise<number[]> {
  const userId = user.id
  const db = getDb()
  const now = Date.now()
  const ids = new Set<number>()
  let oldest: number | undefined

  for (;;) {
    const query = new URLSearchParams({ count: String(PAGE_SIZE) })
    if (oldest !== undefined) query.set('older_id', String(oldest))
    const result = await request<Record<string, RawAccount>>(
      'GET',
      `/user/${userId}/monetary-account?${query.toString()}`
    )
    if (result.Response.length === 0) break
    let pageOldest = Infinity

    for (const item of result.Response) {
      const [key, raw] = Object.entries(item)[0] ?? []
      if (!key || !raw) continue
      pageOldest = Math.min(pageOldest, raw.id)
      const iban = raw.alias?.find((alias) => alias.type === 'IBAN')?.value ?? null
      const label = user.kind === 'company' || looksLikeBusiness(raw) ? 'business' : 'personal'
      const values = {
        userId,
        ownerKind: user.kind,
        type: accountTypeFromKey(key),
        name: raw.description,
        iban,
        currency: raw.currency,
        balanceCents: toCents(raw.balance.value),
        status: raw.status,
        updatedAt: now
      }
      db.insert(account)
        .values({ id: raw.id, ...values, label, createdAt: parseBunqTimestamp(raw.created) })
        .onConflictDoUpdate({
          target: account.id,
          set: {
            ...values,
            label: sql`CASE WHEN label_overridden = 1 THEN label ELSE ${label} END`
          }
        })
        .run()
      ids.add(raw.id)
    }
    if (!result.Pagination?.older_url) break
    if (!Number.isFinite(pageOldest) || (oldest !== undefined && pageOldest >= oldest))
      throw new Error('Account pagination did not advance')
    oldest = pageOldest
  }
  return [...ids]
}

function storePayments(accountId: number, payments: RawPayment[]): number {
  if (payments.length === 0) return 0
  const db = getDb()
  const now = Date.now()
  return db.transaction((tx) => {
    let inserted = 0
    for (const p of payments) {
      const result = tx
        .insert(transaction)
        .values({
          id: p.id,
          accountId,
          amountCents: toCents(p.amount.value),
          currency: p.amount.currency,
          balanceAfterCents: p.balance_after_mutation
            ? toCents(p.balance_after_mutation.value)
            : null,
          description: p.description ?? '',
          type: p.type,
          subType: p.sub_type ?? null,
          merchantReference: p.merchant_reference ?? null,
          counterpartyName: p.counterparty_alias?.display_name ?? '',
          counterpartyIban: p.counterparty_alias?.iban ?? null,
          ownIban: p.alias?.iban ?? null,
          createdAt: parseBunqTimestamp(p.created),
          updatedAt: now
        })
        .onConflictDoNothing()
        .run()
      inserted += result.changes
    }
    return inserted
  })
}

function backfillHorizonMs(): number | null {
  const months = Number(getSetting('bunq.backfillMonths') ?? '0')
  if (!months) return null
  const horizon = new Date()
  horizon.setMonth(horizon.getMonth() - months)
  return horizon.getTime()
}

async function fetchPage(
  userId: number,
  accountId: number,
  params: { older_id?: number; newer_id?: number }
): Promise<{ payments: RawPayment[]; pagination: Pagination | undefined }> {
  const query = new URLSearchParams({ count: String(PAGE_SIZE) })
  if (params.older_id) query.set('older_id', String(params.older_id))
  if (params.newer_id) query.set('newer_id', String(params.newer_id))
  const result = await request<{ Payment: RawPayment }>(
    'GET',
    `/user/${userId}/monetary-account/${accountId}/payment?${query.toString()}`
  )
  return {
    payments: result.Response.map((item) => item.Payment).filter(Boolean),
    pagination: result.Pagination
  }
}

async function syncAccountPayments(
  userId: number,
  accountId: number,
  onProgress: ProgressListener
): Promise<number> {
  const db = getDb()
  const row = db.select().from(account).where(eq(account.id, accountId)).get()
  if (!row) return 0
  let fetched = 0
  const report = (message: string): void =>
    onProgress({ phase: 'payments', accountId, accountName: row.name, fetched, message })

  let newest = row.newestPaymentId
  let oldest = row.oldestPaymentId
  let backfillDone = row.backfillDone

  // 1. Newer than what we have (or the very first page when we have nothing).
  let cursor: number | null | undefined = newest
  for (;;) {
    report(cursor ? 'Fetching new transactions' : 'Fetching latest transactions')
    const { payments, pagination } = await fetchPage(
      userId,
      accountId,
      cursor ? { newer_id: cursor } : {}
    )
    if (payments.length === 0) {
      if (newest === null) backfillDone = true
      break
    }
    fetched += storePayments(accountId, payments)
    const ids = payments.map((p) => p.id)
    newest = Math.max(newest ?? 0, ...ids)
    oldest = oldest === null ? Math.min(...ids) : Math.min(oldest, ...ids)
    // An account that was empty on an earlier sync may now need a backfill.
    if (!cursor) backfillDone = !pagination?.older_url
    db.update(account)
      .set({ newestPaymentId: newest, oldestPaymentId: oldest, backfillDone })
      .where(eq(account.id, accountId))
      .run()
    if (!cursor) {
      // First page ever: older pages come from the backfill loop below.
      break
    }
    if (!pagination?.newer_url) break
    if (newest <= cursor) throw new Error('Payment pagination did not advance')
    cursor = newest
  }

  // 2. Backfill older history until bunq runs out or we pass the horizon.
  const horizon = backfillHorizonMs()
  while (!backfillDone && oldest !== null) {
    report('Backfilling history')
    const { payments, pagination } = await fetchPage(userId, accountId, { older_id: oldest })
    if (payments.length === 0) {
      backfillDone = true
      break
    }
    fetched += storePayments(accountId, payments)
    const pageOldest = Math.min(...payments.map((p) => p.id))
    if (pagination?.older_url && pageOldest >= oldest)
      throw new Error('Payment pagination did not advance')
    oldest = Math.min(oldest, pageOldest)
    const reachedHorizon =
      horizon !== null && payments.some((p) => parseBunqTimestamp(p.created) < horizon)
    if (!pagination?.older_url || reachedHorizon) backfillDone = true
    db.update(account)
      .set({ oldestPaymentId: oldest, backfillDone })
      .where(eq(account.id, accountId))
      .run()
  }

  db.update(account)
    .set({ backfillDone, lastSyncedAt: Date.now() })
    .where(eq(account.id, accountId))
    .run()
  return fetched
}

/** Sync rows left in `running` by a crash or force-quit. Called once at startup. */
export function failInterruptedSyncs(): void {
  getDb()
    .update(syncRun)
    .set({ status: 'failed', finishedAt: Date.now(), error: 'Interrupted by app exit' })
    .where(eq(syncRun.status, 'running'))
    .run()
}

export async function runSync(onProgress: ProgressListener): Promise<SyncResult> {
  if (running) throw new Error('A sync is already running')
  const db = getDb()
  const run = db
    .insert(syncRun)
    .values({ startedAt: Date.now(), status: 'running' })
    .returning()
    .get()

  running = true
  try {
    onProgress({ phase: 'accounts', message: 'Loading accounts' })
    const users = await listUsers()
    const owned: { userId: number; accountId: number }[] = []
    for (const user of users) {
      for (const accountId of await syncAccounts(user)) owned.push({ userId: user.id, accountId })
    }

    let transactionsSynced = 0
    for (const { userId, accountId } of owned) {
      transactionsSynced += await syncAccountPayments(userId, accountId, onProgress)
    }
    const accountIds = owned

    markSynced()
    db.update(syncRun)
      .set({
        finishedAt: Date.now(),
        status: 'completed',
        accountsSynced: accountIds.length,
        transactionsSynced
      })
      .where(eq(syncRun.id, run.id))
      .run()
    const result = { accountsSynced: accountIds.length, transactionsSynced }
    onProgress({ phase: 'done', ...result })
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    db.update(syncRun)
      .set({ finishedAt: Date.now(), status: 'failed', error: message })
      .where(eq(syncRun.id, run.id))
      .run()
    onProgress({ phase: 'error', message })
    throw error
  } finally {
    running = false
  }
}

export function wipeFinancialData(): void {
  deleteAllBriefs()
  const db = getDb()
  db.run(sql`DELETE FROM category_budget`)
  db.delete(transaction).run()
  db.delete(account).run()
  db.delete(syncRun).run()
  db.run(sql`VACUUM`)
}
