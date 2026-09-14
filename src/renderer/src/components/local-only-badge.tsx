import { Link } from '@tanstack/react-router'
import { Lock } from 'lucide-react'

/** Always visible. Links to the Privacy page, which explains and proves the claim. */
export function LocalOnlyBadge(): React.JSX.Element {
  return (
    <Link
      to="/privacy"
      className="flex items-start gap-2.5 rounded-lg border border-sidebar-border bg-sidebar-accent/40 px-3 py-2.5 text-[11px] leading-snug text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    >
      <Lock className="mt-0.5 size-3.5 shrink-0 text-positive" />
      <span>
        <span className="font-medium text-foreground">Local only.</span> No server stores your data.
      </span>
    </Link>
  )
}
