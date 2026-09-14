import { useState } from 'react'
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  LayoutDashboard,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2
} from 'lucide-react'
import type { AccountLabel, AccountRow } from '@shared/ipc'
import { CommandPalette } from '@/components/command-palette'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useActiveChatId, useChats, useDeleteChat, useNewChat } from '@/hooks/use-chats'
import {
  progressLabel,
  queryKeys,
  useBunqStatus,
  useSyncNow,
  useSyncProgress
} from '@/hooks/use-sync'
import { formatMoney } from '@/lib/format'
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

/** The overview's account scope, read from the URL wherever the shell happens to be. */
function useOverviewScope(): { account?: number; scope?: AccountLabel } {
  return useRouterState({
    select: (s) => {
      const search = s.location.search as Record<string, unknown>
      return {
        account: typeof search.account === 'number' ? search.account : undefined,
        scope:
          search.scope === 'personal' || search.scope === 'business'
            ? (search.scope as AccountLabel)
            : undefined
      }
    }
  })
}

function Logo(): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 24 24" className="size-[15px] text-foreground" fill="none" aria-hidden>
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

function NavItem({
  to,
  label,
  icon: Icon,
  active
}: {
  to: (typeof nav)[number]['to']
  label: string
  icon: typeof LayoutDashboard
  active: boolean
}): React.JSX.Element {
  return (
    <Link
      to={to}
      search={to === '/' || to === '/chat' ? {} : undefined}
      data-active={active}
      className="flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-foreground"
    >
      <Icon className="size-[15px]" strokeWidth={1.75} />
      <span>{label}</span>
    </Link>
  )
}

function AccountItem({
  account,
  active,
  onClick
}: {
  account: AccountRow
  active: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      data-active={active}
      title={account.iban ?? account.name}
      className="group flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-foreground"
    >
      <span
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          account.label === 'business' ? 'bg-violet' : 'bg-blue',
          !active && 'opacity-60 group-hover:opacity-100'
        )}
      />
      <span className="min-w-0 flex-1 truncate">{account.name}</span>
      <span className="num shrink-0 text-[11px] text-muted-foreground/80 group-data-[active=true]:text-foreground/80">
        {formatMoney(account.balanceCents, account.currency)}
      </span>
    </button>
  )
}

