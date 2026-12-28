import { useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import type { TransactionQuery, TransactionRow } from '@shared/ipc'

export const PAGE = 60

type Query = Omit<TransactionQuery, 'limit' | 'offset'>

/** Offset-paged transactions accumulated into one list, so the ledger grows instead of flipping. */
export function useTransactions(query: Query, enabled = true) {
  const result = useInfiniteQuery({
    enabled,
    queryKey: ['transactions', 'ledger', query],
    queryFn: ({ pageParam }) =>
      window.openbunq.transactions.list({ ...query, limit: PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0)
      return loaded < last.total && last.rows.length > 0 ? loaded : undefined
    }
  })

  const rows = useMemo<TransactionRow[]>(
    () => result.data?.pages.flatMap((p) => p.rows) ?? [],
    [result.data]
  )
  const total = result.data?.pages.at(-1)?.total ?? 0

  return { ...result, rows, total, totals: result.data?.pages.at(-1)?.totals }
}
