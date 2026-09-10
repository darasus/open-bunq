import { Link } from '@tanstack/react-router'
import { Lock } from 'lucide-react'

/** Always visible. Links to the Privacy page, which explains and proves the claim. */
export function LocalOnlyBadge(): React.JSX.Element {
  return (
    <Link
      to="/privacy"
      className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-xs text-muted-foreground hover:text-foreground"
    >
      <Lock className="size-3.5 shrink-0 text-emerald-600" />
      <span>
        <span className="font-medium text-foreground">Local only.</span> No server stores your data.
      </span>
    </Link>
  )
}
