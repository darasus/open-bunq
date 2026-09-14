import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  LayoutDashboard,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wallet
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { useChats, useNewChat } from '@/hooks/use-chats'
import { queryKeys, useSyncNow } from '@/hooks/use-sync'

const pages = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/privacy', label: 'Privacy', icon: ShieldCheck },
  { to: '/settings', label: 'Settings', icon: Settings }
] as const

export function CommandPalette({
  open,
  onOpenChange
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const navigate = useNavigate()
  const sync = useSyncNow()
  const accounts = useQuery({
    queryKey: queryKeys.accounts,
    queryFn: () => window.openbunq.accounts.list(),
    enabled: open
  })
  const chats = useChats(open)
  const newChat = useNewChat()

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  const go = (to: '/' | '/chat' | '/privacy' | '/settings', search?: { id?: string }): void => {
    onOpenChange(false)
    if (to === '/chat') {
      void navigate({ to, search: search ?? {} })
      return
    }
    void navigate({ to })
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search"
      description="Jump to a page, account, or chat"
    >
      <CommandInput placeholder="Search pages, accounts, chats…" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Pages">
          {pages.map(({ to, label, icon: Icon }) => (
            <CommandItem key={to} value={label} onSelect={() => go(to)}>
              <Icon />
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            value="Sync now"
            onSelect={() => {
              onOpenChange(false)
              sync.mutate()
            }}
          >
            <RefreshCw />
            Sync now
          </CommandItem>
          <CommandItem
            value="New chat"
            onSelect={() => {
              onOpenChange(false)
              newChat()
            }}
          >
            <MessageSquarePlus />
            New chat
          </CommandItem>
        </CommandGroup>
        {(accounts.data ?? []).filter((a) => a.status === 'ACTIVE').length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Accounts">
              {(accounts.data ?? [])
                .filter((a) => a.status === 'ACTIVE')
                .map((account) => (
                  <CommandItem
                    key={account.id}
                    value={`${account.name} ${account.iban ?? ''}`}
                    onSelect={() => go('/')}
                  >
                    <Wallet />
                    {account.name}
                  </CommandItem>
                ))}
            </CommandGroup>
          </>
        ) : null}
        {(chats.data ?? []).length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Chats">
              {(chats.data ?? []).slice(0, 8).map((chat) => (
                <CommandItem
                  key={chat.id}
                  value={chat.title}
                  onSelect={() => go('/chat', { id: chat.id })}
                >
                  <MessageSquare />
                  {chat.title}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  )
}
