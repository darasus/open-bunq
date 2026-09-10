import { desc, eq, sql } from 'drizzle-orm'
import type { AccountRow, TransactionQuery, TransactionRow } from '../shared/ipc'
import { getDb } from './db'
import { account, transaction } from './db/schema'

export function listAccounts(): AccountRow[] {
  return getDb()
    .select({
      id: account.id,
      type: account.type,
      name: account.name,
      iban: account.iban,
      currency: account.currency,
      balanceCents: account.balanceCents,
      status: account.status,
      backfillDone: account.backfillDone,
      lastSyncedAt: account.lastSyncedAt
    })
    .from(account)
    .orderBy(account.type, account.name)
    .all()
}

export function listTransactions(query: TransactionQuery): {
  rows: TransactionRow[]
  total: number
} {
  const db = getDb()
  const where = query.accountId ? eq(transaction.accountId, query.accountId) : undefined
  const limit = Math.min(Math.max(query.limit, 1), 500)

  const rows = db
    .select({
      id: transaction.id,
      accountId: transaction.accountId,
      amountCents: transaction.amountCents,
      currency: transaction.currency,
      balanceAfterCents: transaction.balanceAfterCents,
      description: transaction.description,
      type: transaction.type,
      subType: transaction.subType,
      counterpartyName: transaction.counterpartyName,
      counterpartyIban: transaction.counterpartyIban,
      createdAt: transaction.createdAt
    })
    .from(transaction)
    .where(where)
    .orderBy(desc(transaction.createdAt), desc(transaction.id))
    .limit(limit)
    .offset(Math.max(query.offset, 0))
    .all()

  const total =
    db
      .select({ count: sql<number>`count(*)` })
      .from(transaction)
      .where(where)
      .get()?.count ?? 0
  return { rows, total }
}
