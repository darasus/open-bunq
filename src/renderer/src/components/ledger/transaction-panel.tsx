import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, ChevronDown, ChevronUp, Filter, X } from 'lucide-react'
import type { AccountRow, TransactionRow as Tx } from '@shared/ipc'
import { CATEGORIES, categoryLabel, type CategoryId } from '@shared/categories'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { categoryColor } from '@/lib/category-colors'
import { formatLongDate, formatTime } from '@/lib/dates'
import { errorMessage, formatIban, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3 py-2 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  )
}

/** Right-hand detail pane for the selected transaction. Slides in; Esc closes, ↑↓ step. */
export function TransactionPanel({
  tx,
  account,
  onClose,
  onStep,
  onFilterCounterparty
}: {
  tx: Tx
  account?: AccountRow
  onClose: () => void
  onStep: (dir: 1 | -1) => void
  onFilterCounterparty: (name: string) => void
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const setCategory = useMutation({
    mutationFn: (next: CategoryId) =>
      window.openbunq.categories.setForCounterparty({ name: tx.counterpartyName, category: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis'] })
      void queryClient.invalidateQueries({ queryKey: ['category-review'] })
      void queryClient.invalidateQueries({ queryKey: ['categorization'] })
    }
  })
  const income = tx.amountCents > 0 && !tx.internal
  const canRecategorise = !tx.internal && Boolean(tx.counterpartyName)

  return (
    <aside
      key={tx.id}
      className="flex h-full w-[clamp(312px,32vw,360px)] shrink-0 flex-col border-l border-border/60 bg-background animate-slide-in-right"
      aria-label="Transaction details"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border/60 px-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-xs" variant="ghost" onClick={() => onStep(-1)} aria-label="Previous">
              <ChevronUp />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Previous <Kbd>K</Kbd>
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-xs" variant="ghost" onClick={() => onStep(1)} aria-label="Next">
              <ChevronDown />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Next <Kbd>J</Kbd>
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={onClose}
              aria-label="Close"
              className="ml-auto"
            >
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Close <Kbd>Esc</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-8">
        <div className="break-words text-[15px] font-semibold tracking-tight">
          {tx.counterpartyName || '—'}
        </div>
        <div
          className={cn(
            'display mt-2 text-[28px] leading-none font-semibold',
            income && 'text-positive',
            tx.internal && 'text-muted-foreground'
          )}
        >
          {income ? '+' : ''}
          {formatMoney(tx.amountCents, tx.currency)}
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          {formatLongDate(tx.createdAt)} · {formatTime(tx.createdAt)}
        </div>

        {tx.internal ? (
          <div className="mt-4 flex items-start gap-2 rounded-md bg-accent/60 px-3 py-2 text-xs text-muted-foreground">
            <ArrowLeftRight className="mt-0.5 size-3.5 shrink-0" />
            Transfer between your own accounts. Not counted as income or spending.
          </div>
        ) : null}

        <dl className="mt-5 divide-y divide-border/60 border-y border-border/60">
          <Field label="Category">
            {canRecategorise ? (
              <Select
                value={tx.category}
                onValueChange={(value) => setCategory.mutate(value as CategoryId)}
                disabled={setCategory.isPending}
              >
                <SelectTrigger
                  size="sm"
                  className="-my-1 h-6 gap-1.5 border-transparent bg-transparent px-1.5 text-xs shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent"
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: categoryColor(tx.category) }}
                  />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.filter((c) => c.id !== 'transfers').map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-1.5 rounded-full"
                  style={{ background: categoryColor(tx.category) }}
                />
                {categoryLabel(tx.category)}
              </span>
            )}
            {setCategory.isError && (
              <p role="alert" className="text-destructive">
                {errorMessage(setCategory.error)}
              </p>
            )}
            {canRecategorise ? (
              <p className="mt-1 text-[11px] text-muted-foreground/70">
                Applies to every payment with this counterparty.
              </p>
            ) : null}
          </Field>
          <Field label="Account">{account?.name ?? '—'}</Field>
          {tx.description ? (
            <Field label="Description">
              <span className="select-text break-words">{tx.description}</span>
            </Field>
          ) : null}
          {tx.counterpartyIban ? (
            <Field label="IBAN">
              <span className="select-text font-mono text-[11px]">
                {formatIban(tx.counterpartyIban)}
              </span>
            </Field>
          ) : null}
          <Field label="Type">
            <span className="text-muted-foreground">
              {tx.type}
              {tx.subType ? ` · ${tx.subType}` : ''}
            </span>
          </Field>
          {tx.balanceAfterCents !== null ? (
            <Field label="Balance after">
              <span className="num">{formatMoney(tx.balanceAfterCents, tx.currency)}</span>
            </Field>
          ) : null}
        </dl>

        {tx.counterpartyName ? (
          <Button
            variant="outline"
            size="sm"
            className="mt-5 h-7 max-w-full gap-2 text-xs"
            onClick={() => onFilterCounterparty(tx.counterpartyName)}
          >
            <Filter className="size-3.5" />
            <span className="truncate">All payments with {tx.counterpartyName}</span>
          </Button>
        ) : null}
      </div>
    </aside>
  )
}
