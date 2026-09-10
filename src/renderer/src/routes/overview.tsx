import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Loader2, RefreshCw, Search, X } from 'lucide-react'
import type { AccountLabel, AccountRow, AnalysisScope } from '@shared/ipc'
import { AccountLabelToggle, LABELS } from '@/components/account-label'
import { CategoryBadge } from '@/components/category-badge'
import { CashflowChart } from '@/components/charts/cashflow-chart'
import { CategoryChart } from '@/components/charts/category-chart'
import { InsightsCard } from '@/components/insights-card'
import { RecurringCard } from '@/components/recurring-card'
import { CATEGORIES, categoryLabel } from '@shared/categories'
import { Sparkline } from '@/components/charts/sparkline'
import { MonthCompare } from '@/components/month-compare'
import { PageHeader } from '@/components/page-header'
import { TopCounterparties } from '@/components/top-counterparties'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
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
  progressLabel,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'
import { formatDate, formatIban, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE = 50
type Scope = 'all' | AccountLabel
type Period = 'month' | 'lastMonth' | '90d' | 'all'

const PERIODS: { key: Period; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: '90d', label: '90 days' },
  { key: 'all', label: 'All' }
]

function periodRange(period: Period): { from?: number; to?: number } {
  const now = new Date()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  switch (period) {
    case 'month':
      return { from: startOfMonth }
    case 'lastMonth':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(),
        to: startOfMonth
      }
    case '90d': {
      const from = new Date(now)
      from.setDate(from.getDate() - 90)
      from.setHours(0, 0, 0, 0)
      return { from: from.getTime() }
    }
    default:
      return {}
  }
}

function sumByCurrency(accounts: AccountRow[]): string {
  const totals = new Map<string, number>()
  for (const a of accounts) totals.set(a.currency, (totals.get(a.currency) ?? 0) + a.balanceCents)
  return (
    [...totals.entries()].map(([currency, cents]) => formatMoney(cents, currency)).join(' + ') ||
    formatMoney(0)
  )
}

