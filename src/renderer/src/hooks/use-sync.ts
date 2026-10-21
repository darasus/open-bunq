import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SyncProgress } from '@shared/ipc'
import { errorMessage } from '@/lib/format'

export const queryKeys = {
  bunqStatus: ['bunq-status'] as const,
  accounts: ['accounts'] as const,
  transactions: (accountId: number | undefined, offset: number) =>
    ['transactions', accountId ?? 'all', offset] as const
}

/** Subscribes to sync progress from the main process and refreshes data when a sync finishes. */
export function useSyncProgress(): SyncProgress | null {
  const [progress, setProgress] = useState<SyncProgress | null>(null)
  const queryClient = useQueryClient()

  useEffect(() => {
    return window.openbunq.bunq.onSyncProgress((next) => {
      setProgress(next)
      if (next.phase === 'done' || next.phase === 'error') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.bunqStatus })
        void queryClient.invalidateQueries({ queryKey: queryKeys.accounts })
        void queryClient.invalidateQueries({ queryKey: ['transactions'] })
        void queryClient.invalidateQueries({ queryKey: ['analysis'] })
        void queryClient.invalidateQueries({ queryKey: ['category-review'] })
        void queryClient.invalidateQueries({ queryKey: ['categorization'] })
      } else if (next.phase === 'payments' && next.fetched > 0) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.accounts })
      }
    })
  }, [queryClient])

  return progress
}

export function useBunqStatus() {
  return useQuery({
    queryKey: queryKeys.bunqStatus,
    queryFn: () => window.openbunq.bunq.getStatus()
  })
}

export function useSyncNow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => window.openbunq.bunq.sync(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.bunqStatus }),
    onError: (error) => console.error(errorMessage(error))
  })
}

export function isSyncActive(progress: SyncProgress | null): boolean {
  return progress !== null && progress.phase !== 'done' && progress.phase !== 'error'
}

export function progressLabel(progress: SyncProgress | null): string | null {
  if (!progress) return null
  switch (progress.phase) {
    case 'accounts':
      return progress.message
    case 'payments':
      return `${progress.accountName}: ${progress.message} (${progress.fetched})`
    case 'done':
      return null
    case 'error':
      return `Sync failed: ${progress.message}`
  }
}
