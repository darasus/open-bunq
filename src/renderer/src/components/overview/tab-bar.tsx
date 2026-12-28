import { cn } from '@/lib/utils'

/**
 * Underlined tabs on a hairline, Linear-style. Arrow keys move between tabs, as the
 * WAI-ARIA tabs pattern expects.
 */
export function TabBar<T extends string>({
  value,
  onChange,
  tabs,
  actions,
  className
}: {
  value: T
  onChange: (next: T) => void
  tabs: { value: T; label: string; count?: number | null }[]
  /** Right-aligned controls on the same hairline, outside the tab list. */
  actions?: React.ReactNode
  className?: string
}): React.JSX.Element {
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const index = tabs.findIndex((t) => t.value === value)
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
    onChange(next.value)
    document.getElementById(`tab-${next.value}`)?.focus()
  }
  return (
    <div className={cn('flex h-10 items-end border-b border-border/60', className)}>
      <div role="tablist" onKeyDown={onKeyDown} className="flex h-10 items-end gap-3 lg:gap-5">
        {tabs.map((t) => {
          const active = t.value === value
          return (
            <button
              key={t.value}
              id={`tab-${t.value}`}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(t.value)}
              className={cn(
                '-mb-px flex h-10 items-center gap-1.5 border-b-2 text-xs lg:text-[13px] transition-colors outline-none focus-visible:text-foreground',
                active
                  ? 'border-blue font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
              {t.count != null ? (
                <span className="num hidden lg:inline text-[11px] text-muted-foreground/70">
                  {t.count.toLocaleString('nl-NL')}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {actions ? <div className="ml-auto flex items-center gap-1 pb-1.5">{actions}</div> : null}
    </div>
  )
}
