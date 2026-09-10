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

function Logo(): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 24 24" className="size-4 text-foreground" fill="none" aria-hidden>
        <path
          d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5L12 2.5Z"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="12" cy="12" r="2.5" fill="currentColor" />
      </svg>
      <span className="text-[13px] font-semibold tracking-tight">open-bunq</span>
    </div>
  )
}

export function AppShell(): React.JSX.Element {
  return (
    <div className="flex h-full">
      <div className="app-backdrop" aria-hidden />
      <aside className="flex w-52 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="drag-region flex h-14 items-center pl-[76px] pr-4">
          <Logo />
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-2 pt-2">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className={cn(
                'group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-muted-foreground transition-colors',
                'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
              )}
              activeProps={{
                className: 'bg-sidebar-accent text-foreground font-medium is-active'
              }}
              activeOptions={{ exact: to === '/' }}
            >
              <Icon className="size-4 text-muted-foreground transition-colors group-hover:text-foreground group-[.is-active]:text-foreground" />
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
        <div className="flex-1 overflow-y-auto px-8 pb-10">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
