import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { AccountLabel, AccountRow } from '@shared/ipc'
import { AccountLabelToggle, LABELS } from '@/components/account-label'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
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
  const [offset, setOffset] = useState(0)
  const label = scope === 'all' ? undefined : scope
  const transactions = useQuery({
    queryKey: [...queryKeys.transactions(accountId, offset), scope],
    queryFn: () => window.openbunq.transactions.list({ accountId, label, limit: PAGE, offset }),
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
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          <p>Connect your bunq account to start syncing. Everything stays on this computer.</p>
          <Button asChild size="sm" className="mt-4">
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

  const selectScope = (next: Scope): void => {
    setScope(next)
    setAccountId(undefined)
    setOffset(0)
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
            {syncing ? <Loader2 className="size-4 animate-spin" /> : null}
            Sync now
          </Button>
        </div>
      </PageHeader>

      {hasBoth ? (
        <div className="mb-4 flex gap-1 rounded-lg bg-muted p-1 w-fit">
          {(['all', 'personal', 'business'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => selectScope(s)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                scope === s
                  ? 'bg-background shadow-sm font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {s === 'all' ? 'All' : LABELS[s].text}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="bg-primary text-primary-foreground">
          <CardHeader>
            <CardDescription className="text-primary-foreground/70">
              {scope === 'all' ? 'Total balance' : `${LABELS[scope].text} balance`}
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{sumByCurrency(visible)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-primary-foreground/70">
            {scope === 'all' && hasBoth ? (
              <>
                Personal {sumByCurrency(active.filter((a) => a.label === 'personal'))} · Business{' '}
                {sumByCurrency(active.filter((a) => a.label === 'business'))}
              </>
            ) : (
              <>
                {visible.length} active account{visible.length === 1 ? '' : 's'}
              </>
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
              setOffset(0)
            }}
          />
        ))}
      </div>

      <div className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">
            Transactions{selected ? ` · ${selected.name}` : ''}
          </h2>
          <span className="text-xs text-muted-foreground">
            {transactions.data ? `${transactions.data.total.toLocaleString('nl-NL')} total` : ''}
          </span>
        </div>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">Date</TableHead>
                <TableHead>Counterparty</TableHead>
                <TableHead>Description</TableHead>
                {!selected ? <TableHead className="w-40">Account</TableHead> : null}
                <TableHead className="w-32 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.data?.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                    {syncing ? 'Syncing…' : 'No transactions yet.'}
                  </TableCell>
                </TableRow>
              ) : null}
              {transactions.data?.rows.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {formatDate(t.createdAt)}
                  </TableCell>
                  <TableCell className="font-medium">{t.counterpartyName || '—'}</TableCell>
                  <TableCell className="max-w-md truncate text-muted-foreground">
                    {t.description}
                  </TableCell>
                  {!selected ? (
                    <TableCell className="truncate text-muted-foreground">
                      {active.find((a) => a.id === t.accountId)?.name ?? ''}
                    </TableCell>
                  ) : null}
                  <TableCell
                    className={cn(
                      'text-right tabular-nums',
                      t.amountCents > 0 && 'text-emerald-600'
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
  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect()
      }}
      className={cn(
        'h-full cursor-pointer transition-colors hover:bg-accent/50',
        selected && 'border-primary'
      )}
    >
      <CardHeader>
        <CardDescription className="flex items-center justify-between gap-2">
          <span className="truncate">{account.name}</span>
          <span className="flex shrink-0 items-center gap-1">
            <AccountLabelToggle account={account} />
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
              {account.type}
            </span>
          </span>
        </CardDescription>
        <CardTitle className="text-xl tabular-nums">
          {formatMoney(account.balanceCents, account.currency)}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">
        <span className="select-text font-mono">{formatIban(account.iban)}</span>
        {!account.backfillDone ? (
          <span className="ml-2 text-amber-600">history loading…</span>
        ) : null}
      </CardContent>
    </Card>
  )
}
