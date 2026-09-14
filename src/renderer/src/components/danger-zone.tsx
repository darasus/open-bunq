import { useMutation } from '@tanstack/react-query'
import { Loader2, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/format'

/** Deletes every local trace of the user. Confirmed by the native OS dialog in the main process. */
export function WipeEverythingButton(): React.JSX.Element {
  const wipe = useMutation({ mutationFn: () => window.openbunq.app.wipeEverything() })
  return (
    <div className="space-y-2">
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
      <p className="text-xs text-muted-foreground">
        Removes the bunq keys, the AI key, all synced data and every chat from this computer, then
        restarts the app.
      </p>
      {wipe.error ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(wipe.error)}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
