import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useChat } from '@ai-sdk/react'
import type { UIMessage } from 'ai'
import { KeyRound, MessageSquarePlus, ShieldCheck, Trash2 } from 'lucide-react'
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton
} from '@/components/ai-elements/conversation'
import { Message, MessageContent, MessageResponse } from '@/components/ai-elements/message'
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea
} from '@/components/ai-elements/prompt-input'
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning'
import { Suggestion } from '@/components/ai-elements/suggestion'
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from '@/components/ai-elements/tool'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/components/ui/empty'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle
} from '@/components/ui/item'
import { ScrollArea } from '@/components/ui/scroll-area'
import { IpcChatTransport } from '@/lib/ipc-chat-transport'
import { errorMessage, formatDateTime } from '@/lib/format'

const SUGGESTIONS = [
  'How much did I spend this month compared to last month?',
  'What are my recurring subscriptions and what do they cost per month?',
  'Where did most of my money go in the last 90 days?',
  'How is my business account doing this year?',
  'Any unusually large payments recently?'
]

const chatsKey = ['chats'] as const

function titleFrom(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === 'user')
  const text = first?.parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join(' ')
    .trim()
  return text ? text.slice(0, 80) : 'New chat'
}

export function ChatPage(): React.JSX.Element {
  const ai = useQuery({ queryKey: ['ai-status'], queryFn: () => window.openbunq.ai.getStatus() })
  const chats = useQuery({ queryKey: chatsKey, queryFn: () => window.openbunq.chats.list() })
  const { id: searchId } = useSearch({ from: '/chat' })
  const navigate = useNavigate()
  const [untitledId] = useState(() => crypto.randomUUID())
  const queryClient = useQueryClient()
  const activeId = searchId && searchId !== 'new' ? searchId : untitledId
  const saved = useQuery({
    queryKey: ['chat', activeId],
    queryFn: () => window.openbunq.chats.get(activeId),
    enabled: Boolean(searchId && searchId !== 'new')
  })

  const open = (id: string): void => {
    void navigate({ to: '/chat', search: { id }, replace: true })
  }
  const startNew = (): void => {
    void navigate({ to: '/chat', search: { id: crypto.randomUUID() }, replace: true })
  }
  const remove = useMutation({
    mutationFn: (id: string) => window.openbunq.chats.delete(id),
    onSuccess: (_d, id) => {
      void queryClient.invalidateQueries({ queryKey: chatsKey })
      if (id === activeId) startNew()
    }
  })

  const initial = (saved.data?.messages as UIMessage[] | undefined) ?? []
  const threadReady = !searchId || searchId === 'new' || saved.isFetched
  const blocked = ai.data && (!ai.data.hasKey || ai.data.localOnly)

  return (
    <div className="flex h-full min-h-0 gap-4 px-4 pt-3 pb-4">
      <aside className="flex w-56 shrink-0 flex-col">
        <Button size="sm" variant="outline" onClick={startNew} className="justify-start">
          <MessageSquarePlus className="size-4" />
          New chat
        </Button>
        <ScrollArea className="mt-3 flex-1">
          <ItemGroup className="gap-0.5 pr-2">
            {chats.data?.map((c) => (
              <Item
                key={c.id}
                size="sm"
                variant={c.id === activeId ? 'muted' : 'default'}
                className="cursor-pointer px-2.5 py-1.5"
                role="button"
                tabIndex={0}
                onClick={() => open(c.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') open(c.id)
                }}
              >
                <ItemContent className="gap-0.5">
                  <ItemTitle className="truncate font-normal">{c.title}</ItemTitle>
                  <ItemDescription className="text-[10px]">
                    {formatDateTime(c.updatedAt)}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={(event) => {
                      event.stopPropagation()
                      remove.mutate(c.id)
                    }}
                    aria-label="Delete chat"
                  >
                    <Trash2 />
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        </ScrollArea>
        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3 shrink-0 text-positive" />
          Chats are stored only on this computer. Each tool call shows exactly what was sent to the
          AI.
        </p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {blocked ? (
          <Empty className="m-auto max-w-md border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <KeyRound />
              </EmptyMedia>
              <EmptyTitle>
                {ai.data?.localOnly ? 'Local-only mode is on' : 'Add an API key'}
              </EmptyTitle>
              <EmptyDescription>
                {ai.data?.localOnly
                  ? 'The chat does not send anything to an AI provider while local-only mode is enabled.'
                  : 'Add your Anthropic API key in Settings. The key is stored in your OS keychain and only used to talk to Anthropic directly.'}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild size="sm">
                <Link to="/settings">Open Settings</Link>
              </Button>
            </EmptyContent>
          </Empty>
        ) : threadReady ? (
          <ChatThread key={activeId} chatId={activeId} initialMessages={initial} />
        ) : null}
      </div>
    </div>
  )
}

function ChatThread({
  chatId,
  initialMessages
}: {
  chatId: string
  initialMessages: UIMessage[]
}): React.JSX.Element {
  const queryClient = useQueryClient()
  const transport = useMemo(() => new IpcChatTransport(), [])
  const { messages, sendMessage, status, stop, error } = useChat({
    id: chatId,
    messages: initialMessages,
    transport
  })

  const lastSaved = useRef<string>('')
  useEffect(() => {
    if (messages.length === 0 || status === 'streaming' || status === 'submitted') return
    const serialized = JSON.stringify(messages)
    if (serialized === lastSaved.current) return
    lastSaved.current = serialized
    void window.openbunq.chats
      .save({ id: chatId, title: titleFrom(messages), messages })
      .then(() => queryClient.invalidateQueries({ queryKey: chatsKey }))
  }, [messages, status, chatId, queryClient])

  const busy = status === 'streaming' || status === 'submitted'
  const ask = (text: string): void => {
    void sendMessage({ text })
  }

  return (
    <>
      <Conversation className="flex-1">
        <ConversationContent className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <ConversationEmptyState className="min-h-[50vh]">
              <div className="space-y-1">
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  Ask about your money
                </h3>
                <p className="text-sm text-muted-foreground">
                  Answers come from your local transaction history. Try one of these:
                </p>
              </div>
              <div className="mt-2 flex max-w-xl flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <Suggestion
                    key={s}
                    suggestion={s}
                    onClick={ask}
                    className="h-auto whitespace-normal py-1.5 text-left font-normal text-muted-foreground hover:text-foreground"
                  />
                ))}
              </div>
            </ConversationEmptyState>
          ) : null}
          {messages.map((m) => (
            <Message key={m.id} from={m.role}>
              <MessageContent>
                {m.parts.map((part, i) => {
                  if (part.type === 'text') {
                    return <MessageResponse key={i}>{part.text}</MessageResponse>
                  }
                  if (part.type === 'reasoning') {
                    return (
                      <Reasoning key={i} isStreaming={busy && part.state === 'streaming'}>
                        <ReasoningTrigger />
                        <ReasoningContent>{part.text}</ReasoningContent>
                      </Reasoning>
                    )
                  }
                  if (part.type.startsWith('tool-') || part.type === 'dynamic-tool') {
                    const tp = part as Extract<typeof part, { toolCallId: string }>
                    const toolName = 'toolName' in tp ? tp.toolName : tp.type.replace(/^tool-/, '')
                    return (
                      <Tool key={tp.toolCallId} defaultOpen={false}>
                        <ToolHeader
                          type="dynamic-tool"
                          toolName={toolName}
                          state={tp.state}
                          title={`Sent to the AI · ${toolName}`}
                        />
                        <ToolContent>
                          <ToolInput input={tp.input} />
                          <ToolOutput output={tp.output} errorText={tp.errorText} />
                        </ToolContent>
                      </Tool>
                    )
                  }
                  return null
                })}
              </MessageContent>
            </Message>
          ))}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(error)}</AlertDescription>
            </Alert>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="mx-auto w-full max-w-3xl pt-3">
        <PromptInput
          onSubmit={(message) => {
            if (message.text.trim()) ask(message.text.trim())
          }}
        >
          <PromptInputBody>
            <PromptInputTextarea placeholder="Ask about your accounts, spending, subscriptions…" />
          </PromptInputBody>
          <PromptInputFooter>
            <span className="text-[11px] text-muted-foreground">
              Only the tool results shown above leave this computer.
            </span>
            <PromptInputSubmit status={status} onStop={stop} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </>
  )
}