function AccountsGroup(): React.JSX.Element | null {
  const status = useBunqStatus()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list(),
    enabled: status.data?.connected === true
  })
  const navigate = useNavigate()
  const { account, scope } = useOverviewScope()

  const active = (accounts.data ?? []).filter((a) => a.status === 'ACTIVE')
  if (active.length === 0) return null
  const labels: AccountLabel[] = ['personal', 'business']
  const hasBoth = new Set(active.map((a) => a.label)).size > 1

  const goAccount = (id: number): void => {
    void navigate({ to: '/', search: account === id ? {} : { account: id } })
  }
  const goScope = (label: AccountLabel): void => {
    void navigate({ to: '/', search: scope === label && !account ? {} : { scope: label } })
  }

  return (
    <div className="mt-5 px-2">
      <div className="eyebrow mb-1.5 px-2">Accounts</div>
      {labels.map((label) => {
        const rows = active.filter((a) => a.label === label)
        if (rows.length === 0) return null
        return (
          <div key={label} className="mb-2">
            {hasBoth ? (
              <button
                type="button"
                onClick={() => goScope(label)}
                data-active={scope === label && !account}
                className="flex h-6 w-full items-center rounded-md px-2 text-[11px] font-medium text-muted-foreground/80 transition-colors hover:text-foreground data-[active=true]:text-foreground"
              >
                {label === 'personal' ? 'Personal' : 'Business'}
              </button>
            ) : null}
            <div className="space-y-px">
              {rows.map((a) => (
                <AccountItem
                  key={a.id}
                  account={a}
                  active={account === a.id}
                  onClick={() => goAccount(a.id)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ChatItem({
  title,
  active,
  onOpen,
  onDelete
}: {
  title: string
  active: boolean
  onOpen: () => void
  onDelete: () => void
}): React.JSX.Element {
  return (
    <div
      role="button"
      tabIndex={0}
      data-active={active}
      title={title}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      className="group flex h-7 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-foreground"
    >
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <button
        type="button"
        aria-label="Delete chat"
        onClick={(event) => {
          event.stopPropagation()
          onDelete()
        }}
        className="shrink-0 rounded-sm text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  )
}

function ChatsGroup(): React.JSX.Element {
  const chats = useChats()
  const activeId = useActiveChatId()
  const navigate = useNavigate()
  const newChat = useNewChat()
  const remove = useDeleteChat()
  const rows = chats.data ?? []

  return (
    <div className="mt-5 px-2">
      <div className="mb-1 flex h-6 items-center justify-between pl-2">
        <span className="eyebrow">Chats</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              onClick={newChat}
              aria-label="New chat"
            >
              <Plus />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">New chat</TooltipContent>
        </Tooltip>
      </div>
      {rows.length === 0 ? (
        <p className="px-2 py-1 text-[11px] text-muted-foreground/70">No chats yet.</p>
      ) : (
        <div className="space-y-px">
          {rows.map((chat) => (
            <ChatItem
              key={chat.id}
              title={chat.title}
              active={chat.id === activeId}
              onOpen={() => void navigate({ to: '/chat', search: { id: chat.id } })}
              onDelete={() => remove.mutate(chat.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function SyncStatus(): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const label = progressLabel(progress)
  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))
  const failed = progress?.phase === 'error'
  const connected = status.data?.connected === true

  return (
    <div className="flex items-start gap-2 px-2 text-[11px] leading-snug text-muted-foreground">
      {syncing ? (
        <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin" />
      ) : (
        <span
          className={cn(
            'mt-[5px] size-1.5 shrink-0 rounded-full',
            failed ? 'bg-negative' : connected ? 'bg-positive' : 'bg-muted-foreground/50'
          )}
        />
      )}
      <span className={cn('min-w-0 truncate', failed && 'text-destructive')}>
        {label
          ? label
          : !connected
            ? 'Not connected'
            : status.data?.lastSyncedAt
              ? `Synced ${relative(status.data.lastSyncedAt)}`
              : 'Waiting for first sync'}
      </span>
    </div>
  )
}

function relative(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

function HeaderSync(): React.JSX.Element {
  const status = useBunqStatus()
  const progress = useSyncProgress()
  const sync = useSyncNow()
  const syncing =
    status.data?.syncing ||
    sync.isPending ||
    (progress !== null && !['done', 'error'].includes(progress.phase))
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => sync.mutate()}
          disabled={syncing || !status.data?.connected}
          aria-label="Sync now"
        >
          {syncing ? (
            <Loader2 className="size-[15px] animate-spin" />
          ) : (
            <RefreshCw className="size-[15px]" strokeWidth={1.75} />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Sync now</TooltipContent>
    </Tooltip>
  )
}

function HeaderNewChat(): React.JSX.Element {
  const newChat = useNewChat()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground"
          onClick={newChat}
          aria-label="New chat"
        >
          <MessageSquarePlus className="size-[15px]" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">New chat</TooltipContent>
    </Tooltip>
  )
}

export function AppShell(): React.JSX.Element {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { account, scope } = useOverviewScope()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list(),
    enabled: pathname === '/'
  })
  const chats = useChats(pathname === '/chat')
  const activeChatId = useActiveChatId()
  const [commandOpen, setCommandOpen] = useState(false)

  const selected = account ? accounts.data?.find((a) => a.id === account) : undefined
  const crumb =
    pathname === '/'
      ? selected
        ? selected.name
        : scope
          ? scope === 'personal'
            ? 'Personal'
            : 'Business'
          : null
      : pathname === '/chat'
        ? (chats.data?.find((c) => c.id === activeChatId)?.title ?? null)
        : null
  const title = titles[pathname] ?? 'open-bunq'

  return (
    <div className="flex h-full min-h-0 w-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
        <div className="drag-region flex h-12 shrink-0 items-center pl-[76px]">
          <Logo />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pt-1">
          <nav className="space-y-px px-2">
            {nav.map((item) => (
              <NavItem
                key={item.to}
                {...item}
                active={item.to === '/' ? pathname === '/' : pathname === item.to}
              />
            ))}
          </nav>
          <AccountsGroup />
          <ChatsGroup />
        </div>
        <div className="shrink-0 space-y-2 border-t border-sidebar-border px-2 py-3">
          <SyncStatus />
          <Link
            to="/privacy"
            className="flex items-center gap-2 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          >
            <Lock className="size-3 text-positive" />
            Local only. No server.
          </Link>
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="drag-region flex h-12 shrink-0 items-center gap-2 border-b border-border/60 px-5">
          <h1 className="flex items-center gap-1.5 text-[13px] font-medium tracking-tight">
            <span className={cn(crumb && 'text-muted-foreground')}>{title}</span>
            {crumb ? (
              <>
                <span className="text-muted-foreground/50">/</span>
                <span className="animate-fade-in">{crumb}</span>
              </>
            ) : null}
          </h1>
          <div className="no-drag ml-auto flex items-center gap-1">
            {pathname === '/' ? <HeaderSync /> : null}
            {pathname === '/chat' ? <HeaderNewChat /> : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-2 px-2 text-muted-foreground hover:text-foreground"
              onClick={() => setCommandOpen(true)}
            >
              <Search className="size-[15px]" strokeWidth={1.75} />
              <span className="text-xs">Search</span>
              <Kbd className="h-4 min-w-4 bg-transparent px-0 text-[10px] text-muted-foreground/70">
                {isMac ? '⌘K' : 'Ctrl K'}
              </Kbd>
            </Button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Outlet />
        </div>
      </main>
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  )
}
