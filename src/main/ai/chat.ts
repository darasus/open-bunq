import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from 'ai'
import type { ChatEvent } from '../../shared/ipc'
import { listAccounts } from '../queries'
import { modelConfig } from './models'
import { tools } from './tools'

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
  const config = modelConfig('chat')
  const controller = new AbortController()
  controllers.set(requestId, controller)

  try {
    const result = streamText({
      ...config,
      system: systemPrompt(),
      messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      stopWhen: stepCountIs(10),
      abortSignal: controller.signal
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
