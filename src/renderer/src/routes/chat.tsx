import { useEffect, useMemo, useRef } from 'react'
import { Link, useSearch } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useChat } from '@ai-sdk/react'
import type { UIMessage } from 'ai'
import { KeyRound } from 'lucide-react'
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
import { chatsKey } from '@/hooks/use-chats'
import { IpcChatTransport } from '@/lib/ipc-chat-transport'
import { errorMessage } from '@/lib/format'

const SUGGESTIONS = [
  'How much did I spend this month compared to last month?',
  'What are my recurring subscriptions and what do they cost per month?',
  'Where did most of my money go in the last 90 days?',
  'How is my business account doing this year?',
  'Any unusually large payments recently?'
]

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
  // The route redirects to a fresh id when none is given, so this is always set.
  const { id } = useSearch({ from: '/chat' })
  const chatId = id ?? ''
  const saved = useQuery({
    queryKey: ['chat', chatId],
    queryFn: () => window.openbunq.chats.get(chatId),
    enabled: chatId !== ''
  })

  const initial = (saved.data?.messages as UIMessage[] | undefined) ?? []
  const blocked = ai.data && (!ai.data.hasKey || ai.data.localOnly)

  return (
    <div className="flex min-h-0 flex-1 flex-col px-6 pb-5">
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
                : 'Add the API key for your selected chat model in Settings. Keys are stored in your OS keychain and sent only to their provider.'}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild size="sm">
              <Link to="/settings">Open Settings</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : saved.isFetched ? (
        <ChatThread key={chatId} chatId={chatId} initialMessages={initial} />
      ) : null}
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

  // Seeded with what was loaded so merely opening a chat does not re-save it
  // (which would bump updatedAt and reorder the sidebar).
  const lastSaved = useRef<string>(JSON.stringify(initialMessages))
  useEffect(() => {
    if (messages.length === 0 || status === 'streaming' || status === 'submitted') return
    const serialized = JSON.stringify(messages)
    if (serialized === lastSaved.current) return
    lastSaved.current = serialized
    void window.openbunq.chats
      .save({ id: chatId, title: titleFrom(messages), messages })
      .then(() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: chatsKey }),
          queryClient.invalidateQueries({ queryKey: ['chat', chatId] })
        ])
      )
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
