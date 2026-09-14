import { useState } from 'react'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import {
  LayoutDashboard,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck
} from 'lucide-react'
import { CommandPalette } from '@/components/command-palette'
import { LocalOnlyBadge } from '@/components/local-only-badge'
import { SyncIndicator } from '@/components/sync-indicator'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider
} from '@/components/ui/sidebar'
import { progressLabel, useBunqStatus, useSyncNow, useSyncProgress } from '@/hooks/use-sync'
import { cn } from '@/lib/utils'

const nav = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/privacy', label: 'Privacy', icon: ShieldCheck },
  { to: '/settings', label: 'Settings', icon: Settings }
] as const

const titles: Record<string, string> = {
  '/': 'Overview',
  '/chat': 'Chat',
  '/privacy': 'Privacy',
  '/settings': 'Settings'
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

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

function HeaderSync(): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const syncLabel = progressLabel(progress)
  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))

  return (
    <div className="flex items-center gap-2">
      {syncLabel ? (
        <span className="max-w-56 truncate text-xs text-muted-foreground">{syncLabel}</span>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        onClick={() => sync.mutate()}
        disabled={syncing || !status.data?.connected}
      >
        {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-3.5" />}
        Sync
      </Button>
    </div>
  )
}

function AppSidebar({ pathname }: { pathname: string }): React.JSX.Element {
  return (
    <Sidebar collapsible="none" className="w-52 border-r border-sidebar-border">
      <SidebarHeader className="drag-region h-14 justify-center p-0 pr-3 pl-[76px]">
        <Logo />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-1">
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map(({ to, label, icon: Icon }) => {
                const active = to === '/' ? pathname === '/' : pathname === to
                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild isActive={active} tooltip={label}>
                      <Link to={to}>
                        <Icon />
                        <span>{label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-2 p-3">
        <SyncIndicator />
        <LocalOnlyBadge />
      </SidebarFooter>
    </Sidebar>
  )
}

export function AppShell(): React.JSX.Element {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [commandOpen, setCommandOpen] = useState(false)
  const title = titles[pathname] ?? 'open-bunq'
  const isChat = pathname === '/chat'

  return (
    <SidebarProvider
      className="h-full min-h-0"
      style={{ '--sidebar-width': '13rem' } as React.CSSProperties}
    >
      <div className="app-backdrop" aria-hidden />
      <AppSidebar pathname={pathname} />
      <SidebarInset className="min-h-0 overflow-hidden">
        <header className="drag-region flex h-14 shrink-0 items-center gap-3 border-b border-border/60 px-4">
          <h1 className="text-sm font-medium tracking-tight">{title}</h1>
          <div className="no-drag ml-auto flex items-center gap-2">
            {pathname === '/' ? <HeaderSync /> : null}
            <Button
              variant="outline"
              size="sm"
              className="gap-2 text-muted-foreground"
              onClick={() => setCommandOpen(true)}
            >
              <Search className="size-3.5" />
              Search
              <Kbd>{isMac ? '⌘K' : 'Ctrl K'}</Kbd>
            </Button>
          </div>
        </header>
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col',
            isChat ? 'overflow-hidden' : 'overflow-y-auto px-6 pt-5 pb-8'
          )}
        >
          <Outlet />
        </div>
      </SidebarInset>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </SidebarProvider>
  )
}
