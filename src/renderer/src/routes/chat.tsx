import { PageHeader } from '@/components/page-header'

export function ChatPage(): React.JSX.Element {
  return (
    <>
      <PageHeader
        title="Chat"
        description="Ask anything about your accounts. Tools run locally; you see exactly what the model receives."
      />
      <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
        Chat arrives in milestone 3. Add an AI provider key in Settings when it does.
      </div>
    </>
  )
}
