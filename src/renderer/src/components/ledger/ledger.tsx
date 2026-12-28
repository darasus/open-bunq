import { useEffect, useMemo, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import type { AccountRow, TransactionPage, TransactionRow as Tx } from '@shared/ipc'
import type { LedgerFilters } from '@/components/ledger/filters'
import { TransactionRow, gridCols } from '@/components/ledger/transaction-row'
import { LedgerToolbar } from './toolbar'
import { Button } from '@/components/ui/button'
import { dayKey, dayLabel } from '@/lib/dates'
import { errorMessage, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

type Group = { key: string; label: string; net: number; rows: Tx[] }

function groupByDay(rows: Tx[]): Group[] {
  const groups: Group[] = []
  for (const tx of rows) {
    const key = dayKey(tx.createdAt)
    let g = groups.at(-1)
    if (!g || g.key !== key) {
      g = { key, label: dayLabel(tx.createdAt), net: 0, rows: [] }
      groups.push(g)
    }
    g.rows.push(tx)
    if (!tx.internal) g.net += tx.amountCents
  }
  return groups
}

/**
 * The primary surface of the app: every transaction, grouped by day, filtered inline.
 * Rows are dense and keyboard-navigable; the selected row opens the detail panel.
 */
export function Ledger({
  rows,
  total,
  totals,
  error,
  onRetry,
  accounts,
  showAccount,
  currency,
  filters,
  onFilters,
  selectedId,
  onSelect,
  syncing,
  loading,
  fetchingMore,
  hasMore,
  onMore
}: {
  rows: Tx[]
  total: number
  totals: TransactionPage['totals']
  error: Error | null
  onRetry: () => void
  accounts: AccountRow[]
  showAccount: boolean
  currency: string
  filters: LedgerFilters
  onFilters: (next: LedgerFilters) => void
  selectedId?: number
  onSelect: (tx: Tx) => void
  syncing: boolean
  loading: boolean
  fetchingMore: boolean
  hasMore: boolean
  onMore: () => void
}): React.JSX.Element {
  const groups = useMemo(() => groupByDay(rows), [rows])
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name] as const)),
    [accounts]
  )
  const sentinel = useRef<HTMLDivElement>(null)

  // Load the next page as the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasMore || error) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !fetchingMore) onMore()
      },
      { rootMargin: '400px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, fetchingMore, onMore, error])

  const net = totals ? totals.incomeCents - totals.spendingCents : 0
  return (
    <section className="min-w-0 animate-fade-in">
      <LedgerToolbar filters={filters} onChange={onFilters} />
      {error && (
        <div role="alert" className="my-4 flex items-center gap-3 text-xs text-destructive">
          {errorMessage(error)}{' '}
          <Button variant="outline" size="xs" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}
      <div
        className="my-4 grid min-h-12 grid-cols-2 items-center gap-x-4 gap-y-2 border-b pb-4 @min-[540px]:flex @min-[640px]:gap-x-6"
        aria-live="polite"
      >
        {!loading && !error && (
          <>
            <div className="mr-auto">
              <div className="eyebrow">Transactions</div>
              <div className="num mt-1 text-base font-semibold @min-[540px]:text-lg">
                {total.toLocaleString('nl-NL')}
              </div>
            </div>
            {totals && filters.flow !== 'transfers' && (
              <>
                <div>
                  <div className="eyebrow">Income</div>
                  <div className="num mt-1 text-base font-semibold @min-[540px]:text-lg text-positive">
                    {formatMoney(totals.incomeCents, currency)}
                  </div>
                </div>
                <div>
                  <div className="eyebrow">Spending</div>
                  <div className="num mt-1 text-base font-semibold @min-[540px]:text-lg">
                    {formatMoney(totals.spendingCents, currency)}
                  </div>
                </div>
                <div>
                  <div className="eyebrow">Net</div>
                  <div
                    className={cn(
                      'num mt-1 text-base font-semibold @min-[540px]:text-lg',
                      net < 0 && 'text-negative'
                    )}
                  >
                    {formatMoney(net, currency)}
                  </div>
                </div>
              </>
            )}
            {filters.flow === 'transfers' && (
              <span className="col-span-2 text-xs text-muted-foreground">
                Own transfers are excluded from income and spending.
              </span>
            )}
          </>
        )}
      </div>
      <div className={cn('eyebrow grid h-7 items-center text-[10.5px]', gridCols(showAccount))}>
        <span className="hidden @min-[430px]:block">Time</span>
        <span>Counterparty</span>
        <span className="hidden @min-[660px]:block">Description</span>
        <span className="hidden @min-[510px]:block">Category</span>
        {showAccount && <span className="hidden @min-[820px]:block">Account</span>}
        <span className="text-right">Amount</span>
      </div>

      {loading ? (
        <div className="space-y-px pt-1">
          {Array.from({ length: 8 }, (_, i) => (
            <div
              key={i}
              className="h-9 animate-pulse rounded bg-accent/30"
              style={{ opacity: 1 - i * 0.1 }}
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        error ? null : (
          <div className="py-16 text-center">
            <div className="text-sm font-medium">
              {syncing ? 'Syncing transactions' : 'No transactions match'}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {syncing
                ? 'New payments will appear here as they land.'
                : 'Try another search, payment type, category or period.'}
            </p>
          </div>
        )
      ) : (
        <div role="table" className="-mx-3">
          {groups.map((g, index) => (
            <div key={g.key} role="rowgroup">
              <div className="sticky top-0 z-10 flex h-8 items-center justify-between border-b border-border/60 bg-background/95 px-3 backdrop-blur-sm">
                <span className="text-xs font-medium text-foreground/80">{g.label}</span>
                <span
                  className={cn(
                    'num text-[11px] text-muted-foreground',
                    g.net > 0 && 'text-positive/80'
                  )}
                >
                  {hasMore && index === groups.length - 1 ? (
                    '…'
                  ) : filters.flow === 'transfers' ? null : (
                    <>
                      {g.net > 0 ? '+' : ''}
                      {formatMoney(g.net, currency)}
                    </>
                  )}
                </span>
              </div>
              {g.rows.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  accountName={accountNames.get(tx.accountId)}
                  showAccount={showAccount}
                  selected={tx.id === selectedId}
                  onSelect={() => onSelect(tx)}
                />
              ))}
            </div>
          ))}
          <div
            ref={sentinel}
            className="flex h-12 items-center justify-center text-xs text-muted-foreground"
          >
            {error ? null : fetchingMore ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : hasMore ? (
              <Button variant="ghost" size="xs" onClick={onMore} className="text-muted-foreground">
                Load older
              </Button>
            ) : (
              <span className="num">
                {rows.length.toLocaleString('nl-NL')} of {total.toLocaleString('nl-NL')}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
