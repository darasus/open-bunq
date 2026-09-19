import { useState } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Target, Plus } from 'lucide-react'
import { CATEGORIES, categoryLabel, type CategoryId } from '@shared/categories'
import { parseBudgetAmount, type BudgetProgress, type BudgetQuery } from '@shared/budgets'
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
import { monthKey, monthLabel } from '@/hooks/use-analysis'
import { errorMessage, formatDate, formatMoney } from '@/lib/format'

function Editor({
  query,
  category,
  budget,
  onClose,
  onSaved
}: {
  query: BudgetQuery
  category?: CategoryId
  budget?: BudgetProgress
  onClose: () => void
  onSaved: () => Promise<void>
}): React.JSX.Element {
  const [selected, setSelected] = useState<CategoryId>(budget?.category ?? category ?? 'groceries')
  const [amount, setAmount] = useState(budget ? (budget.limitCents / 100).toFixed(2) : '')
  const cents = parseBudgetAmount(amount)
  const save = useMutation({
    mutationFn: () =>
      window.openbunq.budgets.save({ ...query, category: selected, limitCents: cents! }),
    onSuccess: async () => {
      await onSaved()
      onClose()
    }
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{budget ? 'Edit monthly limit' : 'Set a category budget'}</DialogTitle>
          <DialogDescription>
            {monthLabel(query.month, 'long')} · {query.currency}. Applies to this month and scope
            only. Saving an existing category replaces its limit.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (cents) save.mutate()
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <label id="budget-category-label" className="text-sm">
              Category
            </label>
            <Select
              value={selected}
              disabled={!!budget}
              onValueChange={(v) => setSelected(v as CategoryId)}
            >
              <SelectTrigger aria-labelledby="budget-category-label" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-2 text-sm">
            Monthly limit ({query.currency})
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="500.00"
              autoFocus
              aria-invalid={!!amount && !cents}
            />
          </label>
          {amount && !cents && (
            <p className="text-xs text-destructive">
              Enter a positive amount with up to two decimal places, without thousands separators.
            </p>
          )}
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(save.error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!cents || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save budget'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Payments({
  query,
  category,
  onClose
}: {
  query: BudgetQuery
  category: CategoryId
  onClose: () => void
}): React.JSX.Element {
  const [offset, setOffset] = useState(0)
  const payments = useQuery({
    queryKey: ['analysis', 'budget-payments', query, category, offset],
    queryFn: () => window.openbunq.budgets.payments({ ...query, category, offset })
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
          <DialogTitle>{categoryLabel(category)} spending</DialogTitle>
          <DialogDescription>
            {monthLabel(query.month, 'long')} · {query.currency}. Outgoing payments counted in this
            scope; internal transfers excluded.
          </DialogDescription>
        </DialogHeader>
        {payments.isPending ? (
          <p>Loading payments…</p>
        ) : payments.isError ? (
          <p role="alert">{errorMessage(payments.error)}</p>
        ) : (
          <>
            <div className="divide-y">
              {payments.data.rows.map((p) => (
                <div key={p.id} className="flex justify-between gap-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{p.counterpartyName}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(p.createdAt)} · {p.accountName}
                    </p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {p.description}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatMoney(p.amountCents, query.currency)}
                  </span>
                </div>
              ))}
            </div>
            {!payments.data.total && (
              <p className="text-sm text-muted-foreground">
                No outgoing payments in this category for the selected month.
              </p>
            )}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>
                {payments.data.total
                  ? `${offset + 1}–${Math.min(offset + 50, payments.data.total)}`
                  : '0'}{' '}
                of {payments.data.total}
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
                  disabled={offset + 50 >= payments.data.total}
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

export function BudgetsPage(): React.JSX.Element {
  const search = useSearch({ from: '/budgets' })
  return <Budgets key={`${search.account ?? ''}:${search.scope ?? ''}`} {...search} />
}
function Budgets({
  account,
  scope
}: {
  account?: number
  scope?: 'personal' | 'business'
}): React.JSX.Element {
  useSyncProgress()
  const client = useQueryClient()
  const [month, setMonth] = useState(monthKey(new Date()))
  const [scopeValue, setScopeValue] = useState(account ? `account:${account}` : (scope ?? 'all'))
  const [currency, setCurrency] = useState<string>()
  const [editor, setEditor] = useState<{ category?: CategoryId; budget?: BudgetProgress } | null>(
    null
  )
  const [selected, setSelected] = useState<CategoryId | null>(null)
  const [remove, setRemove] = useState<BudgetProgress | null>(null)
  const [notice, setNotice] = useState('')
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list()
  })
  const scopedAccounts = (accounts.data ?? []).filter((a) =>
    scopeValue.startsWith('account:')
      ? a.id === Number(scopeValue.slice(8))
      : scopeValue === 'all' || a.label === scopeValue
  )
  const selectedCurrency =
    currency ??
    (scopedAccounts.some((a) => a.currency === 'EUR')
      ? 'EUR'
      : (scopedAccounts[0]?.currency ?? 'EUR'))
  const query: BudgetQuery = {
    month,
    currency: selectedCurrency,
    scope: scopeValue.startsWith('account:')
      ? { accountId: Number(scopeValue.slice(8)) }
      : scopeValue === 'all'
        ? {}
        : { label: scopeValue as 'personal' | 'business' }
  }
  const validMonth = /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month)
  const overview = useQuery({
    queryKey: ['analysis', 'budgets', query],
    queryFn: () => window.openbunq.budgets.overview(query),
    enabled: validMonth && accounts.isSuccess
  })
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ['analysis', 'budgets'] })
    await client.invalidateQueries({ queryKey: ['analysis', 'budget-payments'] })
  }
  const copy = useMutation({
    mutationFn: () => window.openbunq.budgets.copyPrevious(query),
    onSuccess: async (n) => {
      await refresh()
      setNotice(
        n
          ? `Copied ${n} missing ${n === 1 ? 'limit' : 'limits'} from the previous month.`
          : 'No missing limits to copy. Existing limits were kept.'
      )
    }
  })
  const deletion = useMutation({
    mutationFn: (id: number) => window.openbunq.budgets.delete(id),
    onSuccess: async () => {
      await refresh()
      setRemove(null)
      setNotice('Budget removed. Transactions are unchanged.')
    }
  })
  const data = overview.data
  const currencies = [
    ...new Set([
      selectedCurrency,
      ...scopedAccounts.map((a) => a.currency),
      ...(data?.currencies ?? [])
    ])
  ].sort()
  const changeContext = () => {
    setEditor(null)
    setSelected(null)
    setRemove(null)
    setNotice('')
    copy.reset()
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-8 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-muted-foreground">
              <Target className="size-4" />
              <span className="eyebrow">Monthly limits</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">Category budgets</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Set spending limits and see what’s left in each category.
            </p>
          </div>
          <Button
            disabled={!validMonth || !scopedAccounts.length || copy.isPending}
            onClick={() => setEditor({})}
          >
            <Plus className="size-4" />
            Add budget
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-2 text-sm">
            Month
            <Input
              type="month"
              min="2000-01"
              max="2100-12"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value)
                changeContext()
              }}
              disabled={copy.isPending}
            />
          </label>
          <div className="space-y-2">
            <label id="budgets-scope-label" className="text-sm">
              Accounts
            </label>
            <Select
              value={scopeValue}
              disabled={copy.isPending}
              onValueChange={(v) => {
                setScopeValue(v)
                setCurrency(undefined)
                changeContext()
              }}
            >
              <SelectTrigger aria-labelledby="budgets-scope-label" className="w-60">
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
          <div className="space-y-2">
            <label id="budgets-currency-label" className="text-sm">
              Currency
            </label>
            <Select
              value={selectedCurrency}
              disabled={copy.isPending}
              onValueChange={(v) => {
                setCurrency(v)
                changeContext()
              }}
            >
              <SelectTrigger aria-labelledby="budgets-currency-label" className="w-28">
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
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Limits are separate for each month, scope and currency. Spending follows current account
          labels and categories. No automatic rollover.
        </p>
        {!validMonth && (
          <p className="text-sm text-muted-foreground">Choose a valid month to view budgets.</p>
        )}
        {accounts.isError && (
          <p role="alert" className="text-destructive">
            {errorMessage(accounts.error)}
          </p>
        )}
        {validMonth && overview.isPending ? (
          <p className="text-sm text-muted-foreground">Loading budgets…</p>
        ) : overview.isError ? (
          <p role="alert" className="text-destructive">
            {errorMessage(overview.error)}
          </p>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  ['Total limits', data.limitCents],
                  ['Spent in budgeted categories', data.budgetedSpentCents],
                  ['Spent without a budget', data.totalSpentCents - data.budgetedSpentCents]
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border p-4">
                    <p className="text-xs text-muted-foreground">
                      {label} · {selectedCurrency}
                    </p>
                    <p className="mt-2 text-xl font-semibold tabular-nums">
                      {formatMoney(Number(value), selectedCurrency)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-medium">
                  {monthLabel(month, 'long')} · {data.scopeLabel}
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={copy.isPending || !scopedAccounts.length}
                  onClick={() => copy.mutate()}
                >
                  {copy.isPending ? 'Copying…' : 'Copy missing limits from previous month'}
                </Button>
              </div>
              {notice && (
                <p role="status" className="text-sm text-muted-foreground">
                  {notice}
                </p>
              )}
              {copy.isError && (
                <p role="alert" className="text-destructive">
                  {errorMessage(copy.error)}
                </p>
              )}
              {!data.budgets.length && (
                <div className="rounded-xl border p-8 text-center">
                  <h3 className="font-medium">No budgets for this month and scope</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Add a category limit or copy the previous month’s limits to get started.
                  </p>
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                {data.budgets.map((b) => {
                  const percent = Math.round((b.spentCents / b.limitCents) * 100)
                  return (
                    <article key={b.id} className="space-y-4 rounded-xl border bg-card p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h4 className="font-medium">{categoryLabel(b.category)}</h4>
                        <span
                          className={`text-xs ${b.status === 'over' ? 'text-destructive' : 'text-muted-foreground'}`}
                        >
                          {b.status === 'over'
                            ? 'Over budget'
                            : b.status === 'at'
                              ? 'Limit reached'
                              : b.status === 'near'
                                ? 'Near limit'
                                : 'Within budget'}
                        </span>
                      </div>
                      <div>
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium tabular-nums">
                            {formatMoney(b.spentCents, selectedCurrency)} spent
                          </span>
                          <span className="text-xs text-muted-foreground">
                            of {formatMoney(b.limitCents, selectedCurrency)} · {percent}%
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`${categoryLabel(b.category)} budget usage`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.min(100, percent)}
                          aria-valuetext={`${percent}% used`}
                          className="h-2 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className={`h-full rounded-full ${b.status === 'over' ? 'bg-destructive' : b.status === 'near' || b.status === 'at' ? 'bg-warning' : 'bg-blue'}`}
                            style={{ width: `${Math.min(100, percent)}%` }}
                          />
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {formatMoney(Math.abs(b.remainingCents), selectedCurrency)}{' '}
                          {b.remainingCents < 0 ? 'over the limit' : 'remaining'} · {b.payments}{' '}
                          payments
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => setSelected(b.category)}>
                          View payments
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit ${categoryLabel(b.category)} budget`}
                          onClick={() => setEditor({ budget: b })}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${categoryLabel(b.category)} budget`}
                          onClick={() => {
                            deletion.reset()
                            setRemove(b)
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
              {!!data.unbudgeted.length && (
                <section className="space-y-3">
                  <h3 className="font-medium">Spending without a budget</h3>
                  <div className="divide-y rounded-xl border px-5">
                    {data.unbudgeted.map((c) => (
                      <div
                        key={c.category}
                        className="flex flex-wrap items-center justify-between gap-3 py-4"
                      >
                        <div>
                          <p className="text-sm font-medium">{categoryLabel(c.category)}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {formatMoney(c.spentCents, selectedCurrency)} · {c.payments} payments
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`View ${categoryLabel(c.category)} payments`}
                            onClick={() => setSelected(c.category)}
                          >
                            View payments
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Budget for ${categoryLabel(c.category)}`}
                            onClick={() => setEditor({ category: c.category })}
                          >
                            Set budget
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                {data.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
              {!scopedAccounts.length && (
                <Button asChild variant="outline" className="self-start">
                  <Link to="/settings">Open Settings</Link>
                </Button>
              )}
            </>
          )
        )}
        {editor && (
          <Editor query={query} {...editor} onClose={() => setEditor(null)} onSaved={refresh} />
        )}
        {selected && (
          <Payments
            key={selected}
            query={query}
            category={selected}
            onClose={() => setSelected(null)}
          />
        )}
        <Dialog
          open={!!remove}
          onOpenChange={(open) => {
            if (!open && !deletion.isPending) setRemove(null)
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remove this budget?</DialogTitle>
              <DialogDescription>
                Remove the {remove ? categoryLabel(remove.category) : ''} limit for{' '}
                {validMonth ? monthLabel(month, 'long') : month}. Other months and bank transactions
                are kept.
              </DialogDescription>
            </DialogHeader>
            {deletion.isError && <p role="alert">{errorMessage(deletion.error)}</p>}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={deletion.isPending}
                onClick={() => setRemove(null)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deletion.isPending}
                onClick={() => remove && deletion.mutate(remove.id)}
              >
                Remove budget
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
