import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AiStatus } from '@shared/ipc'
import { SettingsGroup } from '@/components/section'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/format'

const key = ['ai-status'] as const
const catKey = ['categorization'] as const

function ProviderKeyCard({
  provider
}: {
  provider: AiStatus['providers'][number]
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')
  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: key })
  const save = useMutation({
    mutationFn: () => window.openbunq.ai.setKey({ provider: provider.id, key: draft }),
    onSuccess: async () => {
      setDraft('')
      await refresh()
    }
  })
  const remove = useMutation({
    mutationFn: () => window.openbunq.ai.clearKey(provider.id),
    onSuccess: refresh
  })
  const error = save.error ?? remove.error
  const keyId = `${provider.id}-key`

  return (
    <SettingsGroup
      title={`${provider.name} API key`}
      description={`Stored in your OS keychain and sent only to ${provider.name}. API usage is billed to your own provider account.`}
    >
      {provider.hasStoredKey ? (
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">Key saved</span>
          <Button
            size="sm"
            variant="outline"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
        </div>
      ) : (
        <Field>
          <FieldLabel htmlFor={keyId}>{provider.name} API key</FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id={keyId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={provider.id === 'openai' ? 'sk-…' : 'sk-ant-…'}
              className="select-text font-mono"
            />
            <Button
              size="sm"
              onClick={() => save.mutate()}
              disabled={save.isPending || !draft.trim()}
            >
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
          {provider.hasKey ? (
            <FieldDescription>Using an environment key in development.</FieldDescription>
          ) : null}
        </Field>
      )}
      {error ? <FieldError className="mt-2">{errorMessage(error)}</FieldError> : null}
      <FieldDescription className="mt-2">
        Get a key at{' '}
        {provider.id === 'openai' ? 'platform.openai.com/api-keys' : 'console.anthropic.com'}.
      </FieldDescription>
    </SettingsGroup>
  )
}

function ModelPicker({
  data,
  task
}: {
  data: AiStatus
  task: 'chat' | 'categorization'
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const isChat = task === 'chat'
  const value = isChat ? data.model : data.categorizationModel
  const selected = data.models.find((model) => model.id === value)
  const provider = data.providers.find((entry) => entry.id === selected?.provider)
  const save = useMutation({
    mutationFn: (model: string) =>
      window.openbunq.settings.set(isChat ? 'ai.model' : 'ai.categorizationModel', model),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key })
  })
  return (
    <Field>
      <FieldLabel htmlFor={`${task}-model`}>
        {isChat ? 'Chat model' : 'Categorization model'}
      </FieldLabel>
      <Select value={value} onValueChange={(model) => save.mutate(model)} disabled={save.isPending}>
        <SelectTrigger id={`${task}-model`} className="w-full max-w-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {data.models.map((model) => (
            <SelectItem key={model.id} value={model.id}>
              {model.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>{selected?.note}</FieldDescription>
      {provider && !provider.hasKey ? (
        <FieldDescription>Add an {provider.name} API key above to use this model.</FieldDescription>
      ) : null}
      {save.error ? <FieldError>{errorMessage(save.error)}</FieldError> : null}
    </Field>
  )
}

export function AiSettingsCard(): React.JSX.Element {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: key, queryFn: () => window.openbunq.ai.getStatus() })
  const cat = useQuery({
    queryKey: catKey,
    queryFn: () => window.openbunq.categories.status(),
    refetchInterval: 5000
  })
  const setLocalOnly = useMutation({
    mutationFn: (on: boolean) =>
      window.openbunq.settings.set('ai.localOnly', on ? 'true' : 'false'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key })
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
      void queryClient.invalidateQueries({ queryKey: ['category-review'] })
    }
  })
  const data = status.data
  const error = status.error ?? cat.error ?? setLocalOnly.error ?? setAuto.error ?? runAi.error

  return (
    <>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}
      <SettingsGroup
        title="Local-only mode"
        description="Turns off every AI call. The dashboard keeps working."
      >
        <Field orientation="horizontal" className="items-center">
          <FieldLabel htmlFor="local-only" className="text-sm">
            {data?.localOnly ? 'On — AI calls disabled' : 'Off — AI features enabled'}
          </FieldLabel>
          <Switch
            id="local-only"
            checked={data?.localOnly ?? false}
            disabled={!data || setLocalOnly.isPending}
            onCheckedChange={(on) => setLocalOnly.mutate(on)}
          />
        </Field>
      </SettingsGroup>
      {data ? (
        data.providers.map((provider) => <ProviderKeyCard key={provider.id} provider={provider} />)
      ) : (
        <p className="text-sm text-muted-foreground">Loading AI settings…</p>
      )}
      <SettingsGroup
        title="Chat & analysis"
        description="Choose the model that answers questions using your local financial data. Tool results are shown in the chat."
      >
        {data ? <ModelPicker data={data} task="chat" /> : null}
      </SettingsGroup>
      <SettingsGroup
        title="Categorization"
        description="Sends only counterparty names, never amounts, dates or IBANs, to the selected model. Keyword rules run first and your own edits always win."
      >
        {data ? <ModelPicker data={data} task="categorization" /> : null}
        <Field orientation="horizontal" className="mt-4 items-center">
          <FieldLabel htmlFor="auto-categorize" className="text-sm">
            Categorize with AI after each sync
          </FieldLabel>
          <Switch
            id="auto-categorize"
            checked={cat.data?.autoCategorize ?? true}
            disabled={!cat.data || setAuto.isPending}
            onCheckedChange={(on) => setAuto.mutate(on)}
          />
        </Field>
        <div className="mt-4 flex items-center gap-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() => runAi.mutate()}
            disabled={
              runAi.isPending || cat.data?.running || !data?.categorizationHasKey || data.localOnly
            }
          >
            {runAi.isPending || cat.data?.running ? 'Categorizing…' : 'Categorize now'}
          </Button>
          <span className="num text-xs text-muted-foreground">
            {cat.data
              ? `${cat.data.uncategorized.toLocaleString('nl-NL')} of ${cat.data.total.toLocaleString('nl-NL')} counterparties uncategorized`
              : ''}
          </span>
        </div>
        {runAi.data ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {runAi.data.skipped
              ? `Skipped: ${runAi.data.skipped}.`
              : `Categorized ${runAi.data.categorized} counterparties.`}
          </p>
        ) : null}
      </SettingsGroup>
    </>
  )
}
