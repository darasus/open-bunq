import { Loader2 } from 'lucide-react'
import { progressLabel, useSyncProgress } from '@/hooks/use-sync'
import { cn } from '@/lib/utils'

/** Small status line for the sidebar. Mounted once so the progress subscription is always live. */
export function SyncIndicator(): React.JSX.Element | null {
  const progress = useSyncProgress()
  const label = progressLabel(progress)
  if (!label) return null
  const failed = progress?.phase === 'error'
  return (
    <div className="mx-3 mb-1 flex items-start gap-2 px-1 py-2 text-[11px] leading-snug text-muted-foreground">
      {!failed ? <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" /> : null}
      <span className={cn(failed && 'text-destructive')}>{label}</span>
    </div>
  )
}
