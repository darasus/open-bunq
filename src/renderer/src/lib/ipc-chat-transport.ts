import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'

/**
 * AI SDK transport that talks to the main process over IPC instead of HTTP.
 * The renderer never holds the provider key; main streams UIMessageChunks back
 * tagged with a request id so concurrent chats do not cross.
 */
export class IpcChatTransport implements ChatTransport<UIMessage> {
  async sendMessages({
    chatId,
    messages,
    abortSignal
  }: Parameters<ChatTransport<UIMessage>['sendMessages']>[0]): Promise<
    ReadableStream<UIMessageChunk>
  > {
    const requestId = crypto.randomUUID()
    return new ReadableStream<UIMessageChunk>({
      start(controller) {
        let closed = false
        const finish = (error?: Error): void => {
          if (closed) return
          closed = true
          unsubscribe()
          if (error) controller.error(error)
          else controller.close()
        }
        const unsubscribe = window.openbunq.chat.onEvent(requestId, (event) => {
          if (event.type === 'chunk') controller.enqueue(event.chunk as UIMessageChunk)
          else if (event.type === 'done') finish()
          else finish(new Error(event.message))
        })
        abortSignal?.addEventListener('abort', () => {
          void window.openbunq.chat.abort(requestId)
          finish()
        })
        window.openbunq.chat
          .start({ requestId, chatId, messages })
          .catch((error: unknown) =>
            finish(error instanceof Error ? error : new Error(String(error)))
          )
      }
    })
  }

  async reconnectToStream(): Promise<ReadableStream<UIMessageChunk> | null> {
    return null
  }
}
