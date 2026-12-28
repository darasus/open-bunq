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
  return cn(
    'grid-cols-[minmax(0,1fr)_auto]',
    '@min-[430px]:grid-cols-[48px_minmax(0,1fr)_110px]',
    '@min-[510px]:grid-cols-[48px_minmax(0,1fr)_130px_110px]',
    '@min-[660px]:grid-cols-[48px_minmax(0,1fr)_minmax(0,1.1fr)_140px_110px]',
    showAccount && '@min-[820px]:grid-cols-[48px_minmax(0,1fr)_minmax(0,1.2fr)_140px_120px_120px]'
  )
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
      aria-selected={selected}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      data-selected={selected}
      onClick={onSelect}
      className={cn(
        // scroll-mt keeps a keyboard-selected row clear of the pinned day header above it.
        'row grid h-10 scroll-mt-8 cursor-default rounded-md px-3 focus-visible:outline-2 text-[13px]',
        gridCols(showAccount)
      )}
    >
      <span className="num hidden @min-[430px]:block text-[11px] text-muted-foreground">
        {formatTime(tx.createdAt)}
      </span>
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
      <span className="hidden @min-[660px]:block truncate pr-3 text-xs text-muted-foreground">
        {tx.description}
      </span>
      <span className="hidden @min-[510px]:flex min-w-0 items-center gap-1.5 pr-2 text-xs text-muted-foreground">
        <span
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: categoryColor(tx.category) }}
        />
        <span className="truncate">{categoryLabel(tx.category)}</span>
      </span>
      {showAccount ? (
        <span className="hidden @min-[820px]:block truncate pr-3 text-xs text-muted-foreground">
          {accountName ?? ''}
        </span>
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
