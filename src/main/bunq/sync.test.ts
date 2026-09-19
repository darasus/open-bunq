import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncProgress } from '../../shared/ipc'
import { resetDb, seedAccount, seedTransaction, teardownDb } from '../__tests__/helpers'
import { getDb } from '../db'
import { account, bunqContext, syncRun, transaction } from '../db/schema'
import { getContext, listUsers, request, type BunqResponse } from './api'
import { failInterruptedSyncs, isSyncing, runSync } from './sync'

// Replace only the remote boundary; all writes, cursors and sync audit rows use SQLite.
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  listUsers: vi.fn(),
  request: vi.fn()
}))

const accountsPath = (userId = 1, older?: number): string =>
  `/user/${userId}/monetary-account?count=200${older === undefined ? '' : `&older_id=${older}`}`
const paymentsPath = (accountId = 10, cursor = '', userId = 1): string =>
  `/user/${userId}/monetary-account/${accountId}/payment?count=200${cursor ? `&${cursor}` : ''}`

function rawAccount(id = 10, description = 'Everyday', balance = '123.45') {
  return {
    MonetaryAccountBank: {
      id,
      created: '2026-01-01 12:00:00.000000',
      updated: '2026-09-01 12:00:00.000000',
      description,
      currency: 'EUR',
      balance: { currency: 'EUR', value: balance },
      status: 'ACTIVE',
      alias: [{ type: 'IBAN', value: `NL00BUNQ${id}`, name: 'Test Person' }]
    }
  }
}

function payment(id: number, amount = '-10.00', accountId = 10) {
  return {
    Payment: {
      id,
      created: '2026-09-01 12:00:00.000000',
      updated: '2026-09-01 12:00:00.000000',
      monetary_account_id: accountId,
      amount: { currency: 'EUR', value: amount },
      description: `Payment ${id}`,
      type: 'BUNQ',
      counterparty_alias: { display_name: 'Shop', iban: 'NL00OTHER' },
      alias: { iban: `NL00BUNQ${accountId}` },
      balance_after_mutation: { currency: 'EUR', value: '123.45' }
    }
  }
}

function page(
  rows: Record<string, unknown>[],
  older: string | null = null,
  newer: string | null = null
): BunqResponse {
  return {
    Response: rows,
    Pagination: { older_url: older, newer_url: newer, future_url: null }
  }
}

function reply(path: string, response: BunqResponse | Error): void {
  vi.mocked(request).mockImplementationOnce(async (method, requestedPath) => {
    expect(method).toBe('GET')
    expect(requestedPath).toBe(path)
    if (response instanceof Error) throw response
    return response
  })
}

function storedAccount(id = 10) {
  return getDb().select().from(account).where(eq(account.id, id)).get()
}

function storedPayments() {
  return getDb().select().from(transaction).orderBy(transaction.id).all()
}

function runs() {
  return getDb().select().from(syncRun).orderBy(syncRun.id).all()
}

beforeEach(() => {
  resetDb()
  vi.mocked(request).mockReset().mockRejectedValue(new Error('Unexpected bunq request'))
  vi.mocked(listUsers)
    .mockReset()
    .mockResolvedValue([{ id: 1, kind: 'person' }])
  getDb().insert(bunqContext).values({ id: 1, environment: 'sandbox' }).run()
})
afterAll(() => teardownDb())

