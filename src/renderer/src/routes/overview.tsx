import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Unplug } from 'lucide-react'
import type { AnalysisScope, TransactionRow } from '@shared/ipc'
import { Ledger } from '@/components/ledger/ledger'
import { DEFAULT_FILTERS, periodRange, type LedgerFilters } from '@/components/ledger/filters'
import { TransactionPanel } from '@/components/ledger/transaction-panel'
import { Breakdown } from '@/components/overview/breakdown'
import { Hero, type Range } from '@/components/overview/hero'
import { StatsStrip } from '@/components/overview/stats-strip'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/components/ui/empty'
import {
  monthKey,
  monthLabel,
  useBalanceHistory,
  useCategorySummary,
  useInsights,
  useMonthly,
  useRecurring,
  useTopCounterparties
} from '@/hooks/use-analysis'
import { queryKeys, useBunqStatus, useSyncNow, useSyncProgress } from '@/hooks/use-sync'
import { useTransactions } from '@/hooks/use-transactions'

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    target.closest('[role="dialog"], [role="listbox"], [role="menu"]') !== null
  )
}

export function OverviewPage(): React.JSX.Element {
  const { account, scope } = useSearch({ from: '/' })
  // A new account scope is a new page: remounting drops the row selection and filters with it.
  return (
    <Overview key={`${account ?? 'all'}:${scope ?? 'all'}`} accountId={account} scope={scope} />
  )
}

function Overview({
  accountId,
  scope
}: {
  accountId?: number
  scope?: 'personal' | 'business'
}): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })

  const [range, setRange] = useState<Range>(90)
  const [filters, setFilters] = useState<LedgerFilters>(DEFAULT_FILTERS)
  const [selectedId, setSelectedId] = useState<number | undefined>(undefined)

  const analysisScope = useMemo<AnalysisScope>(
    () => ({ accountId, label: scope }),
    [accountId, scope]
  )
  const active = useMemo(
    () => (accounts.data ?? []).filter((a) => a.status === 'ACTIVE'),
    [accounts.data]
  )
  const visible = scope ? active.filter((a) => a.label === scope) : active
  const selectedAccount = active.find((a) => a.id === accountId)
  const currency = selectedAccount?.currency ?? 'EUR'
  const thisMonth = monthKey(new Date())
  const monthStart = useMemo(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(),
    []
  )

  const history = useBalanceHistory(analysisScope, range)
  const monthly = useMonthly(analysisScope, 6)
  const top = useTopCounterparties(analysisScope, thisMonth, 8)
  const categories = useCategorySummary(analysisScope, monthStart, monthStart + 40 * 86_400_000)
  const recurring = useRecurring(analysisScope, 6)
  const insights = useInsights(analysisScope)

  const transactions = useTransactions({
    accountId,
    label: scope,
    search: filters.search || undefined,
    category: filters.category,
    ...periodRange(filters.period)
  })
  const rows = transactions.rows
  const selected = rows.find((t) => t.id === selectedId)

  const step = useCallback(
    (dir: 1 | -1): void => {
      if (rows.length === 0) return
      const index = rows.findIndex((t) => t.id === selectedId)
      const next = index === -1 ? (dir === 1 ? 0 : rows.length - 1) : index + dir
      if (next < 0 || next >= rows.length) return
      setSelectedId(rows[next].id)
    },
    [rows, selectedId]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape') {
        if (isTyping(event.target)) (event.target as HTMLElement).blur()
        else setSelectedId(undefined)
        return
      }
      if (isTyping(event.target)) return
      switch (event.key) {
        case 'j':
        case 'ArrowDown':
          event.preventDefault()
          step(1)
          break
        case 'k':
        case 'ArrowUp':
          event.preventDefault()
          step(-1)
          break
        case '/':
          event.preventDefault()
          document.getElementById('ledger-search')?.focus()
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step])

  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))

  if (status.isLoading || !status.data) {
    return <div className="flex-1" />
  }

  if (!status.data.connected) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Empty className="max-w-md border animate-fade-up">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Unplug />
            </EmptyMedia>
            <EmptyTitle>Not connected</EmptyTitle>
            <EmptyDescription>
              Connect your bunq account to start syncing. Everything stays on this computer.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild size="sm">
              <Link to="/settings">Connect bunq</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  const pickCounterparty = (name: string): void => {
    setFilters({ search: name, category: undefined, period: 'all' })
    setSelectedId(undefined)
  }
  const pickCategory = (id: string | undefined): void => {
    setFilters({ search: '', category: id, period: 'month' })
    setSelectedId(undefined)
  }
  const select = (tx: TransactionRow): void => {
    setSelectedId((current) => (current === tx.id ? undefined : tx.id))
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* Padding lives inside the scroller so the ledger's sticky day headers pin to its top edge. */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[1244px] flex-col gap-8 px-8 pt-6 pb-16">
          <Hero
            accounts={visible}
            selected={selectedAccount}
            scope={scope}
            history={history.data ?? []}
            currency={currency}
            range={range}
            onRange={setRange}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" asChild>
              <Link to="/budgets" search={{ account: accountId, scope }}>
                Category budgets
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/forecast" search={{ account: accountId, scope }}>
                Upcoming bills
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/briefs" search={{ account: accountId, scope }}>
                Review this month
              </Link>
            </Button>
          </div>
          <StatsStrip
            months={monthly.data ?? []}
            recurring={recurring.data ?? []}
            currency={currency}
          />
          <Breakdown
            months={monthly.data ?? []}
            categories={categories.data ?? []}
            merchants={top.data ?? []}
            recurring={recurring.data ?? []}
            insights={insights.data ?? []}
            monthTitle={monthLabel(thisMonth, 'long')}
            currency={currency}
            activeCategory={filters.category}
            activeSearch={filters.search}
            onCategory={pickCategory}
            onCounterparty={pickCounterparty}
          />
          <Ledger
            rows={rows}
            total={transactions.total}
            accounts={active}
            showAccount={!selectedAccount}
            currency={currency}
            filters={filters}
            onFilters={(next) => {
              setFilters(next)
              setSelectedId(undefined)
            }}
            selectedId={selectedId}
            onSelect={select}
            syncing={Boolean(syncing)}
            loading={transactions.isLoading}
            fetchingMore={transactions.isFetchingNextPage}
            hasMore={transactions.hasNextPage}
            onMore={() => void transactions.fetchNextPage()}
          />
        </div>
      </div>
      {selected ? (
        <TransactionPanel
          tx={selected}
          account={active.find((a) => a.id === selected.accountId)}
          onClose={() => setSelectedId(undefined)}
          onStep={step}
          onFilterCounterparty={pickCounterparty}
        />
      ) : null}
    </div>
  )
}
