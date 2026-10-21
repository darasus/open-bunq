import { useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Loader2 } from 'lucide-react'
import type { BriefFact, BriefInput } from '@shared/briefs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { queryKeys, useSyncProgress } from '@/hooks/use-sync'
import { errorMessage, formatMoney } from '@/lib/format'
import { monthKey, monthLabel } from '@/hooks/use-analysis'

function period(from: number, to: number): string {
  return `${new Date(from).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} – ${new Date(to).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} (end exclusive)`
}

function Evidence({
  id,
  fact,
  onClose
}: {
  id: number
  fact: BriefFact
  onClose: () => void
}): React.JSX.Element {
  const [offset, setOffset] = useState(0)
  const evidence = useQuery({
    queryKey: ['brief-evidence', id, fact.id, offset],
    queryFn: () => window.openbunq.briefs.evidence({ id, factId: fact.id, offset })
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{fact.title}</DialogTitle>
          <DialogDescription>
            {fact.detail} Saved evidence from both comparison periods, or earlier history where
            relevant.
          </DialogDescription>
        </DialogHeader>
        {evidence.isPending ? (
          <p>Loading transactions…</p>
        ) : evidence.isError ? (
          <p role="alert">{errorMessage(evidence.error)}</p>
        ) : (
          <>
            <div className="divide-y">
              {evidence.data.rows.map((row) => (
                <div key={row.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{row.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(row.createdAt).toLocaleDateString()} · {row.account} · Payment #
                      {row.id}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatMoney(row.amountCents, row.currency)}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {evidence.data.total
                  ? `${offset + 1}–${Math.min(offset + 50, evidence.data.total)}`
                  : '0'}{' '}
                of {evidence.data.total}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!offset}
                  onClick={() => setOffset(offset - 50)}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset + 50 >= evidence.data.total}
                  onClick={() => setOffset(offset + 50)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function BriefsPage(): React.JSX.Element {
  const search = useSearch({ from: '/briefs' })
  return (
    <BriefPage
      key={`${search.id ?? 'new'}:${search.account ?? ''}:${search.scope ?? ''}`}
      {...search}
    />
  )
}

function BriefPage({
  id,
  account,
  scope
}: {
  id?: number
  account?: number
  scope?: 'personal' | 'business'
}): React.JSX.Element {
  useSyncProgress()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [month, setMonth] = useState(monthKey(new Date()))
  const [scopeValue, setScopeValue] = useState(account ? `account:${account}` : (scope ?? 'all'))
  const [fact, setFact] = useState<BriefFact | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })
  const ai = useQuery({ queryKey: ['ai-status'], queryFn: () => window.openbunq.ai.getStatus() })
  const history = useQuery({ queryKey: ['briefs'], queryFn: () => window.openbunq.briefs.list() })
  const report = useQuery({
    queryKey: ['analysis', 'brief', id],
    queryFn: () => window.openbunq.briefs.get(id!),
    enabled: !!id
  })
  const generate = useMutation({
    mutationFn: (input: BriefInput) => window.openbunq.briefs.generate(input),
    onSuccess: async (newId) => {
      await client.invalidateQueries({ queryKey: ['briefs'] })
      await navigate({ to: '/briefs', search: { id: newId } })
    }
  })
  const remove = useMutation({
    mutationFn: () => window.openbunq.briefs.delete(id!),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['briefs'] })
      await navigate({ to: '/briefs', search: {} })
    }
  })
  const data = report.data
  const ready = ai.data?.blocked === null
  const selectedModel = ai.data
    ? (ai.data.providers
        .find((p) => p.id === ai.data.provider)
        ?.suggested.find((m) => m.id === ai.data.model)?.name ??
      ai.data.model ??
      'your analysis model')
    : 'your analysis model'
  const input: BriefInput = {
    month,
    scope: scopeValue.startsWith('account:')
      ? { accountId: Number(scopeValue.slice(8)) }
      : scopeValue === 'all'
        ? {}
        : { label: scopeValue as 'personal' | 'business' }
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-8 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-muted-foreground">
              <FileText className="size-4" />
              <span className="eyebrow">Monthly review</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">Your financial brief</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              What changed, what drove it, and what deserves a closer look.
            </p>
          </div>
          {!!id && (
            <Button variant="outline" asChild>
              <Link to="/briefs" search={{}}>
                New brief
              </Link>
            </Button>
          )}
        </div>
        {history.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(history.error)}
          </p>
        )}
        {!!history.data?.length && (
          <Select
            value={id ? String(id) : ''}
            onValueChange={(value) =>
              void navigate({ to: '/briefs', search: { id: Number(value) } })
            }
          >
            <SelectTrigger className="w-full max-w-lg" aria-label="Saved briefs">
              <SelectValue placeholder="Open a saved brief" />
            </SelectTrigger>
            <SelectContent>
              {history.data.map((r) => (
                <SelectItem key={r.id} value={String(r.id)}>
                  {monthLabel(r.month, 'long')} · {r.scopeLabel} ·{' '}
                  {new Date(r.createdAt).toLocaleString()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {!id && (
          <div className="space-y-5 rounded-xl border bg-card p-6">
            <div className="flex flex-wrap gap-4">
              <label className="flex flex-col gap-2 text-sm">
                Month
                <Input
                  type="month"
                  value={month}
                  min="2000-01"
                  max={monthKey(new Date())}
                  onChange={(event) => setMonth(event.target.value)}
                />
              </label>
              <div className="min-w-52 flex-1 space-y-2">
                <label id="brief-scope-label" className="text-sm">
                  Accounts
                </label>
                <Select value={scopeValue} onValueChange={setScopeValue}>
                  <SelectTrigger aria-labelledby="brief-scope-label" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All accounts</SelectItem>
                    <SelectItem value="personal">Personal accounts</SelectItem>
                    <SelectItem value="business">Business accounts</SelectItem>
                    {accounts.data?.map((a) => (
                      <SelectItem key={a.id} value={`account:${a.id}`}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              Figures are calculated locally. Generating sends period dates, merchant names,
              categories and calculated findings to {selectedModel}. Saved reports and their
              supporting transactions remain available offline.
            </p>
            <Button
              disabled={!ready || generate.isPending || !month || !accounts.data?.length}
              onClick={() => generate.mutate(input)}
            >
              {generate.isPending && <Loader2 className="size-4 animate-spin" />}
              {generate.isPending ? 'Writing your brief…' : 'Review this month'}
            </Button>
            {accounts.isError && <p role="alert">{errorMessage(accounts.error)}</p>}
            {accounts.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Sync a bunq account to create your first brief.
              </p>
            )}
          </div>
        )}
        {ai.data && !ready && (
          <p className="text-sm text-muted-foreground">
            {ai.data.blocked === 'local-only'
              ? 'Local-only mode is on.'
              : ai.data.blocked === 'no-model'
                ? 'Pick a Chat & analysis model.'
                : 'Add an API key for your AI provider.'}{' '}
            You can still read saved briefs.{' '}
            <Link to="/settings" search={{ tab: 'ai' }} className="underline">
              Open AI settings
            </Link>
          </p>
        )}
        {ai.isError && (
          <p role="alert" className="text-destructive">
            {errorMessage(ai.error)}
          </p>
        )}
        {generate.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(generate.error)} Your saved briefs are unchanged.
          </p>
        )}
        {id && report.isPending && <p>Loading brief…</p>}
        {id && report.isError && <p role="alert">{errorMessage(report.error)}</p>}
        {id && report.isSuccess && !data && (
          <p>This brief no longer exists. Choose another saved brief or create a new one.</p>
        )}
        {data && (
          <>
            <div className="space-y-3 border-b pb-5">
              <h3 className="text-xl font-medium">
                {monthLabel(data.snapshot.input.month, 'long')} · {data.snapshot.scopeLabel}
              </h3>
              <p className="text-xs text-muted-foreground">
                Saved {new Date(data.createdAt).toLocaleString()} · {data.model} ·{' '}
                {data.snapshot.partial ? 'Month to date' : 'Full month'}
              </p>
              <p className="text-xs text-muted-foreground">
                {period(data.snapshot.from, data.snapshot.to)}
                <br />
                Compared with {period(data.snapshot.previousFrom, data.snapshot.previousTo)}
              </p>
              {data.stale && (
                <p role="status" className="rounded-md bg-muted p-3 text-sm">
                  Data or the reporting day has changed since this brief was saved. Generate a fresh
                  revision to update it.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Regeneration sends updated calculated findings to {selectedModel} and saves a new
                revision.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={!ready || generate.isPending}
                  onClick={() => generate.mutate(data.snapshot.input)}
                >
                  {generate.isPending && <Loader2 className="size-4 animate-spin" />}
                  {generate.isPending ? 'Writing your brief…' : 'Regenerate brief'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={generate.isPending}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </Button>
              </div>
            </div>
            {data.snapshot.totals.map((t) => (
              <div key={t.currency} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  { label: 'Income', value: t.incomeCents, previous: t.previousIncomeCents },
                  { label: 'Spending', value: t.spendingCents, previous: t.previousSpendingCents },
                  { label: 'Net cash flow', value: t.netCents, previous: t.previousNetCents }
                ].map((metric) => (
                  <div key={metric.label} className="rounded-lg border p-4">
                    <p className="text-xs text-muted-foreground">
                      {metric.label} · {t.currency}
                    </p>
                    <p className="mt-2 text-xl font-semibold tabular-nums">
                      {formatMoney(metric.value, t.currency)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Previous {formatMoney(metric.previous, t.currency)}
                    </p>
                  </div>
                ))}
              </div>
            ))}
            <div className="space-y-5">
              <p className="eyebrow">AI explanation · check the supporting facts</p>
              {data.narrative.findings.map((finding, i) => (
                <article key={i} className="space-y-3 rounded-xl border bg-card p-5">
                  <h4 className="font-medium">{finding.title}</h4>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {finding.explanation}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {finding.factIds.map((factId) => {
                      const source = data.snapshot.facts.find((f) => f.id === factId)!
                      return (
                        <Button
                          key={factId}
                          variant="outline"
                          size="sm"
                          className="h-auto max-w-full whitespace-normal py-2 text-left"
                          onClick={() => setFact(source)}
                        >
                          {source.title} →
                        </Button>
                      )
                    })}
                  </div>
                </article>
              ))}
            </div>
            <details className="rounded-lg border p-4">
              <summary className="cursor-pointer text-sm font-medium">
                All calculated findings ({data.snapshot.facts.length})
              </summary>
              <div className="mt-4 space-y-4">
                {data.snapshot.facts.map((source) => (
                  <div key={source.id}>
                    <p className="text-sm font-medium">{source.title}</p>
                    <p className="my-1 text-sm text-muted-foreground">{source.detail}</p>
                    <Button variant="link" className="h-auto p-0" onClick={() => setFact(source)}>
                      View {source.transactionIds.length} supporting transactions
                    </Button>
                  </div>
                ))}
              </div>
            </details>
            <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              {data.snapshot.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
            {fact && (
              <Evidence key={fact.id} id={data.id} fact={fact} onClose={() => setFact(null)} />
            )}
          </>
        )}
        <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete this brief?</DialogTitle>
              <DialogDescription>
                This removes this saved revision and its evidence. Your bank transactions and other
                briefs are kept.
              </DialogDescription>
            </DialogHeader>
            {remove.isError && <p role="alert">{errorMessage(remove.error)}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Delete brief
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
