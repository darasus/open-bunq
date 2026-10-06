import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  type LanguageModel,
  type UIMessage
} from 'ai'
import type { ChatEvent } from '../../shared/ipc'
import { saveChat } from '../chats'
import { listAccounts } from '../queries'
import { resolveModel } from './providers'
import { tools } from './tools'

/**
 * A reply being written. It lives here, not in the window, so leaving the chat page does
 * not lose it: every chunk is buffered, and a page that comes back re-attaches with
 * `attachChat`, gets the buffer replayed and then follows along live.
 */
type Turn = {
  controller: AbortController
  chunks: unknown[]
  subscribers: Map<string, (event: ChatEvent) => void>
}

const turns = new Map<string, Turn>()
const requestChats = new Map<string, string>()

export function titleFrom(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === 'user')
  const text = first?.parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join(' ')
    .trim()
  return text ? text.slice(0, 80) : 'New chat'
}

export function isChatRunning(chatId: string): boolean {
  return turns.has(chatId)
}

function systemPrompt(): string {
  const accounts = listAccounts()
    .filter((a) => a.status === 'ACTIVE')
    .map((a) => `- ${a.name} (id ${a.id}, ${a.label}, ${a.type}, ${a.currency})`)
    .join('\n')
  const today = new Date().toISOString().slice(0, 10)
  return `You are open-bunq, a personal finance analyst running locally on the user's computer over their bunq bank data. Today is ${today}. Amounts are in EUR unless stated otherwise; the user lives in the Netherlands.

Accounts:
${accounts || '- none synced yet'}

How to work:
- Use the tools to look at real numbers before answering. Never invent or estimate figures you did not retrieve.
- Say which accounts and date range an answer covers. Transfers between the user's own accounts are not income or spending.
- Prefer the purpose-built tools; use run_readonly_sql only when they cannot express the question.
- Be concise. Use a short table when comparing several numbers. Round to whole euros in prose unless cents matter.

Boundaries:
- You are read-only. You cannot move money, pay, or change anything in bunq, and there is no code that could. If asked, say so and point the user to the bunq app.
- You are not a licensed financial adviser. Explain the user's own data: spending, income, recurring costs, trends. Do not recommend specific financial products or investments; lay out the facts and trade-offs from their data and leave the decision to them.`
}

export function abortChat(requestId: string): void {
  const chatId = requestChats.get(requestId)
  if (chatId) turns.get(chatId)?.controller.abort()
}

/** Follow a reply that is still being written. False when nothing is running for the chat. */
export function attachChat(
  requestId: string,
  chatId: string,
  send: (event: ChatEvent) => void
): boolean {
  const turn = turns.get(chatId)
  if (!turn) return false
  for (const chunk of turn.chunks) send({ type: 'chunk', chunk })
  turn.subscribers.set(requestId, send)
  requestChats.set(requestId, chatId)
  return true
}

export async function streamChat(
  requestId: string,
  chatId: string,
  messages: UIMessage[],
  send: (event: ChatEvent) => void,
  model?: LanguageModel
): Promise<void> {
  if (turns.has(chatId)) throw new Error('A reply is still being written in this chat.')
  // Tests pass a scripted model; the app always resolves the one picked in Settings.
  let options: Parameters<typeof streamText>[0]['providerOptions'] = {}
  if (!model) {
    const resolved = resolveModel('chat')
    if (!resolved.ok) throw new Error(resolved.message)
    ;({ model, providerOptions: options } = resolved)
  }

  // Save the question before anything streams, so it survives whatever happens next.
  const title = titleFrom(messages)
  saveChat({ id: chatId, title, messages })

  const turn: Turn = {
    controller: new AbortController(),
    chunks: [],
    subscribers: new Map([[requestId, send]])
  }
  turns.set(chatId, turn)
  requestChats.set(requestId, chatId)
  const emit = (event: ChatEvent): void => {
    if (event.type === 'chunk') turn.chunks.push(event.chunk)
    for (const subscriber of turn.subscribers.values()) subscriber(event)
  }

  try {
    const result = streamText({
      model,
      system: systemPrompt(),
      messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      stopWhen: stepCountIs(10),
      abortSignal: turn.controller.signal,
      providerOptions: options
    })

    for await (const chunk of result.toUIMessageStream({
      originalMessages: messages,
      generateMessageId: () => crypto.randomUUID(),
      sendReasoning: true,
      onError: (error) => (error instanceof Error ? error.message : String(error)),
      // Called on success and on abort, with the question plus everything written so far.
      onEnd: ({ messages: final }) => saveChat({ id: chatId, title, messages: final })
    })) {
      emit({ type: 'chunk', chunk })
    }
    emit({ type: 'done' })
  } catch (error) {
    if (turn.controller.signal.aborted) emit({ type: 'done' })
    else emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    turns.delete(chatId)
    for (const id of turn.subscribers.keys()) requestChats.delete(id)
  }
}
