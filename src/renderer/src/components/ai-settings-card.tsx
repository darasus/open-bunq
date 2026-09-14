import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SettingsGroup } from '@/components/section'
import { Segmented } from '@/components/segmented'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/format'

const key = ['ai-status'] as const
const catKey = ['categorization'] as const

export function AiSettingsCard(): React.JSX.Element {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: key, queryFn: () => window.openbunq.ai.getStatus() })
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: key })

  const setKey = useMutation({
    mutationFn: () => window.openbunq.ai.setKey(draft),
    onSuccess: () => {
      setDraft('')
      setError(null)
      void refresh()
    },
    onError: (e) => setError(errorMessage(e))
  })
  const clearKey = useMutation({
    mutationFn: () => window.openbunq.ai.clearKey(),
    onSuccess: refresh
  })
  const setModel = useMutation({
    mutationFn: (model: string) => window.openbunq.settings.set('ai.model', model),
    onSuccess: refresh
  })
  const setLocalOnly = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.localOnly', on ? 'true' : 'false'),
    onSuccess: refresh
  })

  const cat = useQuery({
    queryKey: catKey,
    queryFn: () => window.openbunq.categories.status(),
    refetchInterval: 5000
  })
  const setAuto = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.autoCategorize', on ? 'true' : 'false'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: catKey })
  })
  const runAi = useMutation({
    mutationFn: () => window.openbunq.categories.runAi(),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: catKey })
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis'] })
    }
  })

  const data = status.data

  return (
    <>
      <SettingsGroup
        title="Local-only mode"
        description="Turns off every AI call. The dashboard keeps working."
      >
        <Field orientation="horizontal" className="items-center">
          <FieldLabel htmlFor="local-only" className="text-sm">
            {data?.localOnly ? 'On — nothing leaves this computer' : 'Off — AI features enabled'}
          </FieldLabel>
          <Switch
            id="local-only"
            checked={data?.localOnly ?? false}
            onCheckedChange={(on) => setLocalOnly.mutate(on)}
          />
        </Field>
      </SettingsGroup>

      <SettingsGroup
        title="Anthropic API key"
        description="Bring your own key. It is stored in the OS keychain and used only to talk to Anthropic directly from this app. Usage is billed to your own account."
      >
        {data?.hasKey ? (
          <div className="flex items-center gap-2">
            <code className="rounded-md bg-muted px-3 py-1.5 font-mono text-xs">
              sk-ant-••••••••••••
            </code>
            <Button size="sm" variant="outline" onClick={() => clearKey.mutate()}>
              Remove
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Input
              id="anthropic-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="sk-ant-…"
              className="select-text font-mono"
            />
            <Button size="sm" onClick={() => setKey.mutate()} disabled={draft.trim().length === 0}>
              Save
            </Button>
          </div>
        )}
        {error ? <FieldError className="mt-2">{error}</FieldError> : null}
        <FieldDescription className="mt-2">Get one at console.anthropic.com.</FieldDescription>
      </SettingsGroup>

      <SettingsGroup
        title="Categorisation"
        description="Sends only counterparty names (never amounts, dates or IBANs) to Claude Haiku 4.5 in batches. Keyword rules run first and your own edits always win."
      >
        <Field orientation="horizontal" className="items-center">
          <FieldLabel htmlFor="auto-categorize" className="text-sm">
            Categorise with AI after each sync
          </FieldLabel>
          <Switch
            id="auto-categorize"
            checked={cat.data?.autoCategorize ?? true}
            onCheckedChange={(on) => setAuto.mutate(on)}
          />
        </Field>
        <div className="mt-4 flex items-center gap-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() => runAi.mutate()}
            disabled={runAi.isPending || cat.data?.running || !data?.hasKey || data?.localOnly}
          >
            {runAi.isPending || cat.data?.running ? 'Categorising…' : 'Categorise now'}
          </Button>
          <span className="num text-xs text-muted-foreground">
            {cat.data
              ? `${cat.data.uncategorized.toLocaleString('nl-NL')} of ${cat.data.total.toLocaleString('nl-NL')} counterparties uncategorised`
              : ''}
          </span>
        </div>
        {runAi.data?.skipped ? (
          <p className="mt-2 text-xs text-muted-foreground">Skipped: {runAi.data.skipped}.</p>
        ) : null}
        {runAi.error ? (
          <Alert variant="destructive" className="mt-3">
            <AlertDescription>{errorMessage(runAi.error)}</AlertDescription>
          </Alert>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title="Model" description="Which Claude model answers in Chat.">
        {data ? (
          <Segmented
            value={data.model}
            onChange={(model) => setModel.mutate(model)}
            options={data.models.map((m) => ({ value: m.id, label: m.name }))}
            aria-label="Model"
          />
        ) : null}
        {data ? (
          <FieldDescription className="mt-2">
            {data.models.find((m) => m.id === data.model)?.note}
          </FieldDescription>
        ) : null}
      </SettingsGroup>
    </>
  )
}
