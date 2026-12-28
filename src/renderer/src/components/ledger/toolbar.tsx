import { RotateCcw, Search, X } from 'lucide-react'
import { CATEGORIES } from '@shared/categories'
import type { TransactionFlow } from '@shared/ipc'
import { DEFAULT_FILTERS, FLOWS, PERIODS, type LedgerFilters } from './filters'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { monthKey, monthLabel } from '@/hooks/use-analysis'

export function LedgerToolbar({
  filters,
  onChange
}: {
  filters: LedgerFilters
  onChange: (filters: LedgerFilters) => void
}): React.JSX.Element {
  const { search, flow, category, counterparty, period } = filters
  const filtered = search || category || flow || counterparty !== undefined || period !== 'month'
  const now = new Date()
  const months = Array.from({ length: 12 }, (_, index) =>
    monthKey(new Date(now.getFullYear(), now.getMonth() - index - 2, 1))
  )
  const trigger =
    'min-w-0 w-full gap-1.5 px-2.5 text-xs [&_[data-slot=select-value]]:block [&_[data-slot=select-value]]:truncate'
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_1.15fr_auto] gap-2 @min-[520px]:grid-cols-[1fr_1fr_1.2fr_auto] @min-[710px]:grid-cols-[1fr_136px_134px_160px_auto]">
        <div className="group col-span-2 flex h-8 min-w-0 @min-[520px]:col-span-4 @min-[710px]:col-span-1 items-center gap-2 rounded-md border border-input bg-input/20 px-2.5 text-xs transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            id="ledger-search"
            type="text"
            aria-label="Search transactions"
            value={search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (search) onChange({ ...filters, search: '' })
                else event.currentTarget.blur()
              }
            }}
            placeholder="Search transactions"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onChange({ ...filters, search: '' })}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <Kbd className="h-4 min-w-4 group-focus-within:hidden">/</Kbd>
          )}
        </div>
        <Select
          value={period}
          onValueChange={(value) =>
            onChange({ ...filters, period: value as LedgerFilters['period'] })
          }
        >
          <SelectTrigger
            aria-label="Period"
            size="sm"
            className={`${trigger} col-start-1 row-start-2 @min-[710px]:col-start-auto @min-[710px]:row-auto`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
            {months.map((m) => (
              <SelectItem key={m} value={m}>
                {monthLabel(m, 'long')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={flow ?? 'all'}
          onValueChange={(value) =>
            onChange({
              ...filters,
              flow: value === 'all' ? undefined : (value as TransactionFlow),
              category: value === 'transfers' ? undefined : category
            })
          }
        >
          <SelectTrigger
            aria-label="Payment type"
            size="sm"
            className={`${trigger} col-span-2 @min-[520px]:col-span-1`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All activity</SelectItem>
            {Object.entries(FLOWS).map(([id, label]) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={category ?? 'all'}
          disabled={flow === 'transfers'}
          onValueChange={(value) =>
            onChange({ ...filters, category: value === 'all' ? undefined : value })
          }
        >
          <SelectTrigger
            aria-label="Filter by category"
            size="sm"
            className={`${trigger} col-span-3 @min-[520px]:col-span-1`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">All categories</SelectItem>
            {CATEGORIES.filter((c) => c.id !== 'transfers').map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          title="Reset filters"
          aria-label="Reset filters"
          className="col-start-3 row-start-1 text-muted-foreground @min-[520px]:col-auto @min-[520px]:row-auto"
          disabled={!filtered}
          onClick={() => onChange(DEFAULT_FILTERS)}
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>
      {counterparty !== undefined && (
        <Button
          size="xs"
          variant="secondary"
          className="max-w-full"
          aria-label="Remove merchant filter"
          onClick={() => onChange({ ...filters, counterparty: undefined })}
        >
          <span className="truncate">{counterparty || 'Unnamed merchant'}</span>
          <X />
        </Button>
      )}
    </div>
  )
}
