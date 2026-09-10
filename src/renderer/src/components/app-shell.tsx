import { Link, Outlet } from '@tanstack/react-router'
import { LayoutDashboard, MessageSquare, Settings, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LocalOnlyBadge } from './local-only-badge'
import { SyncIndicator } from './sync-indicator'

const nav = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/privacy', label: 'Privacy', icon: ShieldCheck },
  { to: '/settings', label: 'Settings', icon: Settings }
] as const

export function AppShell(): React.JSX.Element {
  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
        <div className="drag-region flex h-14 items-center pl-20 pr-4 text-sm font-semibold tracking-tight">
          open-bunq
        </div>
        <nav className="flex flex-1 flex-col gap-1 p-2">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors',
                'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
              )}
              activeProps={{
                className: 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
              }}
              activeOptions={{ exact: to === '/' }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <SyncIndicator />
        <div className="p-3">
          <LocalOnlyBadge />
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="drag-region h-14 shrink-0" />
        <div className="flex-1 overflow-y-auto px-8 pb-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
