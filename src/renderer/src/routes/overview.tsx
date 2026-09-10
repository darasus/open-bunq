import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { AccountRow } from '@shared/ipc'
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

export function OverviewPage(): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })
  const [accountId, setAccountId] = useState<number | undefined>(undefined)
  const [offset, setOffset] = useState(0)
  const transactions = useQuery({
    queryKey: queryKeys.transactions(accountId, offset),
    queryFn: () => window.openbunq.transactions.list({ accountId, limit: PAGE, offset }),
    placeholderData: (previous) => previous
  })

  const label = progressLabel(progress)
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
  const byCurrency = new Map<string, number>()
  for (const a of active)
    byCurrency.set(a.currency, (byCurrency.get(a.currency) ?? 0) + a.balanceCents)

  return (
    <>
      <PageHeader
        title="Overview"
        description="Balances, transactions and analysis across all your bunq accounts."
      >
        <div className="flex items-center gap-3">
          {label ? <span className="text-xs text-muted-foreground">{label}</span> : null}
          <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={syncing}>
            {syncing ? <Loader2 className="size-4 animate-spin" /> : null}
            Sync now
          </Button>
        </div>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="bg-primary text-primary-foreground">
          <CardHeader>
            <CardDescription className="text-primary-foreground/70">Total balance</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {[...byCurrency.entries()]
                .map(([currency, cents]) => formatMoney(cents, currency))
                .join(' + ') || '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-primary-foreground/70">
            {active.length} active account{active.length === 1 ? '' : 's'}
          </CardContent>
        </Card>
        {active.map((a) => (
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
            Transactions
            {accountId ? ` · ${active.find((a) => a.id === accountId)?.name ?? ''}` : ''}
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
                <TableHead className="w-32 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.data?.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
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
    <button type="button" onClick={onSelect} className="text-left">
      <Card
        className={cn('h-full transition-colors hover:bg-accent/50', selected && 'border-primary')}
      >
        <CardHeader>
          <CardDescription className="flex items-center justify-between">
            <span className="truncate">{account.name}</span>
            <span className="ml-2 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
              {account.type}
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
    </button>
  )
}
