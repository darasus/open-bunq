import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, FileText } from 'lucide-react'
import type { OverviewScope, TransactionFlow } from '@shared/ipc'
import { periodRange } from '@shared/periods'
import { Ledger } from '@/components/ledger/ledger'
import { DEFAULT_FILTERS, type LedgerFilters } from '@/components/ledger/filters'
import { TransactionPanel } from '@/components/ledger/transaction-panel'
import type { OverviewTab } from '../router'
import { TabBar } from '@/components/overview/tab-bar'
import { InsightsView } from '@/components/overview/insights-view'
import { RecurringView, SpendingView } from '@/components/overview/breakdown'
import { Hero, type Range } from '@/components/overview/hero'
import { StatsStrip } from '@/components/overview/stats-strip'
import { Welcome } from '@/components/overview/welcome'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { errorMessage } from '@/lib/format'
import { isTyping } from '@/lib/utils'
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
import { isSyncActive, queryKeys, useBunqStatus, useSyncProgress } from '@/hooks/use-sync'
import { useTransactions } from '@/hooks/use-transactions'

export function OverviewPage(): React.JSX.Element {
  const { account, scope } = useSearch({ from: '/' })
  const status = useBunqStatus()
  if (status.isError)
    return (
      <p role="alert" className="p-8">
        {errorMessage(status.error)}
      </p>
    )
  if (!status.data) return <div className="flex-1" />
  if (!status.data.connected) return <Welcome />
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
  const { tab = 'summary' } = useSearch({ from: '/' })
  const navigate = useNavigate({ from: '/' })
  const selectTab = useCallback(
    (next: OverviewTab): void => {
      if (next !== tab) void navigate({ to: '/', search: (prev) => ({ ...prev, tab: next }) })
    },
    [tab, navigate]
  )
  const progress = useSyncProgress()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })
  const baseScope = { accountId, label: scope }
  const paymentCurrencies = useQuery({
    queryKey: ['transactions', 'currencies', baseScope],
    queryFn: () => window.openbunq.transactions.currencies(baseScope)
  })
  const [pickedCurrency, setCurrency] = useState<string>()
  const scoped = (accounts.data ?? []).filter(
    (a) => (!scope || a.label === scope) && (!accountId || a.id === accountId)
  )
  const currencies = [
    ...new Set([...scoped.map((a) => a.currency), ...(paymentCurrencies.data ?? [])])
  ].sort()
  const currency =
    pickedCurrency && currencies.includes(pickedCurrency)
      ? pickedCurrency
      : (scoped.find((a) => a.status === 'ACTIVE' && a.currency === 'EUR')?.currency ??
        scoped.find((a) => a.status === 'ACTIVE')?.currency ??
        currencies[0] ??
        'EUR')
  const visible = scoped.filter((a) => a.status === 'ACTIVE' && a.currency === currency)
  const selectedAccount = visible.find((a) => a.id === accountId)
  const analysisScope: OverviewScope = { ...baseScope, currency }
  const [range, setRange] = useState<Range>(90)
  const [filters, setFilters] = useState<LedgerFilters>(DEFAULT_FILTERS)
  const [selectedId, setSelectedId] = useState<number>()
  const scroll = useRef<HTMLDivElement>(null)
  const now = new Date()
  const thisMonth = monthKey(now)
  const month = periodRange('month', now)
  const history = useBalanceHistory(analysisScope, range)
  const monthly = useMonthly(analysisScope, 6)
  const top = useTopCounterparties(analysisScope, thisMonth, tab === 'spending' ? 50 : 8)
  const categories = useCategorySummary(analysisScope, month.from!, month.to!)
  const recurring = useRecurring(analysisScope, 6)
  const insights = useInsights(analysisScope)

  const { period, ...criteria } = filters
  const transactions = useTransactions(
    {
      ...analysisScope,
      ...criteria,
      search: filters.search.trim() || undefined,
      ...periodRange(period, now)
    },
    tab === 'transactions'
  )
  const rows = transactions.rows
  const selected = rows.find((t) => t.id === selectedId)
  const step = useCallback(
    (dir: 1 | -1): void => {
      const index = rows.findIndex((t) => t.id === selectedId)
      const next = index === -1 ? (dir === 1 ? 0 : rows.length - 1) : index + dir
      if (rows[next]) setSelectedId(rows[next].id)
    },
    [rows, selectedId, setSelectedId]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.altKey || isTyping(event.target)) return
      const modified = event.metaKey || event.ctrlKey
      if ((!modified && event.key === '/') || (modified && event.key === 'f')) {
        event.preventDefault()
        selectTab('transactions')
        requestAnimationFrame(() => document.getElementById('ledger-search')?.focus())
        return
      }
      if (modified || tab !== 'transactions') return
      if (event.key === 'Escape') setSelectedId(undefined)
      if (['j', 'k', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault()
        step(event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, tab, selectTab])

  const analysisError =
    history.error ??
    monthly.error ??
    top.error ??
    categories.error ??
    recurring.error ??
    insights.error
  const syncing = status.data?.syncing || isSyncActive(progress)

  function showTransactions(next: Partial<LedgerFilters>): void {
    setFilters({ ...DEFAULT_FILTERS, ...next })
    setSelectedId(undefined)
    selectTab('transactions')
    scroll.current?.scrollTo(0, 0)
  }
  function showMonth(key: string, flow: TransactionFlow): void {
    const previous = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))
    showTransactions({
      flow,
      period:
        key === thisMonth
          ? 'month'
          : key === previous
            ? 'lastMonth'
            : (key as LedgerFilters['period'])
    })
  }

  const failure = accounts.error ?? paymentCurrencies.error
  if (failure)
    return (
      <p role="alert" className="p-8">
        {errorMessage(failure)}
      </p>
    )
  if (!accounts.data || !paymentCurrencies.data) return <div className="flex-1" />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabBar
        value={tab}
        onChange={(next) => {
          setSelectedId(undefined)
          selectTab(next)
        }}
        className="h-12 shrink-0 px-4 lg:px-6"
        tabs={[
          { value: 'summary', label: 'Summary' },
          {
            value: 'transactions',
            label: 'Transactions',
            count: transactions.data ? transactions.total : null
          },
          { value: 'spending', label: 'Spending' },
          { value: 'recurring', label: 'Recurring', count: recurring.data?.length },
          { value: 'insights', label: 'Insights', count: insights.data?.length }
        ]}
        actions={
          <>
            {currencies.length > 1 && (
              <Select
                value={currency}
                onValueChange={(value) => {
                  setCurrency(value)
                  setSelectedId(undefined)
                  scroll.current?.scrollTo(0, 0)
                }}
              >
                <SelectTrigger aria-label="Currency" size="sm" className="ml-1 gap-1 px-2 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div className="ml-auto flex items-center gap-1 text-muted-foreground">
              {(
                [
                  ['/forecast', 'Upcoming bills', CalendarClock],
                  ['/briefs', 'Monthly brief', FileText]
                ] as const
              ).map(([to, label, Icon]) => (
                <Button key={to} asChild variant="ghost" size="sm" className="text-xs">
                  <Link
                    to={to}
                    search={{ account: accountId, scope }}
                    aria-label={label}
                    title={label}
                  >
                    <Icon className="size-3.5" />
                    <span className="hidden xl:inline">{label}</span>
                  </Link>
                </Button>
              ))}
            </div>
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div key={tab} ref={scroll} className="@container min-w-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-6 px-4 pt-5 pb-12 @xl:px-7">
            {tab !== 'transactions' && analysisError && (
              <p role="alert" className="text-destructive">
                {errorMessage(analysisError)}
              </p>
            )}
            {tab === 'summary' && (
              <>
                {visible.length > 0 ? (
                  <Hero
                    accounts={visible}
                    selected={selectedAccount}
                    scope={scope}
                    history={history.data ?? []}
                    currency={currency}
                    range={range}
                    onRange={setRange}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {syncing ? 'Syncing account balances…' : `No active accounts in ${currency}.`}
                  </p>
                )}
                <StatsStrip
                  months={monthly.data ?? []}
                  recurring={recurring.data ?? []}
                  currency={currency}
                  onPick={(flow) => showMonth(thisMonth, flow)}
                  onRecurring={() => selectTab('recurring')}
                />
              </>
            )}
            {(tab === 'summary' || tab === 'spending') && (
              <SpendingView
                compact={tab === 'summary'}
                months={monthly.data ?? []}
                categories={categories.data ?? []}
                merchants={top.data ?? []}
                monthTitle={monthLabel(thisMonth, 'long')}
                currency={currency}
                onMonth={showMonth}
                onCategory={(category) => showTransactions({ category, flow: 'spending' })}
                onCounterparty={(counterparty) =>
                  showTransactions({ counterparty, flow: 'spending' })
                }
              />
            )}
            {tab === 'recurring' && (
              <RecurringView
                recurring={recurring.data ?? []}
                currency={currency}
                onCounterparty={(counterparty) =>
                  showTransactions({ counterparty, period: 'all', flow: 'spending' })
                }
              />
            )}
            {tab === 'insights' && <InsightsView insights={insights.data ?? []} />}
            {tab === 'transactions' && (
              <Ledger
                rows={rows}
                total={transactions.total}
                totals={transactions.totals}
                accounts={scoped}
                showAccount={!accountId}
                currency={currency}
                filters={filters}
                onFilters={showTransactions}
                selectedId={selectedId}
                onSelect={(tx) => setSelectedId(selectedId === tx.id ? undefined : tx.id)}
                syncing={Boolean(syncing)}
                loading={transactions.isLoading}
                error={transactions.error}
                onRetry={() => void transactions.refetch()}
                fetchingMore={transactions.isFetchingNextPage}
                hasMore={transactions.hasNextPage}
                onMore={() => void transactions.fetchNextPage()}
              />
            )}
          </div>
        </div>
        {tab === 'transactions' && selected && (
          <TransactionPanel
            key={selected.id}
            tx={selected}
            account={scoped.find((a) => a.id === selected.accountId)}
            onClose={() => setSelectedId(undefined)}
            onStep={step}
            onFilterCounterparty={(counterparty) =>
              showTransactions({ counterparty, period: 'all' })
            }
          />
        )}
      </div>
    </div>
  )
}
