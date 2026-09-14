import { useEffect, useMemo, useRef } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import type { AccountRow, TransactionRow as Tx } from '@shared/ipc'
import { CATEGORIES, categoryLabel } from '@shared/categories'
import { PERIODS, type LedgerFilters } from '@/components/ledger/filters'
import { TransactionRow, gridCols } from '@/components/ledger/transaction-row'
import { Segmented } from '@/components/segmented'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { dayKey, dayLabel } from '@/lib/dates'
import { formatMoney } from '@/lib/format'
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
    if (!el || !hasMore) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !fetchingMore) onMore()
      },
      { rootMargin: '400px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, fetchingMore, onMore])

  const hasFilter = filters.search || filters.category

  return (
    <section className="animate-fade-up [animation-delay:120ms]">
      <div className="flex h-10 items-center gap-3 border-b border-border/60">
        <h2 className="text-[13px] font-medium tracking-tight">Transactions</h2>
        <span className="num text-xs text-muted-foreground">
          {loading ? '' : `${total.toLocaleString('nl-NL')}`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <label className="group flex h-7 w-60 items-center gap-2 rounded-md border border-transparent px-2 text-xs transition-colors focus-within:border-input focus-within:bg-input/20 hover:bg-accent/60">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              id="ledger-search"
              value={filters.search}
              onChange={(e) => onFilters({ ...filters, search: e.target.value })}
              placeholder="Filter transactions"
              className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground/70"
              spellCheck={false}
            />
            {filters.search ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => onFilters({ ...filters, search: '' })}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <Kbd className="h-4 min-w-4 bg-transparent px-0 text-[10px] text-muted-foreground/50 group-focus-within:hidden">
                /
              </Kbd>
            )}
          </label>
          <Select
            value={filters.category ?? 'all'}
            onValueChange={(value) =>
              onFilters({ ...filters, category: value === 'all' ? undefined : value })
            }
          >
            <SelectTrigger
              size="sm"
              aria-label="Filter by category"
              className={cn(
                'h-7 gap-1.5 border-transparent bg-transparent px-2 text-xs shadow-none hover:bg-accent/60 dark:bg-transparent dark:hover:bg-accent/60',
                filters.category && 'text-foreground'
              )}
            >
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">All categories</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Segmented
            value={filters.period}
            onChange={(period) => onFilters({ ...filters, period })}
            options={PERIODS}
            aria-label="Period"
          />
        </div>
      </div>

      {hasFilter ? (
        <div className="flex h-8 items-center gap-2 border-b border-border/60 text-xs text-muted-foreground">
          <span>Showing</span>
          {filters.category ? (
            <Chip
              label={categoryLabel(filters.category)}
              onClear={() => onFilters({ ...filters, category: undefined })}
            />
          ) : null}
          {filters.search ? (
            <Chip
              label={`“${filters.search}”`}
              onClear={() => onFilters({ ...filters, search: '' })}
            />
          ) : null}
          <button
            type="button"
            className="ml-auto text-muted-foreground hover:text-foreground"
            onClick={() => onFilters({ ...filters, search: '', category: undefined })}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div
        className={cn(
          'eyebrow grid h-8 items-center px-5 text-[10.5px] text-muted-foreground/70',
          gridCols(showAccount)
        )}
        role="row"
      >
        <span>Time</span>
        <span>Counterparty</span>
        <span>Description</span>
        <span>Category</span>
        {showAccount ? <span>Account</span> : null}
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
        <div className="py-16 text-center">
          <div className="text-sm font-medium">
            {syncing ? 'Syncing transactions' : 'No transactions match'}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {syncing
              ? 'New payments will appear here as they land.'
              : 'Try another search, category, or period.'}
          </p>
        </div>
      ) : (
        <div role="table" className="-mx-5">
          {groups.map((g) => (
            <div key={g.key} role="rowgroup">
              <div className="sticky top-0 z-10 flex h-8 items-center justify-between border-b border-border/60 bg-background/95 px-5 backdrop-blur-sm">
                <span className="text-xs font-medium text-foreground/80">{g.label}</span>
                <span
                  className={cn(
                    'num text-[11px] text-muted-foreground',
                    g.net > 0 && 'text-positive/80'
                  )}
                >
                  {g.net > 0 ? '+' : ''}
                  {formatMoney(g.net, currency)}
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
            {fetchingMore ? (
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

function Chip({ label, onClear }: { label: string; onClear: () => void }): React.JSX.Element {
  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-md bg-accent px-1.5 text-foreground">
      <span className="max-w-48 truncate">{label}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={`Remove ${label}`}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}
