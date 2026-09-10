export function PageHeader({
  title,
  eyebrow,
  description,
  children
}: {
  title: string
  eyebrow?: string
  description?: string
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 animate-fade-up">
      <div>
        {eyebrow ? <div className="eyebrow mb-1.5">{eyebrow}</div> : null}
        <h1 className="text-[26px] font-semibold leading-none tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children}
    </div>
  )
}
