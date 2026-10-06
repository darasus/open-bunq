import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, FileText } from 'lucide-react'
import type { AnalysisScope, TransactionRow } from '@shared/ipc'
import { Ledger } from '@/components/ledger/ledger'
import { DEFAULT_FILTERS, periodRange, type LedgerFilters } from '@/components/ledger/filters'
import { TransactionPanel } from '@/components/ledger/transaction-panel'
import { NotConnected } from '@/components/not-connected'
import { RecurringView, SpendingView } from '@/components/overview/breakdown'
import { Hero, type Range } from '@/components/overview/hero'
import { InsightsView } from '@/components/overview/insights-view'
import { StatsStrip } from '@/components/overview/stats-strip'
import { TabBar } from '@/components/overview/tab-bar'
import { Button } from '@/components/ui/button'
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
import {
  isSyncActive,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'
import { useTransactions } from '@/hooks/use-transactions'
import { isTyping } from '@/lib/utils'
import type { OverviewTab } from '../router'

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
  const { tab = 'transactions' } = useSearch({ from: '/' })
  const navigate = useNavigate({ from: '/' })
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
      if (isTyping(event.target) || tab !== 'transactions') return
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
  }, [step, tab])

  const syncing = status.data?.syncing || sync.isPending || isSyncActive(progress)

  if (status.isLoading || !status.data) {
    return <div className="flex-1" />
  }

  if (!status.data.connected) return <NotConnected />

  const selectTab = (next: OverviewTab): void => {
    void navigate({ to: '/', search: (prev) => ({ ...prev, tab: next }) })
  }
  // Picking a merchant or category anywhere shows its transactions.
  const pickCounterparty = (name: string): void => {
    setFilters({ search: name, category: undefined, period: 'all' })
    setSelectedId(undefined)
    selectTab('transactions')
  }
  const pickCategory = (id: string | undefined): void => {
    setFilters({ search: '', category: id, period: 'month' })
    setSelectedId(undefined)
    if (id) selectTab('transactions')
  }
  const tabs: { value: OverviewTab; label: string; count?: number | null }[] = [
    { value: 'transactions', label: 'Transactions', count: transactions.total ?? null },
    { value: 'spending', label: 'Spending' },
    { value: 'recurring', label: 'Recurring', count: recurring.data?.length ?? null },
    { value: 'insights', label: 'Insights', count: insights.data?.length ?? null }
  ]
  const select = (tx: TransactionRow): void => {
    setSelectedId((current) => (current === tx.id ? undefined : tx.id))
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* Padding lives inside the scroller so the ledger's sticky day headers pin to its top edge. */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="flex w-full flex-col gap-8 px-8 pt-6 pb-16">
          <Hero
            accounts={visible}
            selected={selectedAccount}
            scope={scope}
            history={history.data ?? []}
            currency={currency}
            range={range}
            onRange={setRange}
          />
          <StatsStrip
            months={monthly.data ?? []}
            recurring={recurring.data ?? []}
            currency={currency}
          />
          <div>
            <TabBar
              value={tab}
              onChange={selectTab}
              tabs={tabs}
              actions={
                <>
                  <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
                    <Link to="/forecast" search={{ account: accountId, scope }}>
                      <CalendarClock className="size-3.5" strokeWidth={1.75} />
                      Upcoming bills
                    </Link>
                  </Button>
                  <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
                    <Link to="/briefs" search={{ account: accountId, scope }}>
                      <FileText className="size-3.5" strokeWidth={1.75} />
                      Review this month
                    </Link>
                  </Button>
                </>
              }
            />
            {/* Keyed so each screen mounts fresh and plays its entrance. */}
            <div key={tab}>
              {tab === 'transactions' ? (
                <div className="pt-2">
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
              ) : tab === 'spending' ? (
                <SpendingView
                  months={monthly.data ?? []}
                  categories={categories.data ?? []}
                  merchants={top.data ?? []}
                  monthTitle={monthLabel(thisMonth, 'long')}
                  currency={currency}
                  activeCategory={filters.category}
                  activeSearch={filters.search}
                  onCategory={pickCategory}
                  onCounterparty={pickCounterparty}
                />
              ) : tab === 'recurring' ? (
                <RecurringView
                  recurring={recurring.data ?? []}
                  currency={currency}
                  activeSearch={filters.search}
                  onCounterparty={pickCounterparty}
                />
              ) : (
                <InsightsView insights={insights.data ?? []} />
              )}
            </div>
          </div>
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
