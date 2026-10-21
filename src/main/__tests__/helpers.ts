import { sql } from 'drizzle-orm'
import { closeDb, getDb } from '../db'
import { account, transaction } from '../db/schema'
import { closeReadonlyDb } from '../ai/readonly-sql'
import { deleteAllSecrets } from '../keychain'

export const DAY = 86_400_000

/** Wipes every table so each test starts from an empty, migrated database. */
export function resetDb(): void {
  closeReadonlyDb()
  const db = getDb()
  db.run(sql`DELETE FROM financial_brief`)
  db.run(sql`DELETE FROM "transaction"`)
  db.run(sql`DELETE FROM account`)
  db.run(sql`DELETE FROM counterparty`)
  db.run(sql`DELETE FROM category_rule`)
  db.run(sql`DELETE FROM setting`)
  db.run(sql`DELETE FROM bunq_context`)
  db.run(sql`DELETE FROM chat`)
  db.run(sql`DELETE FROM sync_run`)
  deleteAllSecrets()
}

export function teardownDb(): void {
  closeReadonlyDb()
  closeDb()
}

export type AccountSeed = Partial<typeof account.$inferInsert> & { id: number }

export function seedAccount(seed: AccountSeed): void {
  const now = Date.now()
  getDb()
    .insert(account)
    .values({
      userId: 1,
      type: 'bank',
      name: `Account ${seed.id}`,
      iban: `NL00BUNQ${String(seed.id).padStart(10, '0')}`,
      currency: 'EUR',
      balanceCents: 0,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      ...seed
    })
    .run()
}

let nextTransactionId = 1

export type TransactionSeed = Partial<typeof transaction.$inferInsert> & {
  accountId: number
  amountCents: number
  createdAt: number
}

export function seedTransaction(seed: TransactionSeed): number {
  const id = seed.id ?? nextTransactionId++
  getDb()
    .insert(transaction)
    .values({
      id,
      currency: 'EUR',
      description: '',
      type: 'BUNQ',
      counterpartyName: 'Someone',
      updatedAt: seed.createdAt,
      ...seed
    })
    .run()
  return id
}

/** Midnight local time, `daysAgo` days before now. */
export function daysAgo(days: number, hour = 12): number {
  const d = new Date()
  d.setHours(hour, 0, 0, 0)
  d.setDate(d.getDate() - days)
  return d.getTime()
}
