import { useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, RefreshCw } from 'lucide-react'
import {
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import type { AccountForecast, ForecastInput, ForecastPattern } from '@shared/forecast'
import { categoryLabel } from '@shared/categories'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Segmented } from '@/components/segmented'
import { queryKeys, useSyncProgress } from '@/hooks/use-sync'
import { errorMessage, formatDate, formatMoney, formatCompact } from '@/lib/format'

const ranges: { value: ForecastInput['days']; label: string }[] = [
  { value: 30, label: '30 days' },
  { value: 60, label: '60 days' },
  { value: 90, label: '90 days' }
]

function Projection({ account }: { account: AccountForecast }): React.JSX.Element {
  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">
            {account.name} · {account.currency}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Balance synced{' '}
            {account.lastSyncedAt
              ? new Date(account.lastSyncedAt).toLocaleString()
              : 'at an unknown time'}
          </p>
        </div>
        <span className="text-sm tabular-nums">
          Now {formatMoney(account.openingCents, account.currency)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ['Expected bills', account.expensesCents],
          ['Expected income', account.incomeCents],
          ['Projected ending', account.endingCents],
          ['Lowest estimate', account.lowestCents]
        ].map(([label, value]) => (
          <div key={label}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatMoney(Number(value), account.currency)}
            </p>
          </div>
        ))}
      </div>
      {account.firstShortfallAt && (
        <p role="status" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Possible shortfall from {formatDate(account.firstShortfallAt)}. Lowest estimate:{' '}
          {formatMoney(account.lowestCents, account.currency)}.
        </p>
      )}
      <div
        className="h-44 w-full"
        role="img"
        aria-label={`Projected daily balance for ${account.name}, ending at ${formatMoney(account.endingCents, account.currency)}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={account.points} margin={{ left: 0, right: 10, top: 10, bottom: 0 }}>
            <XAxis
              dataKey="date"
              tickFormatter={(value) =>
                new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
              }
              minTickGap={35}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={formatCompact}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              width={42}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              labelFormatter={(value) => formatDate(Number(value))}
              formatter={(value, name) => [formatMoney(Number(value), account.currency), name]}
              contentStyle={{
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 12
              }}
            />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
            <Line
              name="End of day"
              type="stepAfter"
              dataKey="balanceCents"
              stroke="var(--blue)"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              name="Before incoming payments"
              type="stepAfter"
              dataKey="lowCents"
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted-foreground">
        Blue: end of day. Dashed: bills paid before income arrives. Account balances are not pooled.
      </p>
    </section>
  )
}

function History({
  pattern,
  onClose
}: {
  pattern: ForecastPattern
  onClose: () => void
}): React.JSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{pattern.counterparty}</DialogTitle>
          <DialogDescription>
            {pattern.accountName} · {pattern.cadence} pattern. The estimate uses the median of the
            last three amounts. Dates may shift.
          </DialogDescription>
        </DialogHeader>
        <div className="divide-y">
          {[...pattern.evidence].reverse().map((p) => (
            <div key={p.id} className="flex justify-between gap-4 py-3 text-sm">
              <div>
                {formatDate(p.createdAt)}
                <p className="text-xs text-muted-foreground">Payment #{p.id}</p>
              </div>
              <span className="tabular-nums">{formatMoney(p.amountCents, pattern.currency)}</span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ForecastPage(): React.JSX.Element {
  const search = useSearch({ from: '/forecast' })
  return <Forecast key={`${search.account ?? ''}:${search.scope ?? ''}`} {...search} />
}

function Forecast({
  account,
  scope
}: {
  account?: number
  scope?: 'personal' | 'business'
}): React.JSX.Element {
  useSyncProgress()
  const [days, setDays] = useState<ForecastInput['days']>(30)
  const [scopeValue, setScopeValue] = useState(account ? `account:${account}` : (scope ?? 'all'))
  const [includeIncome, setIncludeIncome] = useState(true)
  const [excluded, setExcluded] = useState<string[]>([])
  const [tab, setTab] = useState<'upcoming' | 'patterns'>('upcoming')
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })
  const input: ForecastInput = {
    days,
    includeIncome,
    excludedPatternIds: excluded,
    scope: scopeValue.startsWith('account:')
      ? { accountId: Number(scopeValue.slice(8)) }
      : scopeValue === 'all'
        ? {}
        : { label: scopeValue as 'personal' | 'business' }
  }
  const forecast = useQuery({
    queryKey: ['analysis', 'forecast', input],
    queryFn: () => window.openbunq.analysis.forecast(input),
    refetchInterval: 60000
  })
  const data = forecast.data
  const pageOffset = Math.min(
    offset,
    Math.max(0, Math.ceil((data?.events.length ?? 0) / 40) - 1) * 40
  )
  const patterns = new Map(data?.patterns.map((p) => [p.id, p]) ?? [])
  const history = historyId ? patterns.get(historyId) : undefined
  const resetPage = () => setOffset(0)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-8 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-muted-foreground">
              <CalendarClock className="size-4" />
              <span className="eyebrow">Looking ahead</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">Upcoming bills & cash flow</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              See how recurring payments could affect each account. This estimate leaves out
              everyday spending and is not an amount available to spend.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={forecast.isFetching}
            onClick={() => void forecast.refetch()}
          >
            <RefreshCw className="size-3.5" />
            Refresh estimate
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Select
            value={scopeValue}
            onValueChange={(value) => {
              setScopeValue(value)
              setExcluded([])
              resetPage()
            }}
          >
            <SelectTrigger aria-label="Forecast accounts" className="w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All active accounts</SelectItem>
              <SelectItem value="personal">Personal accounts</SelectItem>
              <SelectItem value="business">Business accounts</SelectItem>
              {accounts.data
                ?.filter((a) => a.status === 'ACTIVE')
                .map((a) => (
                  <SelectItem key={a.id} value={`account:${a.id}`}>
                    {a.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Segmented
            value={days}
            onChange={(value) => {
              setDays(value)
              resetPage()
            }}
            options={ranges}
            aria-label="Forecast horizon"
          />
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={includeIncome}
              onCheckedChange={(value) => {
                setIncludeIncome(value)
                resetPage()
              }}
            />
            Include expected income
          </label>
        </div>
        {accounts.isError && (
          <p role="alert" className="text-destructive">
            {errorMessage(accounts.error)}
          </p>
        )}
        {forecast.isPending ? (
          <p className="text-sm text-muted-foreground">Calculating your forecast…</p>
        ) : forecast.isError ? (
          <p role="alert" className="text-destructive">
            {errorMessage(forecast.error)}
          </p>
        ) : (
          data && (
            <>
              {!data.accounts.length ? (
                <div className="rounded-xl border p-8 text-center">
                  <h3 className="font-medium">No active accounts in this scope</h3>
                  <p className="my-3 text-sm text-muted-foreground">
                    Choose another scope or sync an account to build a forecast.
                  </p>
                  <Button variant="outline" asChild>
                    <Link to="/settings">Open Settings</Link>
                  </Button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    Today through {formatDate(data.through)} · Calculated locally · No AI or network
                    request
                  </p>
                  {data.accounts.map((a) => (
                    <Projection key={a.accountId} account={a} />
                  ))}
                  <div className="space-y-2 rounded-lg bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground">
                    {data.warnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Segmented
                      value={tab}
                      onChange={(value) => {
                        setTab(value)
                        resetPage()
                      }}
                      options={[
                        { value: 'upcoming', label: `Upcoming (${data.events.length})` },
                        { value: 'patterns', label: `Payment patterns (${data.patterns.length})` }
                      ]}
                      aria-label="Forecast view"
                    />
                    {excluded.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setExcluded([])
                          resetPage()
                        }}
                      >
                        Reset exclusions ({excluded.length})
                      </Button>
                    )}
                  </div>
                  {tab === 'upcoming' ? (
                    <div className="divide-y rounded-xl border px-5">
                      {!data.events.length && (
                        <div className="py-8">
                          <h3 className="font-medium">No included payments due in this window</h3>
                          <p className="mt-2 text-sm text-muted-foreground">
                            This does not mean there are no bills. Detection needs regular history:
                            at least three monthly, quarterly or yearly payments, four fortnightly
                            payments, or six weekly payments. Review the patterns and sync more
                            history if needed.
                          </p>
                        </div>
                      )}
                      {data.events.slice(pageOffset, pageOffset + 40).map((event, i) => {
                        const p = patterns.get(event.patternId)!
                        return (
                          <div
                            key={`${p.id}:${event.dueAt}`}
                            className="flex flex-wrap items-center justify-between gap-3 py-4"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-medium">{p.counterparty}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {formatDate(event.dueAt)} · {p.accountName} ·{' '}
                                {p.direction === 'income' ? 'Expected income' : 'Estimated bill'}
                                {event.dueAt < event.projectedAt
                                  ? ' · Possibly overdue; included today'
                                  : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-sm tabular-nums">
                                {formatMoney(event.amountCents, p.currency)}
                              </span>
                              <Button
                                variant="outline"
                                size="sm"
                                aria-label={`History for ${p.counterparty} payment ${pageOffset + i + 1}`}
                                onClick={() => setHistoryId(p.id)}
                              >
                                History
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                      {data.events.length > 40 && (
                        <div className="flex items-center justify-between py-4 text-xs">
                          <span>
                            {pageOffset + 1}–{Math.min(pageOffset + 40, data.events.length)} of{' '}
                            {data.events.length}
                          </span>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!pageOffset}
                              onClick={() => setOffset(pageOffset - 40)}
                            >
                              Previous
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pageOffset + 40 >= data.events.length}
                              onClick={() => setOffset(pageOffset + 40)}
                            >
                              Next
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <p className="text-xs text-muted-foreground">
                        Switch patterns off to explore a scenario. These switches reset when you
                        leave this page and do not cancel bank payments. Inactive patterns have
                        missed their expected date by more than the allowed timing variation.
                      </p>
                      {!data.patterns.length && (
                        <p className="rounded-xl border p-6 text-sm text-muted-foreground">
                          No regular payment patterns found in the available history.
                        </p>
                      )}
                      <div className="divide-y rounded-xl border px-5">
                        {data.patterns.map((p) => (
                          <div key={p.id} className="flex items-start gap-3 py-4">
                            <Checkbox
                              aria-label={`Include ${p.counterparty} on ${p.accountName}`}
                              checked={p.included}
                              disabled={
                                p.status === 'inactive' ||
                                (p.direction === 'income' && !includeIncome)
                              }
                              onCheckedChange={(checked) => {
                                setExcluded((current) =>
                                  checked ? current.filter((id) => id !== p.id) : [...current, p.id]
                                )
                                resetPage()
                              }}
                              className="mt-1"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-medium">{p.counterparty}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {p.accountName} · {p.cadence} · {categoryLabel(p.category)} ·{' '}
                                {p.status === 'inactive'
                                  ? 'Inactive'
                                  : p.status === 'late'
                                    ? 'Possibly overdue'
                                    : 'Expected'}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Next estimate {formatDate(p.nextDueAt)} · {p.evidence.length}{' '}
                                supporting payments
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-2">
                              <span className="text-sm tabular-nums">
                                {formatMoney(p.amountCents, p.currency)}
                              </span>
                              <Button
                                variant="outline"
                                size="sm"
                                aria-label={`History for ${p.counterparty} on ${p.accountName}`}
                                onClick={() => setHistoryId(p.id)}
                              >
                                History
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )
        )}
        {history && <History pattern={history} onClose={() => setHistoryId(null)} />}
      </div>
    </div>
  )
}