describe('runSync', () => {
  it('loads more than 200 accounts across pages and users without syncing overlaps twice', async () => {
    vi.mocked(listUsers).mockResolvedValue([
      { id: 1, kind: 'person' },
      { id: 2, kind: 'company' }
    ])
    const firstPage = Array.from({ length: 200 }, (_, index) => rawAccount(300 - index))
    reply(accountsPath(), page(firstPage, '/v1' + accountsPath(1, 101)))
    reply(accountsPath(1, 101), page([rawAccount(101), rawAccount(100)]))
    reply(accountsPath(2), page([rawAccount(400, 'Company')]))
    for (let id = 300; id >= 100; id--) reply(paymentsPath(id), page([]))
    reply(paymentsPath(400, '', 2), page([]))

    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 202, transactionsSynced: 0 })
    expect(getDb().select().from(account).all()).toHaveLength(202)
    expect(storedAccount(100)).toMatchObject({ userId: 1, backfillDone: true })
    expect(storedAccount(400)).toMatchObject({ userId: 2, label: 'business', ownerKind: 'company' })
    expect(request).toHaveBeenCalledTimes(205)
  })

  it('backfills every payment page and records accurate cursors, amounts and completion', async () => {
    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(5), payment(4)], '/v1' + paymentsPath(10, 'older_id=4')))
    reply(
      paymentsPath(10, 'older_id=4'),
      page([payment(4), payment(3), payment(2)], '/v1' + paymentsPath(10, 'older_id=2'))
    )
    reply(paymentsPath(10, 'older_id=2'), page([payment(1, '100.50')]))
    const progress: SyncProgress[] = []

    expect(await runSync((event) => progress.push(event))).toEqual({
      accountsSynced: 1,
      transactionsSynced: 5
    })
    expect(storedPayments().map((row) => row.id)).toEqual([1, 2, 3, 4, 5])
    expect(storedPayments()[0]).toMatchObject({
      accountId: 10,
      amountCents: 10050,
      balanceAfterCents: 12345,
      counterpartyName: 'Shop',
      counterpartyIban: 'NL00OTHER',
      ownIban: 'NL00BUNQ10',
      createdAt: Date.UTC(2026, 8, 1, 12)
    })
    expect(storedAccount()).toMatchObject({
      newestPaymentId: 5,
      oldestPaymentId: 1,
      backfillDone: true,
      lastSyncedAt: expect.any(Number)
    })
    expect(runs()[0]).toMatchObject({
      status: 'completed',
      accountsSynced: 1,
      transactionsSynced: 5,
      finishedAt: expect.any(Number),
      error: null
    })
    expect(getContext()?.lastSyncedAt).toEqual(expect.any(Number))
    expect(progress.at(-1)).toEqual({ phase: 'done', accountsSynced: 1, transactionsSynced: 5 })
    expect(isSyncing()).toBe(false)
  })

  it('fetches multiple incremental pages and counts only newly inserted payments', async () => {
    seedAccount({ id: 10, newestPaymentId: 3, oldestPaymentId: 1, backfillDone: true })
    for (const id of [1, 2, 3])
      seedTransaction({ id, accountId: 10, amountCents: -1000, createdAt: Date.now() })
    reply(accountsPath(), page([rawAccount()]))
    reply(
      paymentsPath(10, 'newer_id=3'),
      page([payment(3), payment(4), payment(5)], null, '/v1' + paymentsPath(10, 'newer_id=5'))
    )
    reply(paymentsPath(10, 'newer_id=5'), page([payment(5), payment(6), payment(6)]))

    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 1, transactionsSynced: 3 })
    expect(storedPayments().map((row) => row.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(storedAccount()).toMatchObject({ newestPaymentId: 6, oldestPaymentId: 1 })
    expect(runs()[0].transactionsSynced).toBe(3)
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('keeps manual labels and financial totals stable across repeated syncs', async () => {
    seedAccount({ id: 10, label: 'business', labelOverridden: true })
    seedAccount({ id: 11, label: 'personal', labelOverridden: true })
    for (const incremental of [false, true]) {
      reply(accountsPath(), page([rawAccount(10), rawAccount(11, 'Business', '50.00')]))
      reply(paymentsPath(10, incremental ? 'newer_id=1' : ''), page([payment(1, '100.00')]))
      reply(paymentsPath(11, incremental ? 'newer_id=2' : ''), page([payment(2, '-25.50', 11)]))
    }

    await runSync(vi.fn())
    const before = storedPayments()
    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 2, transactionsSynced: 0 })
    expect(storedPayments()).toEqual(before)
    expect(storedPayments().reduce((sum, row) => sum + row.amountCents, 0)).toBe(7450)
    expect(storedAccount()).toMatchObject({
      label: 'business',
      labelOverridden: true,
      balanceCents: 12345
    })
    expect(storedAccount(11)).toMatchObject({
      label: 'personal',
      labelOverridden: true,
      balanceCents: 5000
    })
    expect(runs().map((run) => run.transactionsSynced)).toEqual([2, 0])
  })

  it('resumes a failed backfill from its saved cursor while still fetching new payments', async () => {
    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(5), payment(4)], '/v1' + paymentsPath(10, 'older_id=4')))
    reply(
      paymentsPath(10, 'older_id=4'),
      page([payment(3)], '/v1' + paymentsPath(10, 'older_id=3'))
    )
    reply(paymentsPath(10, 'older_id=3'), new Error('Connection lost'))
    const progress = vi.fn()

    await expect(runSync(progress)).rejects.toThrow('Connection lost')
    expect(storedAccount()).toMatchObject({
      newestPaymentId: 5,
      oldestPaymentId: 3,
      backfillDone: false,
      lastSyncedAt: null
    })
    expect(runs()[0]).toMatchObject({
      status: 'failed',
      error: 'Connection lost',
      finishedAt: expect.any(Number)
    })
    expect(getContext()?.lastSyncedAt).toBeNull()
    expect(progress).toHaveBeenLastCalledWith({ phase: 'error', message: 'Connection lost' })
    expect(isSyncing()).toBe(false)

    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(10, 'newer_id=5'), page([payment(6)]))
    reply(paymentsPath(10, 'older_id=3'), page([payment(2), payment(1)]))
    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 1, transactionsSynced: 3 })
    expect(storedPayments().map((row) => row.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(storedAccount()).toMatchObject({
      newestPaymentId: 6,
      oldestPaymentId: 1,
      backfillDone: true
    })
    expect(runs().map((run) => run.status)).toEqual(['failed', 'completed'])
  })

  it('retries a failed incremental page from the last successfully stored page', async () => {
    seedAccount({ id: 10, newestPaymentId: 1, oldestPaymentId: 1, backfillDone: true })
    seedTransaction({ id: 1, accountId: 10, amountCents: -1000, createdAt: Date.now() })
    reply(accountsPath(), page([rawAccount()]))
    reply(
      paymentsPath(10, 'newer_id=1'),
      page([payment(2)], null, '/v1' + paymentsPath(10, 'newer_id=2'))
    )
    reply(paymentsPath(10, 'newer_id=2'), new Error('Offline'))
    await expect(runSync(vi.fn())).rejects.toThrow('Offline')
    expect(storedAccount()?.newestPaymentId).toBe(2)

    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(10, 'newer_id=2'), page([payment(3)]))
    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 1, transactionsSynced: 1 })
    expect(storedPayments().map((row) => row.id)).toEqual([1, 2, 3])
  })

  it('rolls back a malformed payment page without advancing its cursor', async () => {
    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(2), payment(1, 'invalid')]))

    await expect(runSync(vi.fn())).rejects.toThrow('Cannot parse amount')
    expect(storedPayments()).toEqual([])
    expect(storedAccount()).toMatchObject({ newestPaymentId: null, oldestPaymentId: null })
    expect(isSyncing()).toBe(false)

    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(2), payment(1)]))
    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 1, transactionsSynced: 2 })
  })

  it('finishes an empty account and backfills its first payments on a later sync', async () => {
    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([]))
    await runSync(vi.fn())
    expect(storedAccount()).toMatchObject({ backfillDone: true, newestPaymentId: null })

    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(2)], '/v1' + paymentsPath(10, 'older_id=2')))
    reply(paymentsPath(10, 'older_id=2'), new Error('Offline'))
    await expect(runSync(vi.fn())).rejects.toThrow('Offline')
    expect(storedAccount()).toMatchObject({ backfillDone: false, newestPaymentId: 2 })

    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(10, 'newer_id=2'), page([]))
    reply(paymentsPath(10, 'older_id=2'), page([payment(1)]))
    expect(await runSync(vi.fn())).toEqual({ accountsSynced: 1, transactionsSynced: 1 })
    expect(storedPayments().map((row) => row.id)).toEqual([1, 2])
  })

  it('marks backfill complete when an older page is empty', async () => {
    reply(accountsPath(), page([rawAccount()]))
    reply(paymentsPath(), page([payment(1)], '/v1' + paymentsPath(10, 'older_id=1')))
    reply(paymentsPath(10, 'older_id=1'), page([]))
    await runSync(vi.fn())
    expect(storedAccount()?.backfillDone).toBe(true)
  })

  it.each(['accounts', 'older payments', 'newer payments'])(
    'fails when %s pagination stalls',
    async (kind) => {
      if (kind === 'newer payments') {
        seedAccount({ id: 10, newestPaymentId: 1, oldestPaymentId: 1, backfillDone: true })
        seedTransaction({ id: 1, accountId: 10, amountCents: -1000, createdAt: Date.now() })
      }
      reply(
        accountsPath(),
        page([rawAccount()], kind === 'accounts' ? '/v1' + accountsPath(1, 10) : null)
      )
      if (kind === 'accounts') {
        reply(accountsPath(1, 10), page([rawAccount()], '/v1' + accountsPath(1, 10)))
      } else if (kind === 'older payments') {
        reply(paymentsPath(), page([payment(1)], '/v1' + paymentsPath(10, 'older_id=1')))
        reply(
          paymentsPath(10, 'older_id=1'),
          page([payment(1)], '/v1' + paymentsPath(10, 'older_id=1'))
        )
      } else {
        reply(
          paymentsPath(10, 'newer_id=1'),
          page([payment(1)], null, '/v1' + paymentsPath(10, 'newer_id=1'))
        )
      }

      await expect(runSync(vi.fn())).rejects.toThrow('pagination did not advance')
      expect(runs()[0].status).toBe('failed')
      expect(getContext()?.lastSyncedAt).toBeNull()
      expect(isSyncing()).toBe(false)
    }
  )

  it('rejects concurrent syncs without creating a second audit row', async () => {
    let release!: () => void
    vi.mocked(listUsers).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return []
    })
    const pending = runSync(vi.fn())
    try {
      expect(isSyncing()).toBe(true)
      await expect(runSync(vi.fn())).rejects.toThrow('A sync is already running')
      expect(runs()).toHaveLength(1)
    } finally {
      release()
      await pending
    }
    expect(isSyncing()).toBe(false)
  })

  it('allows another sync after initialization fails', async () => {
    getDb().run(sql`CREATE TRIGGER reject_sync BEFORE INSERT ON sync_run
      BEGIN SELECT RAISE(FAIL, 'Cannot start sync'); END`)
    try {
      await expect(runSync(vi.fn())).rejects.toThrow()
      expect(isSyncing()).toBe(false)
    } finally {
      getDb().run(sql`DROP TRIGGER reject_sync`)
    }
    vi.mocked(listUsers).mockResolvedValue([])
    await expect(runSync(vi.fn())).resolves.toEqual({ accountsSynced: 0, transactionsSynced: 0 })
  })
})

describe('failInterruptedSyncs', () => {
  it('fails only abandoned runs without discarding saved data or cursors', () => {
    seedAccount({ id: 10, newestPaymentId: 2, oldestPaymentId: 1 })
    seedTransaction({ id: 1, accountId: 10, amountCents: -1000, createdAt: Date.now() })
    getDb()
      .insert(syncRun)
      .values([
        {
          startedAt: 100,
          status: 'completed',
          finishedAt: 200,
          accountsSynced: 1,
          transactionsSynced: 2
        },
        { startedAt: 300, status: 'failed', finishedAt: 400, error: 'Previous error' },
        { startedAt: 500, status: 'running' }
      ])
      .run()
    const before = runs()

    failInterruptedSyncs()
    expect(runs().slice(0, 2)).toEqual(before.slice(0, 2))
    expect(runs()[2]).toMatchObject({
      status: 'failed',
      error: 'Interrupted by app exit',
      finishedAt: expect.any(Number)
    })
    expect(storedAccount()).toMatchObject({
      newestPaymentId: 2,
      oldestPaymentId: 1,
      backfillDone: false
    })
    expect(storedPayments()).toHaveLength(1)
  })
})
