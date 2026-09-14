import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Search, Unplug, X } from 'lucide-react'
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
import { TopCounterparties } from '@/components/top-counterparties'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/components/ui/input-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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

  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))

  if (status.isLoading || !status.data) {
    return <OverviewSkeleton />
  }

  if (!status.data.connected) {
    return (
      <Empty className="glass animate-fade-up border">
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
      {hasBoth ? (
        <ToggleGroup
          type="single"
          value={scope}
          onValueChange={(value) => {
            if (value === 'all' || value === 'personal' || value === 'business') selectScope(value)
          }}
          variant="outline"
          size="sm"
          className="mb-4"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="personal">{LABELS.personal.text}</ToggleGroupItem>
          <ToggleGroupItem value="business">{LABELS.business.text}</ToggleGroupItem>
        </ToggleGroup>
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
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="h-8 w-64">
              <InputGroupAddon>
                <Search className="size-3.5" />
              </InputGroupAddon>
              <InputGroupInput
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  resetPaging()
                }}
                placeholder="Search counterparty or description"
                className="text-xs"
              />
              {search ? (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch('')
                      resetPaging()
                    }}
                  >
                    <X />
                  </InputGroupButton>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
            <Select
              value={category ?? 'all'}
              onValueChange={(value) => {
                setCategory(value === 'all' ? undefined : value)
                resetPaging()
              }}
            >
              <SelectTrigger size="sm" className="w-40" aria-label="Filter by category">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ToggleGroup
              type="single"
              value={period}
              onValueChange={(value) => {
                if (
                  value === 'month' ||
                  value === 'lastMonth' ||
                  value === '90d' ||
                  value === 'all'
                ) {
                  setPeriod(value)
                  resetPaging()
                }
              }}
              variant="outline"
              size="sm"
            >
              {PERIODS.map((p) => (
                <ToggleGroupItem key={p.key} value={p.key}>
                  {p.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="num text-xs text-muted-foreground">
              {transactions.data ? `${transactions.data.total.toLocaleString('nl-NL')} total` : ''}
            </span>
          </div>
        </div>
        <Card className="gap-0 overflow-hidden py-0">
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
                  <TableCell colSpan={6} className="py-10">
                    <Empty className="p-0 md:p-4">
                      <EmptyHeader>
                        <EmptyTitle className="text-sm">
                          {syncing ? 'Syncing transactions' : 'No transactions match'}
                        </EmptyTitle>
                        <EmptyDescription>
                          {syncing
                            ? 'New payments will appear here as they land.'
                            : 'Try another search, category, or period.'}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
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
                        <Badge
                          variant="secondary"
                          className="gap-0.5 rounded-md px-1.5 text-[10px] font-normal"
                          title="Transfer between your own accounts. Not counted as income or spending."
                        >
                          <ArrowLeftRight className="size-3" />
                          transfer
                        </Badge>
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
        </Card>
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
            <Badge
              variant="outline"
              className="rounded-md px-1.5 text-[10px] uppercase tracking-wide"
            >
              {account.type}
            </Badge>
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

function OverviewSkeleton(): React.JSX.Element {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} className="h-40">
            <CardHeader>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-36" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-5 w-48" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-40 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-32" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
