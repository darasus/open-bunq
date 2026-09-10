import { useMutation } from '@tanstack/react-query'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/format'

/** Deletes every local trace of the user: keys, database, chats. Confirmed by a native dialog. */
export function WipeEverythingButton(): React.JSX.Element {
  const wipe = useMutation({ mutationFn: () => window.openbunq.app.wipeEverything() })
  return (
    <div>
      <Button
        variant="destructive"
        size="sm"
        onClick={() => wipe.mutate()}
        disabled={wipe.isPending}
      >
        {wipe.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Trash2 className="size-4" />
        )}
        Wipe everything
      </Button>
      <p className="mt-2 text-xs text-muted-foreground">
        Removes the bunq keys, the AI key, all synced data and every chat from this computer, then
        restarts the app.
      </p>
      {wipe.error ? (
        <p className="mt-1 text-sm text-destructive">{errorMessage(wipe.error)}</p>
      ) : null}
    </div>
  )
}