export function OverviewPage(): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })

  const [scope, setScope] = useState<Scope>('all')
  const [accountId, setAccountId] = useState<number | undefined>(undefined)
  const [period, setPeriod] = useState<Period>('month')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | undefined>(undefined)
  const [offset, setOffset] = useState(0)

  const label = scope === 'all' ? undefined : scope
  const analysisScope = useMemo<AnalysisScope>(() => ({ accountId, label }), [accountId, label])
  const currency = accounts.data?.find((a) => a.id === accountId)?.currency ?? 'EUR'
  const thisMonth = monthKey(new Date())

  const monthly = useMonthly(analysisScope, 6)
  const history = useBalanceHistory(analysisScope, 90)
  const top = useTopCounterparties(analysisScope, thisMonth, 8)
  const monthStart = useMemo(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(),
    []
  )
  const categories = useCategorySummary(analysisScope, monthStart, monthStart + 40 * 86_400_000)
  const recurring = useRecurring(analysisScope, 6)
  const insightRows = useInsights(analysisScope)

  const range = periodRange(period)
  const transactions = useQuery({
    queryKey: [...queryKeys.transactions(accountId, offset), scope, period, search, category],
    queryFn: () =>
      window.openbunq.transactions.list({
        accountId,
        label,
        search: search || undefined,
        category,
        ...range,
        limit: PAGE,
        offset
      }),
    placeholderData: (previous) => previous
  })

  const syncLabel = progressLabel(progress)
  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))

  if (status.data && !status.data.connected) {
    return (
      <>
        <PageHeader
          title="Overview"
          description="Balances, transactions and analysis across all your bunq accounts."
        />
        <div className="glass animate-fade-up rounded-xl border-dashed p-12 text-center">
          <div className="eyebrow mb-3">Not connected</div>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            Connect your bunq account to start syncing. Everything stays on this computer.
          </p>
          <Button asChild size="sm" className="mt-5">
            <Link to="/settings">Connect bunq</Link>
          </Button>
        </div>
      </>
    )
  }

  const active = (accounts.data ?? []).filter((a) => a.status === 'ACTIVE')
  const hasBoth = new Set(active.map((a) => a.label)).size > 1
  const visible = scope === 'all' ? active : active.filter((a) => a.label === scope)
  const selected = visible.find((a) => a.id === accountId)

  const resetPaging = (): void => setOffset(0)
  const selectScope = (next: Scope): void => {
    setScope(next)
    setAccountId(undefined)
    resetPaging()
  }
  const pickCounterparty = (name: string): void => {
    setSearch(name)
    setCategory(undefined)
    setPeriod('month')
    resetPaging()
  }
  const pickCategory = (next: string | undefined): void => {
    setCategory(next)
    setSearch('')
    setPeriod('month')
    resetPaging()
  }

  return (
    <>
      <PageHeader
        title="Overview"
        description="Balances, transactions and analysis across all your bunq accounts."
      >
        <div className="flex items-center gap-3">
          {syncLabel ? <span className="text-xs text-muted-foreground">{syncLabel}</span> : null}
          <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={syncing}>
            {syncing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Sync now
          </Button>
        </div>
      </PageHeader>

      {hasBoth ? (
        <div className="segment mb-4">
          {(['all', 'personal', 'business'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => selectScope(s)}
              data-active={scope === s}
              className="segment-item px-3 text-sm"
            >
              {s === 'all' ? 'All' : LABELS[s].text}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="hero-surface animate-fade-up">
          <CardHeader>
            <CardDescription className="eyebrow">
              {selected
                ? selected.name
                : scope === 'all'
                  ? 'Total balance'
                  : `${LABELS[scope].text} balance`}
            </CardDescription>
            <CardTitle className="num text-[28px] font-semibold text-foreground">
              {selected
                ? formatMoney(selected.balanceCents, selected.currency)
                : sumByCurrency(visible)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground">
            <Sparkline points={history.data ?? []} currency={currency} tone="inverse" />
            {scope === 'all' && hasBoth && !selected ? (
              <div className="num flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  <span className="text-blue">Personal</span>{' '}
                  {sumByCurrency(active.filter((a) => a.label === 'personal'))}
                </span>
                <span>
                  <span className="text-violet">Business</span>{' '}
                  {sumByCurrency(active.filter((a) => a.label === 'business'))}
                </span>
              </div>
            ) : (
              <div>Last 90 days</div>
            )}
          </CardContent>
        </Card>
        {visible.map((a) => (
          <AccountCard
            key={a.id}
            account={a}
            selected={accountId === a.id}
            onSelect={() => {
              setAccountId(accountId === a.id ? undefined : a.id)
              resetPaging()
            }}
          />
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <MonthCompare months={monthly.data ?? []} currency={currency} />
          <Card>
            <CardHeader>
              <CardDescription className="eyebrow">Cash flow</CardDescription>
              <CardTitle className="text-base">Income and spending, last 6 months</CardTitle>
            </CardHeader>
            <CardContent>
              <CashflowChart months={monthly.data ?? []} currency={currency} />
            </CardContent>
          </Card>
        </div>
        <TopCounterparties
          rows={top.data ?? []}
          month={thisMonth}
          currency={currency}
          onPick={pickCounterparty}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <CategoryChart
          rows={categories.data ?? []}
          currency={currency}
          title={monthLabel(thisMonth, 'long')}
          active={category}
          onPick={pickCategory}
        />
        <RecurringCard rows={recurring.data ?? []} currency={currency} onPick={pickCounterparty} />
        <InsightsCard rows={insightRows.data ?? []} />
      </div>

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">Ledger</div>
            <h2 className="mt-1 text-[15px] font-semibold tracking-tight">
              Transactions
              {selected ? <span className="text-muted-foreground"> / {selected.name}</span> : null}
              {category ? (
                <span className="text-muted-foreground"> / {categoryLabel(category)}</span>
              ) : null}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  resetPaging()
                }}
                placeholder="Search counterparty or description"
                className="h-8 w-64 pl-7 pr-7 text-xs"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    resetPaging()
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
            <select
              value={category ?? ''}
              onChange={(e) => {
                setCategory(e.target.value || undefined)
                resetPaging()
              }}
              className="h-8 rounded-md border border-input bg-input/20 px-2 text-xs text-foreground outline-none focus-visible:border-ring"
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <div className="segment">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setPeriod(p.key)
                    resetPaging()
                  }}
                  data-active={period === p.key}
                  className="segment-item"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <span className="num text-xs text-muted-foreground">
              {transactions.data ? `${transactions.data.total.toLocaleString('nl-NL')} total` : ''}
            </span>
          </div>
        </div>
        <div className="glass overflow-hidden rounded-xl">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">Date</TableHead>
                <TableHead>Counterparty</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="w-40">Category</TableHead>
                {!selected ? <TableHead className="w-40">Account</TableHead> : null}
                <TableHead className="w-32 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.data?.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    {syncing ? 'Syncing…' : 'No transactions match.'}
                  </TableCell>
                </TableRow>
              ) : null}
              {transactions.data?.rows.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="num text-xs text-muted-foreground">
                    {formatDate(t.createdAt)}
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-1.5">
                      {t.counterpartyName || '—'}
                      {t.internal ? (
                        <span
                          className="inline-flex items-center gap-0.5 rounded bg-muted/60 px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground"
                          title="Transfer between your own accounts. Not counted as income or spending."
                        >
                          <ArrowLeftRight className="size-3" />
                          transfer
                        </span>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-md truncate text-muted-foreground">
                    {t.description}
                  </TableCell>
                  <TableCell>
                    <CategoryBadge category={t.category} counterparty={t.counterpartyName} />
                  </TableCell>
                  {!selected ? (
                    <TableCell className="truncate text-muted-foreground">
                      {active.find((a) => a.id === t.accountId)?.name ?? ''}
                    </TableCell>
                  ) : null}
                  <TableCell
                    className={cn(
                      'num text-right',
                      t.amountCents > 0 && !t.internal && 'text-positive',
                      t.internal && 'text-muted-foreground'
                    )}
                  >
                    {formatMoney(t.amountCents, t.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {transactions.data && transactions.data.total > PAGE ? (
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              Newer
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + PAGE >= transactions.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              Older
            </Button>
          </div>
        ) : null}
      </div>
    </>
  )
}

function AccountCard({
  account,
  selected,
  onSelect
}: {
  account: AccountRow
  selected: boolean
  onSelect: () => void
}): React.JSX.Element {
  const history = useBalanceHistory({ accountId: account.id }, 90)
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect()
      }}
      className={cn(
        'glass-hover h-full cursor-pointer animate-fade-up',
        selected && 'glass-active'
      )}
    >
      <CardHeader>
        <CardDescription className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px]">{account.name}</span>
          <span className="flex shrink-0 items-center gap-1">
            <AccountLabelToggle account={account} />
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              {account.type}
            </span>
          </span>
        </CardDescription>
        <CardTitle className="num text-[22px] font-semibold">
          {formatMoney(account.balanceCents, account.currency)}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-xs text-muted-foreground">
        <Sparkline points={history.data ?? []} currency={account.currency} />
        <div>
          <span className="select-text font-mono text-[11px] text-muted-foreground/80">
            {formatIban(account.iban)}
          </span>
          {!account.backfillDone ? (
            <span className="ml-2 text-warning">history loading…</span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
