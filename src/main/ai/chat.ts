import { createAnthropic } from '@ai-sdk/anthropic'
import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from 'ai'
import type { ChatEvent } from '../../shared/ipc'
import { is } from '@electron-toolkit/utils'
import { getSecret } from '../keychain'
import { listAccounts } from '../queries'
import { getSetting } from '../settings'
import { tools } from './tools'

export const DEFAULT_MODEL = 'claude-opus-5'
export const MODELS = [
  { id: 'claude-opus-5', name: 'Claude Opus 5', note: 'Best reasoning' },
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', note: 'Fast and capable' },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', note: 'Cheapest' }
] as const

const controllers = new Map<string, AbortController>()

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
- You cannot move money or change anything. If asked, say so.`
}

export function abortChat(requestId: string): void {
  controllers.get(requestId)?.abort()
}

export async function streamChat(
  requestId: string,
  messages: UIMessage[],
  send: (event: ChatEvent) => void
): Promise<void> {
  if (getSetting('ai.localOnly') === 'true')
    throw new Error('Local-only mode is on. Turn it off in Settings to use the chat.')
  // In development only, fall back to the shell's ANTHROPIC_API_KEY so the chat can be
  // exercised without pasting a key. Packaged builds never read the environment.
  const apiKey = getSecret('ai.apiKey') ?? (is.dev ? process.env.ANTHROPIC_API_KEY : undefined)
  if (!apiKey) throw new Error('Add an Anthropic API key in Settings first.')

  const modelId = getSetting('ai.model') ?? DEFAULT_MODEL
  const anthropic = createAnthropic({ apiKey })
  const controller = new AbortController()
  controllers.set(requestId, controller)

  try {
    const result = streamText({
      model: anthropic(modelId),
      system: systemPrompt(),
      messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      stopWhen: stepCountIs(10),
      abortSignal: controller.signal,
      providerOptions: modelId.startsWith('claude-haiku')
        ? {}
        : { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } }
    })

    for await (const chunk of result.toUIMessageStream({
      sendReasoning: true,
      onError: (error) => (error instanceof Error ? error.message : String(error))
    })) {
      if (controller.signal.aborted) break
      send({ type: 'chunk', chunk })
    }
    send({ type: 'done' })
  } catch (error) {
    if (controller.signal.aborted) {
      send({ type: 'done' })
    } else {
      send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  } finally {
    controllers.delete(requestId)
  }
}
