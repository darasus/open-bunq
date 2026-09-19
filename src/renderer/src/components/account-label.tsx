import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Briefcase, User } from 'lucide-react'
import type { AccountLabel as Label, AccountRow } from '@shared/ipc'
import { queryKeys } from '@/hooks/use-sync'
import { cn } from '@/lib/utils'

export const LABELS: Record<Label, { text: string; icon: typeof User; className: string }> = {
  personal: { text: 'Personal', icon: User, className: 'bg-blue/10 text-blue' },
  business: { text: 'Business', icon: Briefcase, className: 'bg-violet/10 text-violet' }
}

export function AccountLabelBadge({ label }: { label: Label }): React.JSX.Element {
  const { text, icon: Icon, className } = LABELS[label]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium',
        className
      )}
    >
      <Icon className="size-3" />
      {text}
    </span>
  )
}

/**
 * Badge that flips between personal and business on click. The automatic label comes from
 * whether bunq lists the account under a person or a company user; the override sticks.
 */
export function AccountLabelToggle({ account }: { account: AccountRow }): React.JSX.Element {
  const queryClient = useQueryClient()
  const next: Label = account.label === 'personal' ? 'business' : 'personal'
  const setLabel = useMutation({
    mutationFn: () => window.openbunq.accounts.setLabel({ accountId: account.id, label: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts })
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis'] })
    }
  })
  return (
    <button
      type="button"
      title={`Mark as ${LABELS[next].text.toLowerCase()}`}
      onClick={(event) => {
        event.stopPropagation()
        setLabel.mutate()
      }}
      className="rounded transition-opacity hover:opacity-70"
    >
      <AccountLabelBadge label={account.label} />
    </button>
  )
}
