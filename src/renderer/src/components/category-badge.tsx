import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CATEGORIES, categoryLabel, type CategoryId } from '@shared/categories'
import { categoryColor } from '@/lib/category-colors'
import { cn } from '@/lib/utils'

/**
 * Category pill for a transaction row. Clicking opens a native select so the user can
 * re-label the counterparty; the override applies to every transaction with that name.
 */
export function CategoryBadge({
  category,
  counterparty,
  editable = true
}: {
  category: string
  counterparty: string
  editable?: boolean
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const set = useMutation({
    mutationFn: (next: CategoryId) =>
      window.openbunq.categories.setForCounterparty({ name: counterparty, category: next }),
    onSuccess: () => {
      setEditing(false)
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis'] })
    }
  })

  if (editing) {
    return (
      <select
        autoFocus
        className="rounded-md border border-input bg-popover px-1 py-0.5 text-[11px]"
        value={category}
        onBlur={() => setEditing(false)}
        onChange={(e) => set.mutate(e.target.value as CategoryId)}
        onClick={(e) => e.stopPropagation()}
      >
        {CATEGORIES.filter((c) => c.id !== 'transfers').map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    )
  }

  const locked = !editable || category === 'transfers' || !counterparty
  return (
    <button
      type="button"
      disabled={locked}
      onClick={(e) => {
        e.stopPropagation()
        setEditing(true)
      }}
      title={locked ? undefined : `Change category for ${counterparty}`}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors',
        !locked && 'hover:bg-accent hover:text-foreground'
      )}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ background: categoryColor(category) }}
      />
      <span className="truncate">{categoryLabel(category)}</span>
    </button>
  )
}
