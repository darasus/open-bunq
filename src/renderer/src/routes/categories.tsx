import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Sparkles, Trash2 } from 'lucide-react'
import { CATEGORIES, categoryLabel, type CategoryId } from '@shared/categories'
import type {
  CategoryReviewInput,
  CategoryReviewRow,
  CategoryRuleInput,
  CategoryRuleRow
} from '@shared/ipc'
import { Page } from '@/components/section'
import { Segmented } from '@/components/segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Field, FieldLabel } from '@/components/ui/field'
import { errorMessage } from '@/lib/format'

const reviewKey = ['category-review'] as const
const rulesKey = ['category-rules'] as const
const PAGE_SIZE = 40
const sourceLabel = (row: CategoryReviewRow): string =>
  row.source === 'user'
    ? 'Confirmed'
    : row.source === 'custom_rule'
      ? 'Saved rule'
      : row.source === 'ai'
        ? 'AI suggestion'
        : row.category === 'other'
          ? 'Uncategorized'
          : 'Keyword rule'

function CategorySelect({
  value,
  onChange,
  label,
  disabled
}: {
  value: CategoryId
  onChange: (value: CategoryId) => void
  label: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Select
      value={value}
      onValueChange={(next) => onChange(next as CategoryId)}
      disabled={disabled}
    >
      <SelectTrigger aria-label={label} className="w-full min-w-[180px] max-w-[240px]" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {CATEGORIES.map((category) => (
          <SelectItem key={category.id} value={category.id}>
            {category.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function RuleDialog({
  initial,
  onClose,
  onSaved
}: {
  initial: CategoryRuleInput
  onClose: () => void
  onSaved: (affected: number) => Promise<void>
}): React.JSX.Element {
  const [rule, setRule] = useState(initial)
  const valid = rule.pattern.trim().length >= (rule.matchType === 'contains' ? 2 : 1)
  const preview = useQuery({
    queryKey: ['category-rule-preview', rule],
    queryFn: () => window.openbunq.categories.previewRule(rule),
    enabled: valid
  })
  const save = useMutation({
    mutationFn: () => window.openbunq.categories.createRule(rule),
    onSuccess: async (result) => {
      await onSaved(result.affected)
      onClose()
    }
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose()
      }}
    >
      <DialogContent
        showCloseButton={!save.isPending}
        className="max-h-[calc(100vh-3rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>Create categorization rule</DialogTitle>
          <DialogDescription>
            Applies to matching merchants now and after future syncs. Manual corrections are
            protected. Newer rules win when several match.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="rule-match">Match merchant name</FieldLabel>
          <Select
            value={rule.matchType}
            onValueChange={(matchType: 'equals' | 'contains') => setRule({ ...rule, matchType })}
            disabled={save.isPending}
          >
            <SelectTrigger id="rule-match" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="equals">Name equals</SelectItem>
              <SelectItem value="contains">Name contains</SelectItem>
            </SelectContent>
          </Select>
          <Input
            aria-label="Merchant name pattern"
            maxLength={200}
            value={rule.pattern}
            onChange={(event) => setRule({ ...rule, pattern: event.target.value })}
            placeholder="e.g. Coffee Company"
            disabled={save.isPending}
          />
          <p className="text-xs text-muted-foreground">
            Case-insensitive; extra spaces are ignored. Symbols match literally.
          </p>
        </Field>
        <Field>
          <FieldLabel>Category</FieldLabel>
          <CategorySelect
            label="Rule category"
            value={rule.category}
            onChange={(category) => setRule({ ...rule, category })}
            disabled={save.isPending}
          />
        </Field>
        <div className="rounded-md border border-border/60 p-3 text-sm" aria-live="polite">
          {!valid ? (
            'Enter a merchant name to preview matches.'
          ) : preview.isFetching ? (
            'Checking matches…'
          ) : preview.error ? (
            errorMessage(preview.error)
          ) : preview.data ? (
            <>
              <p>
                {preview.data.affected} {preview.data.affected === 1 ? 'merchant' : 'merchants'}{' '}
                will use this rule. {preview.data.protected} manual{' '}
                {preview.data.protected === 1 ? 'choice' : 'choices'} protected.
              </p>
              {preview.data.names.length > 0 ? (
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {preview.data.names.map((name) => (
                    <li key={name} className="break-words">
                      {name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  It will also apply to matching merchants discovered in future syncs.
                </p>
              )}
              {preview.data.affected > preview.data.names.length ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Showing the first {preview.data.names.length} matches.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
        {save.error ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() => save.mutate()}
            disabled={
              !valid || !preview.data || preview.isFetching || !!preview.error || save.isPending
            }
          >
            {save.isPending ? 'Saving…' : 'Save rule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CategoriesPage(): React.JSX.Element {
  const queryClient = useQueryClient()
  const [view, setView] = useState<'pending' | 'all' | 'rules'>('pending')
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [bulkCategory, setBulkCategory] = useState<CategoryId>('other')
  const [ruleDraft, setRuleDraft] = useState<CategoryRuleInput | null>(null)
  const [removeRule, setRemoveRule] = useState<CategoryRuleRow | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [lastCorrection, setLastCorrection] = useState<CategoryRuleInput | null>(null)
  const query = {
    filter: view === 'all' ? ('all' as const) : ('pending' as const),
    search,
    offset,
    limit: PAGE_SIZE
  }
  const inbox = useQuery({
    queryKey: [...reviewKey, query],
    queryFn: () => window.openbunq.categories.reviewList(query),
    enabled: view !== 'rules'
  })
  const rules = useQuery({ queryKey: rulesKey, queryFn: () => window.openbunq.categories.rules() })
  const ai = useQuery({ queryKey: ['ai-status'], queryFn: () => window.openbunq.ai.getStatus() })
  const status = useQuery({
    queryKey: ['categorization'],
    queryFn: () => window.openbunq.categories.status(),
    refetchInterval: 5000
  })
  const refresh = async (): Promise<void> => {
    await Promise.all(
      [
        reviewKey,
        rulesKey,
        ['categorization'],
        ['transactions'],
        ['analysis'],
        ['category-rule-preview']
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
    )
  }
  const review = useMutation({
    mutationFn: (input: CategoryReviewInput) => window.openbunq.categories.review(input),
    onSuccess: async (count, input) => {
      setMessage(
        `${count} ${count === 1 ? 'merchant confirmed' : 'merchants confirmed'}. Future transactions from these names will keep your categories.`
      )
      setLastCorrection(
        input.names.length === 1 && input.category
          ? { pattern: input.names[0], matchType: 'equals', category: input.category }
          : null
      )
      setSelected([])
      setOffset(0)
      await refresh()
    }
  })
  const categorize = useMutation({
    mutationFn: () => window.openbunq.categories.runAi(),
    onSuccess: (result) =>
      setMessage(
        result.skipped
          ? `AI categorization skipped: ${result.skipped}.`
          : `${result.categorized} merchants categorized. Review their suggestions below.`
      ),
    onSettled: refresh
  })
  const remove = useMutation({
    mutationFn: (id: number) => window.openbunq.categories.deleteRule(id),
    onSuccess: async () => {
      setRemoveRule(null)
      setMessage('Rule removed. Its merchants were rechecked against remaining rules.')
      await refresh()
    }
  })
  const rows = inbox.data?.rows ?? []
  const selectedRows = rows.filter((row) => selected.includes(row.name))
  const names = selectedRows.map((row) => row.name)
  const allSelected = rows.length > 0 && selectedRows.length === rows.length
  const error =
    review.error ??
    categorize.error ??
    ai.error ??
    status.error ??
    rules.error ??
    (view !== 'rules' ? inbox.error : null)
  const changeView = (next: typeof view): void => {
    setView(next)
    setOffset(0)
    setSelected([])
    setMessage(null)
    setLastCorrection(null)
  }

  return (
    <Page>
      <div className="mx-auto flex max-w-[1180px] flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Category review</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Review merchants across all accounts. AI categories already appear in reports; confirm
              or correct them here.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => setRuleDraft({ pattern: '', matchType: 'contains', category: 'other' })}
          >
            <Plus className="size-4" />
            Create rule
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            value={view}
            onChange={changeView}
            options={[
              { value: 'pending', label: 'Needs review' },
              { value: 'all', label: 'All merchants' },
              { value: 'rules', label: 'Saved rules' }
            ]}
            aria-label="Category view"
          />
          {view !== 'rules' ? (
            <div className="flex items-center gap-2">
              <Input
                aria-label="Search merchants"
                placeholder="Search merchants…"
                maxLength={200}
                className="w-56"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setOffset(0)
                  setSelected([])
                }}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => categorize.mutate()}
                disabled={
                  categorize.isPending ||
                  status.data?.running ||
                  ai.data?.categorizationBlocked !== null
                }
              >
                <Sparkles className="size-4" />
                {categorize.isPending || status.data?.running
                  ? 'Categorizing…'
                  : 'Suggest categories'}
              </Button>
            </div>
          ) : null}
        </div>
        {view !== 'rules' && ai.data && ai.data.categorizationBlocked !== null ? (
          <p className="text-xs text-muted-foreground">
            {ai.data.categorizationBlocked === 'local-only'
              ? 'Local-only mode is on. Review and saved rules still work offline.'
              : ai.data.categorizationBlocked === 'no-model'
                ? 'Pick a categorization model in Settings to get AI suggestions. Review and rules work offline.'
                : 'Add a key for your AI provider in Settings to get AI suggestions. Review and rules work offline.'}
          </p>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        ) : null}
        {message ? (
          <div
            className="flex flex-wrap items-center gap-3 rounded-md border border-border/60 px-3 py-2 text-sm"
            role="status"
          >
            <Check className="size-4 shrink-0" />
            <span>{message}</span>
            {lastCorrection ? (
              <Button size="sm" variant="outline" onClick={() => setRuleDraft(lastCorrection)}>
                Create rule from correction
              </Button>
            ) : null}
          </div>
        ) : null}
        {view === 'rules' ? (
          <>
            <p className="text-sm text-muted-foreground">
              Rules apply to existing and future merchants. Newest matching rule wins; your manual
              corrections always win.
            </p>
            {rules.isError ? null : rules.isPending ? (
              <p>Loading rules…</p>
            ) : !rules.data?.length ? (
              <div className="rounded-lg border border-dashed p-10 text-center">
                <h2 className="font-medium">No saved rules yet</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Create one to categorize variations of a merchant name automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/60 rounded-md border border-border/60">
                {rules.data.map((rule) => (
                  <div key={rule.id} className="flex items-center gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium">
                        Name {rule.matchType === 'equals' ? 'equals' : 'contains'} “{rule.pattern}”
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {categoryLabel(rule.category)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove rule ${rule.pattern}`}
                      onClick={() => setRemoveRule(rule)}
                    >
                      <Trash2 className="size-4" />
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {selectedRows.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted/40 p-3">
                <span className="text-sm">{selectedRows.length} selected</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ names })}
                >
                  Confirm categories
                </Button>
                <CategorySelect
                  label="Bulk category"
                  value={bulkCategory}
                  onChange={setBulkCategory}
                  disabled={review.isPending}
                />
                <Button
                  size="sm"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ names, category: bulkCategory })}
                >
                  Apply category
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                  Clear selection
                </Button>
              </div>
            ) : null}
            {inbox.isError ? null : inbox.isPending ? (
              <p className="py-12 text-center text-sm text-muted-foreground">Loading merchants…</p>
            ) : rows.length === 0 ? (
              <div className="rounded-lg border border-dashed p-12 text-center">
                <h2 className="font-medium">
                  {search
                    ? 'No matching merchants'
                    : view === 'pending'
                      ? 'All caught up'
                      : 'No merchants yet'}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {search
                    ? 'Try another merchant name.'
                    : view === 'pending'
                      ? 'New AI assignments and uncategorized merchants will appear here after syncing.'
                      : 'Sync your accounts to start reviewing categories.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border/60">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border/60 bg-muted/20 text-xs text-muted-foreground">
                    <tr>
                      <th className="w-10 p-3">
                        <Checkbox
                          aria-label="Select all merchants on this page"
                          checked={
                            allSelected ? true : selectedRows.length ? 'indeterminate' : false
                          }
                          onCheckedChange={(checked) =>
                            setSelected(checked === true ? rows.map((row) => row.name) : [])
                          }
                        />
                      </th>
                      <th className="p-3 font-medium">Merchant</th>
                      <th className="p-3 font-medium">Category</th>
                      <th className="hidden p-3 font-medium xl:table-cell">Source</th>
                      <th className="p-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rows.map((row) => (
                      <tr key={row.name}>
                        <td className="p-3 align-top">
                          <Checkbox
                            aria-label={`Select ${row.name}`}
                            checked={names.includes(row.name)}
                            onCheckedChange={(checked) =>
                              setSelected((current) =>
                                checked === true
                                  ? [...new Set([...current, row.name])]
                                  : current.filter((name) => name !== row.name)
                              )
                            }
                          />
                        </td>
                        <td className="max-w-[320px] p-3 align-top">
                          <p className="break-words font-medium">{row.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground xl:hidden">
                            {sourceLabel(row)}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {row.transactionCount}{' '}
                            {row.transactionCount === 1 ? 'transaction' : 'transactions'} · Last
                            seen {new Date(row.lastSeen).toLocaleDateString('en-GB')}
                          </p>
                          {row.description ? (
                            <p
                              className="mt-1 truncate text-xs text-muted-foreground"
                              title={row.description}
                            >
                              {row.description}
                            </p>
                          ) : null}
                        </td>
                        <td className="p-3 align-top">
                          <CategorySelect
                            label={`Category for ${row.name}`}
                            value={row.category}
                            disabled={review.isPending}
                            onChange={(category) => review.mutate({ names: [row.name], category })}
                          />
                        </td>
                        <td className="hidden whitespace-nowrap p-3 align-top text-xs text-muted-foreground xl:table-cell">
                          {sourceLabel(row)}
                        </td>
                        <td className="p-3 align-top">
                          <div className="flex flex-wrap gap-1">
                            {row.source !== 'user' && row.source !== 'custom_rule' ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={review.isPending}
                                onClick={() => review.mutate({ names: [row.name] })}
                              >
                                Confirm
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setRuleDraft({
                                  pattern: row.name,
                                  matchType: 'equals',
                                  category: row.category
                                })
                              }
                            >
                              Create rule
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {inbox.data
                  ? `${rows.length ? offset + 1 : 0}–${offset + rows.length} of ${inbox.data.total} merchants`
                  : ''}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={offset === 0 || inbox.isFetching}
                  onClick={() => {
                    setOffset(Math.max(0, offset - PAGE_SIZE))
                    setSelected([])
                  }}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    !inbox.data || offset + PAGE_SIZE >= inbox.data.total || inbox.isFetching
                  }
                  onClick={() => {
                    setOffset(offset + PAGE_SIZE)
                    setSelected([])
                  }}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
      {ruleDraft ? (
        <RuleDialog
          initial={ruleDraft}
          onClose={() => setRuleDraft(null)}
          onSaved={async (affected) => {
            setMessage(
              `Rule saved. ${affected} ${affected === 1 ? 'merchant' : 'merchants'} updated; future matches will be categorized automatically.`
            )
            setLastCorrection(null)
            setSelected([])
            setOffset(0)
            await refresh()
          }}
        />
      ) : null}
      {removeRule ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !remove.isPending) setRemoveRule(null)
          }}
        >
          <DialogContent showCloseButton={!remove.isPending}>
            <DialogHeader>
              <DialogTitle>Remove this rule?</DialogTitle>
              <DialogDescription>
                Remove “{removeRule.pattern}”. Merchants using it will fall back to remaining rules
                or built-in categories. Manual corrections stay unchanged.
              </DialogDescription>
            </DialogHeader>
            {remove.error ? (
              <Alert variant="destructive">
                <AlertDescription>{errorMessage(remove.error)}</AlertDescription>
              </Alert>
            ) : null}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setRemoveRule(null)}
                disabled={remove.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate(removeRule.id)}
              >
                {remove.isPending ? 'Removing…' : 'Remove rule'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </Page>
  )
}
