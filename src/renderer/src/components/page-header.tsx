import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  children
}: {
  title?: string
  description?: string
  children?: React.ReactNode
}): React.JSX.Element | null {
  if (!title && !description && !children) return null
  return (
    <div className="mb-5 flex items-end justify-between gap-4 animate-fade-up">
      <div>
        {title ? (
          <h1 className="text-[22px] font-semibold leading-none tracking-tight">{title}</h1>
        ) : null}
        {description ? (
          <p className={cn('max-w-xl text-sm text-muted-foreground', title && 'mt-2')}>
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  )
}
