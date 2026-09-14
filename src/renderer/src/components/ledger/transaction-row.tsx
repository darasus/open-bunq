import { useEffect, useRef } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import type { TransactionRow as Tx } from '@shared/ipc'
import { categoryLabel } from '@shared/categories'
import { categoryColor } from '@/lib/category-colors'
import { formatTime } from '@/lib/dates'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Column template shared by the rows and the header so everything lines up. */
export function gridCols(showAccount: boolean): string {
  return showAccount
    ? 'grid-cols-[52px_minmax(150px,1fr)_minmax(0,1.5fr)_150px_140px_120px]'
    : 'grid-cols-[52px_minmax(150px,1fr)_minmax(0,1.5fr)_150px_120px]'
}

export function TransactionRow({
  tx,
  accountName,
  showAccount,
  selected,
  onSelect
}: {
  tx: Tx
  accountName?: string
  showAccount: boolean
  selected: boolean
  onSelect: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const income = tx.amountCents > 0 && !tx.internal
  return (
    <div
      ref={ref}
      role="row"
      tabIndex={-1}
      data-selected={selected}
      onClick={onSelect}
      className={cn(
        // scroll-mt keeps a keyboard-selected row clear of the pinned day header above it.
        'row grid h-9 scroll-mt-8 cursor-default px-5 text-[13px]',
        gridCols(showAccount)
      )}
    >
      <span className="num text-[11px] text-muted-foreground/70">{formatTime(tx.createdAt)}</span>
      <span className="flex min-w-0 items-center gap-1.5 pr-3">
        <span className="truncate font-medium text-foreground/95">
          {tx.counterpartyName || '—'}
        </span>
        {tx.internal ? (
          <ArrowLeftRight
            className="size-3 shrink-0 text-muted-foreground/70"
            aria-label="Transfer between your own accounts"
          />
        ) : null}
      </span>
      <span className="truncate pr-3 text-xs text-muted-foreground">{tx.description}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: categoryColor(tx.category) }}
        />
        <span className="truncate">{categoryLabel(tx.category)}</span>
      </span>
      {showAccount ? (
        <span className="truncate pr-3 text-xs text-muted-foreground">{accountName ?? ''}</span>
      ) : null}
      <span
        className={cn(
          'num text-right',
          income && 'text-positive',
          tx.internal && 'text-muted-foreground'
        )}
      >
        {income ? '+' : ''}
        {formatMoney(tx.amountCents, tx.currency)}
      </span>
    </div>
  )
}
